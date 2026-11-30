// Mentor Estuvia: conversa, confirmação de ações, avisos proativos e controle de dados do estudante.
import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../security.js';
import { handleMessage, mode } from '../mentor/orchestrator.js';
import { QUICK_ACTIONS } from '../mentor/guided.js';
import { confirm, cancel, getProposal } from '../mentor/actions.js';
import { insights } from '../mentor/proactive.js';
import { buildContext } from '../mentor/context.js';
import { catalog, UNAVAILABLE } from '../mentor/tools/index.js';
import { mentorState, setPreferences, deleteNote, clearMemory, dismissInsight, PERMISSIONS, INSIGHT_TYPES, NOTE_TYPES, visiblePermissions,
  conversationsOn, appendConversation, listConversations, getConversation, deleteConversation, clearConversations } from '../mentor/memory.js';
import { getProvider } from '../mentor/providers/index.js';
import { aiConfig } from '../ai/config.js';
import { ollamaStatus, hasModel } from '../ai/ollama-status.js';
import express from 'express';
import { sttAvailable, transcribe, wavSeconds, MAX_BYTES, MAX_SECONDS } from '../ai/transcribe.js';
import { recordGuard } from '../ai/metrics.js';

const router = Router();
router.use(requireAuth);

// Modo Guiado não tem custo por mensagem; com IA o limite é mais apertado.
const limit = (max) => rateLimit({ windowMs: 60 * 60 * 1000, limit: max, standardHeaders: 'draft-7', legacyHeaders: false, keyGenerator: (req) => req.user.id, message: { error: 'Você atingiu o limite de mensagens por hora. Volte daqui a pouco!' } });
const guidedLimiter = limit(200);
const aiLimiter = limit(40);
const messageLimiter = (req, res, next) => (mode().modo === 'ia' ? aiLimiter : guidedLimiter)(req, res, next);

const contextSchema = z.object({
  journeyId: z.string().max(60).optional(),
  missaoId: z.string().regex(/^\d\.\d{1,2}$/).optional(),
  tela: z.string().max(30).optional(),
}).strict().default({});

// Disponibilidade real do modelo (indicador na tela): só consulta o servidor quando o provedor é o Ollama.
async function availability() {
  const p = getProvider();
  if (!p.disponivel) return 'guiado';
  if (p.id !== 'ollama') return 'ia';
  const st = await ollamaStatus();
  return st.noAr && hasModel(st, p.modelo) ? 'ia' : 'indisponivel';
}

router.get('/', async (req, res) => {
  const st = mentorState(req.user);
  const cfg = aiConfig();
  const m = mode();
  res.json({
    ...m,
    // O estudante não precisa saber o modelo: provedor e modelo só aparecem no ambiente de testes.
    provedor: cfg.showProvider ? m.provedor : null, modelo: cfg.showProvider ? m.modelo : null, provedorId: cfg.showProvider ? m.provedorId : null,
    ambiente: cfg.showProvider ? cfg.aiEnv : null,
    disponibilidade: await availability(),
    // Microfone (transcrição local com whisper.cpp): só aparece quando o servidor de transcrição está no ar.
    voz: { disponivel: await sttAvailable(), maxSegundos: MAX_SECONDS },
    streaming: true,
    memoriaConversas: { disponivel: cfg.enableMemory, ativa: conversationsOn(req.user), retencaoDias: cfg.retentionDays },
    acoesRapidas: QUICK_ACTIONS,
    avisos: insights(req.user),
    permissoes: st.permissoes,
    preferencias: st.preferencias,
    rotulos: { permissoes: visiblePermissions(), tiposAviso: INSIGHT_TYPES },
  });
});

const messageSchema = z.object({
  mensagem: z.string().trim().max(3000, 'Mensagem muito longa.').optional(),
  acao: z.enum(QUICK_ACTIONS.map((q) => q.id)).optional(),
  contexto: contextSchema,
  historico: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) })).max(12).default([]),
  conversaId: z.string().regex(/^[\w-]{6,64}$/).optional(),
}).strict().refine((d) => d.acao || (d.mensagem && d.mensagem.length >= 1), { message: 'Escreva sua mensagem.' });

// Guarda a troca no histórico do estudante (só com AI_ENABLE_MEMORY e a permissão "conversas" ligada).
async function remember(user, data, reply) {
  if (!conversationsOn(user)) return null;
  const pergunta = data.mensagem || QUICK_ACTIONS.find((q) => q.id === data.acao)?.rotulo || '';
  return appendConversation(user.id, { conversaId: data.conversaId, pergunta, resposta: reply.texto || '', assunto: data.contexto?.tela || null }).catch((err) => {
    console.error('[mentor] não consegui guardar a conversa:', err.message);
    return null;
  });
}

router.post('/message', messageLimiter, async (req, res) => {
  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Mensagem inválida.' });
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  try {
    const { conversaId, ...entrada } = parsed.data;
    const reply = await handleMessage(req.user, entrada, { signal: abort.signal });
    const id = await remember(req.user, parsed.data, reply);
    res.json({ ...reply, conversaId: id || conversaId || null });
  } catch (err) {
    if (abort.signal.aborted) return;
    throw err;
  }
});

// Mesma conversa, em streaming (Server-Sent Events): status das consultas, texto aos pedaços e, no fim,
// a resposta completa (cartões, proposta, fontes) em "final". O que vale é sempre o "final".
router.post('/message/stream', messageLimiter, async (req, res) => {
  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Mensagem inválida.' });
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  const send = (event, data) => { if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  // Comentário SSE a cada 15 s: proxies não encerram a conexão enquanto o modelo local carrega.
  const ping = setInterval(() => { if (!res.writableEnded) res.write(': ping\n\n'); }, 15_000);
  try {
    const { conversaId, ...entrada } = parsed.data;
    const reply = await handleMessage(req.user, entrada, { signal: abort.signal, onEvent: (e) => send(e.tipo, e) });
    const id = await remember(req.user, parsed.data, reply);
    send('final', { ...reply, conversaId: id || conversaId || null });
  } catch (err) {
    if (!abort.signal.aborted) {
      console.error('[mentor] falha no streaming:', err.message);
      send('error', { error: 'Não consegui responder agora. Tente novamente em instantes.' });
    }
  } finally {
    clearInterval(ping);
    res.end();
  }
});

// ---------- Voz: "eu falo, ele escreve" ----------
// Recebe WAV (16 kHz mono, convertido no navegador), devolve o texto para a caixa de mensagem.
// O áudio não é gravado em disco nem vai para log; o texto também não é registrado.
const voiceLimiter = limit(60);
router.post('/transcribe', voiceLimiter, express.raw({ type: ['audio/wav', 'audio/x-wav', 'audio/wave'], limit: MAX_BYTES }), async (req, res) => {
  if (!(await sttAvailable())) return res.status(503).json({ error: 'A transcrição de voz não está disponível agora. Digite sua mensagem.' });
  const secs = wavSeconds(req.body);
  if (secs === null) return res.status(400).json({ error: 'Áudio inválido. Grave de novo.' });
  if (secs < 0.3) return res.status(400).json({ error: 'Não ouvi nada. Segure o microfone e fale um pouco mais.' });
  if (secs > MAX_SECONDS + 1) return res.status(413).json({ error: `Grave no máximo ${MAX_SECONDS} segundos por vez.` });
  const lang = ['pt', 'es', 'en'].includes(String(req.query.lang)) ? String(req.query.lang) : 'auto';
  const abort = new AbortController();
  res.on('close', () => { if (!res.writableEnded) abort.abort(); });
  try {
    const r = await transcribe(req.body, { lang, signal: abort.signal });
    recordGuard('voz-transcrita');
    if (!r.texto) return res.status(422).json({ error: 'Não consegui entender o áudio. Tente falar mais perto do microfone.' });
    res.json({ texto: r.texto.slice(0, 3000), segundos: Math.round(secs * 10) / 10, ms: r.ms });
  } catch (err) {
    if (abort.signal.aborted) return;
    console.error('[voz] transcrição falhou:', err.message);
    res.status(503).json({ error: 'Não consegui transcrever agora. Digite sua mensagem ou tente de novo.' });
  }
});

// ---------- Histórico de conversas (opcional) ----------
router.get('/conversations', (req, res) => res.json({ ativa: conversationsOn(req.user), disponivel: aiConfig().enableMemory, retencaoDias: aiConfig().retentionDays, conversas: listConversations(req.user) }));
router.get('/conversations/:id', (req, res) => {
  const c = getConversation(req.user, req.params.id);
  if (!c) return res.status(404).json({ error: 'Conversa não encontrada.' });
  res.json({ conversa: c });
});
router.delete('/conversations/:id', async (req, res) => { await deleteConversation(req.user.id, req.params.id); res.json({ ok: true }); });
router.delete('/conversations', async (req, res) => { await clearConversations(req.user.id); res.json({ ok: true }); });

router.get('/actions/:id', (req, res) => {
  const p = getProposal(req.user, req.params.id);
  if (!p) return res.status(404).json({ error: 'Proposta não encontrada ou expirada.' });
  res.json({ proposta: p });
});

router.post('/actions/:id/confirm', async (req, res) => {
  const parsed = z.object({ edicoes: z.record(z.string().regex(/^\d{1,2}$/), z.record(z.string(), z.unknown())).optional() }).strict().safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Edição inválida.' });
  const r = await confirm(req.user, req.params.id, { edicoes: parsed.data.edicoes || {} });
  if (r.erro) return res.status(r.erro.status || 400).json({ error: r.erro.mensagem, codigo: r.erro.codigo });
  res.status(r.ok ? 200 : 409).json(r);
});

router.post('/actions/:id/cancel', async (req, res) => {
  await cancel(req.user, req.params.id);
  res.json({ ok: true, texto: 'Tudo bem, não alterei nada.' });
});

router.get('/insights', (req, res) => res.json({ avisos: insights(req.user) }));

router.post('/insights/:id/dismiss', async (req, res) => {
  if (!/^[0-9a-f]{16}$/.test(req.params.id)) return res.status(400).json({ error: 'Aviso inválido.' });
  await dismissInsight(req.user.id, req.params.id);
  res.json({ ok: true });
});

// "O que o Mentor sabe": transparência e controle (LGPD art. 18).
router.get('/memory', (req, res) => {
  const st = mentorState(req.user);
  res.json({
    permissoes: st.permissoes, preferencias: st.preferencias, notas: st.notas, historico: st.historico.slice().reverse(),
    rotulos: { permissoes: visiblePermissions(), tiposAviso: INSIGHT_TYPES, tiposNota: NOTE_TYPES },
    conversasGuardadas: listConversations(req.user),
    contexto: buildContext(req.user, { journeyId: typeof req.query.journeyId === 'string' ? req.query.journeyId : undefined }),
    conversas: conversationsOn(req.user)
      ? `Você ativou o histórico: as conversas ficam guardadas por até ${aiConfig().retentionDays} dias sem atividade, sem dados sensíveis, e você pode apagá-las quando quiser.`
      : 'O Mentor não grava as conversas: o histórico do chat fica só nesta aba do navegador.',
  });
});

const flags = (keys) => z.object(Object.fromEntries(keys.map((k) => [k, z.boolean().optional()]))).strict();
router.put('/preferences', async (req, res) => {
  const parsed = z.object({
    permissoes: flags(Object.keys(PERMISSIONS)).optional(),
    preferencias: z.object({ proativo: z.boolean().optional(), tiposAviso: flags(Object.keys(INSIGHT_TYPES)).optional() }).strict().optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Preferências inválidas.' });
  const user = await setPreferences(req.user.id, parsed.data);
  if (!user) return res.status(401).json({ error: 'Sua conta não foi encontrada. Entre de novo.' });
  const st = mentorState(user);
  res.json({ permissoes: st.permissoes, preferencias: st.preferencias, notas: st.notas });
});

router.delete('/memory/notes/:id', async (req, res) => {
  await deleteNote(req.user.id, req.params.id);
  res.json({ ok: true });
});

router.delete('/memory', async (req, res) => {
  await clearMemory(req.user.id);
  res.json({ ok: true });
});

router.get('/tools', (req, res) => res.json({ ferramentas: catalog(), indisponiveis: UNAVAILABLE }));

export default router;
