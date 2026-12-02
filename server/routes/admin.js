// Painel do administrador: quem está acessando, cadastros, eventos de segurança e ações na conta.
// Acesso: usuário com role "admin" (a conta ADMIN_EMAIL do .env recebe esse papel na inicialização).
import { Router } from 'express';
import { z } from 'zod';
import { isoDate } from './validators.js';
import { users, audit, newId } from '../store.js';
import { requireAuth, requireAdmin, isAdmin, isModerator, ROLES, authUserLimiter, verifyPassword, clientInfo, issueSession } from '../security.js';
import { mfaActive, newSecret, otpauthUrl, verifyTotp } from '../mfa.js';
import { isRadarAdmin } from './radar-admin.js';
import { config } from '../config.js';
import { emailEnabled, sendEmail } from '../email.js';
import { RESET_TTL_MS, newResetToken, resetLink } from '../password-reset.js';
import { usageReport, userUsage, moduleLabel } from '../usage.js';
import { studentRow, studentReport, enrollmentOverview } from '../admin-student.js';
import { aiStatus, aiStatusFull, checkAI } from '../ai-health.js';
import { handleMessage } from '../mentor/orchestrator.js';
import { getProvider, resetProvider } from '../mentor/providers/index.js';
import { unloadModel } from '../ai/ollama-status.js';
import { buildIndex } from '../ai/rag/vectors.js';
import { searchKnowledge } from '../ai/rag/search.js';
import { aiConfig } from '../ai/config.js';
import { systemStatus } from '../system-status.js';
import { requestStats, recentLogs } from '../ops.js';
import { DOCUMENTS } from '../content/documents.js';
import { SOURCES } from '../content/sources.js';
import { allDocRules, setDocRule } from '../document-rules.js';

const router = Router();
router.use(requireAuth, requireAdmin);

// ---------- Verificação em duas etapas (TOTP) do próprio admin ----------
// Em produção o resto do painel responde 403 "mfa-obrigatorio" até isto estar ativo (security.js → requireAdmin).
router.get('/mfa', (req, res) => {
  res.json({ ativo: mfaActive(req.user), obrigatorio: config.isProd, ativadoEm: req.user.mfa?.ativadoEm || null });
});

// Gera um segredo novo (pendente até ser confirmado com um código). Pede a senha de novo.
router.post('/mfa/iniciar', authUserLimiter, async (req, res) => {
  const parsed = z.object({ senha: z.string().min(1).max(128) }).safeParse(req.body);
  if (!parsed.success || !(await verifyPassword(parsed.data.senha, req.user.passwordHash))) return res.status(403).json({ error: 'Senha incorreta.' });
  const segredo = newSecret();
  await users.update(req.user.id, (u) => { u.mfa = { ...(u.mfa || {}), pendente: segredo, pendenteEm: new Date().toISOString() }; });
  res.json({ segredo, otpauth: otpauthUrl(segredo, req.user.email) });
});

router.post('/mfa/confirmar', authUserLimiter, async (req, res) => {
  const parsed = z.object({ codigo: z.string().min(6).max(12) }).safeParse(req.body);
  const pendente = req.user.mfa?.pendente;
  if (!pendente || Date.now() - Date.parse(req.user.mfa.pendenteEm || 0) > 30 * MIN) return res.status(409).json({ error: 'Comece de novo: gere uma chave nova.' });
  const passo = parsed.success ? verifyTotp(pendente, parsed.data.codigo) : null;
  if (passo === null) return res.status(400).json({ error: 'Código incorreto. Confira se o relógio do celular está certo e tente o código atual.' });
  // Ativar ou trocar o fator derruba as outras sessões do admin (tokenVersion); esta continua com cookie novo.
  const user = await users.update(req.user.id, (u) => { u.mfa = { ativo: true, segredo: pendente, ativadoEm: new Date().toISOString(), ultimoPasso: passo }; u.tokenVersion += 1; });
  issueSession(res, user);
  await audit.log({ action: 'admin.mfa-enabled', userId: req.user.id, ...clientInfo(req) });
  res.json({ ativo: true });
});

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const ONLINE_MS = 5 * MIN;
const ago = (iso) => (iso ? Date.now() - Date.parse(iso) : Infinity);
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);

// Resumo legível do navegador (sem bibliotecas: só os casos comuns).
export function describeUA(ua = '') {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /node|curl|undici/i.test(ua) ? 'Script' : 'Outro';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '-';
  const device = /Mobi|iPhone|Android(?!.*Tablet)/.test(ua) ? 'celular' : /iPad|Tablet/.test(ua) ? 'tablet' : 'computador';
  return { browser, os, device };
}

function summary(u) {
  const p = u.profile || {};
  return {
    id: u.id,
    email: u.email,
    nome: p.nome || '-',
    avatar: p.avatar || '🎓',
    createdAt: u.createdAt,
    lastSeenAt: u.lastSeenAt || null,
    online: !u.blocked && ago(u.lastSeenAt) < ONLINE_MS,
    modulo: u.currentModule ? moduleLabel(u.currentModule) : null,
    visitas: u.visits || 0,
    diasAtivos: (u.activeDays || []).length,
    ip: u.lastIp || null,
    dispositivo: describeUA(u.lastUserAgent),
    jornadas: (u.journeys || []).length,
    documentos: Object.keys(u.documents || {}).length,
    onboarding: !!p.onboardingConcluido,
    admin: isAdmin(u),
    // Papel efetivo: o gravado pelo admin ou, fora de produção, o que vem do e-mail no .env.
    papel: u.role || (isModerator(u) ? 'moderador' : isRadarAdmin(u) ? 'radar' : 'estudante'),
    bloqueado: !!u.blocked,
  };
}

const emailOf = (id) => users.findById(id)?.email || null;
const withEmail = (e) => ({ ...e, email: e.email || (e.userId ? emailOf(e.userId) : null), dispositivo: describeUA(e.ua) });

const PERIODS = [7, 30, 90];

router.get('/overview', (req, res) => {
  const periodo = PERIODS.includes(Number(req.query.periodo)) ? Number(req.query.periodo) : 30;
  const all = users.all().filter((u) => !isAdmin(u)); // números só dos estudantes
  const now = Date.now();
  const count = (fn) => all.filter(fn).length;

  // Série dos últimos 30 dias: estudantes ativos e novos cadastros por dia.
  const dias = [];
  for (let i = 29; i >= 0; i -= 1) {
    const d = dayKey(now - i * DAY);
    dias.push({ dia: d, ativos: count((u) => (u.activeDays || []).includes(d)), cadastros: count((u) => u.createdAt?.slice(0, 10) === d) });
  }

  const failed24h = audit.recent(5000, (e) => e.action === 'login-failed' && ago(e.at) < DAY);
  const byIp = {};
  failed24h.forEach((e) => { if (e.ip) byIp[e.ip] = (byIp[e.ip] || 0) + 1; });

  res.json({
    totais: {
      usuarios: all.length,
      online: count((u) => !u.blocked && ago(u.lastSeenAt) < ONLINE_MS),
      ativos24h: count((u) => ago(u.lastSeenAt) < DAY),
      ativos7d: count((u) => ago(u.lastSeenAt) < 7 * DAY),
      ativos30d: count((u) => ago(u.lastSeenAt) < 30 * DAY),
      novos7d: count((u) => ago(u.createdAt) < 7 * DAY),
      bloqueados: count((u) => u.blocked),
      comJornada: count((u) => (u.journeys || []).length > 0),
      loginsFalhos24h: failed24h.length,
      inativos7d: count((u) => ago(u.lastSeenAt || u.createdAt) >= 7 * DAY),
      inativos30d: count((u) => ago(u.lastSeenAt || u.createdAt) >= 30 * DAY),
    },
    inscricoes: enrollmentOverview(all),
    ia: aiStatus(),
    dias,
    uso: usageReport(periodo),
    ipsSuspeitos: Object.entries(byIp).filter(([, n]) => n >= 5).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([ip, tentativas]) => ({ ip, tentativas })),
    online: all.filter((u) => !u.blocked && ago(u.lastSeenAt) < ONLINE_MS).sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt)).map(summary),
    eventos: audit.recent(150).map(withEmail),
  });
});

// Filtros da lista de estudantes (chips no painel).
const FILTERS = {
  todos: () => true,
  alerta: (r) => r.alertasAcao > 0, // só quem precisa de ação, não os avisos informativos
  inativos: (r) => r.diasSemEntrar >= 7,
  'sem-jornada': (r) => !r.inscricao,
  'candidatura-enviada': (r) => r.inscricao && r.inscricao.candidatura !== 'nao-enviada',
  admitidos: (r) => ['admitido', 'admitido-outra-opcao'].includes(r.inscricao?.candidatura),
  'visto-aprovado': (r) => r.inscricao?.visto === 'aprovado',
};

router.get('/users', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  const filtro = typeof req.query.filtro === 'string' && Object.hasOwn(FILTERS, req.query.filtro) ? req.query.filtro : 'todos';
  const ordem = ['ultimo-acesso', 'inatividade', 'progresso', 'alertas', 'cadastro'].includes(String(req.query.ordem)) ? String(req.query.ordem) : 'ultimo-acesso';
  const list = users.all()
    .filter((u) => !isAdmin(u))
    .filter((u) => !q || u.email.includes(q) || String(u.profile?.nome || '').toLowerCase().includes(q))
    .map((u) => ({ ...summary(u), ...studentRow(u) }))
    .filter(FILTERS[filtro]);
  const by = {
    'ultimo-acesso': (a, b) => (b.lastSeenAt || b.createdAt || '').localeCompare(a.lastSeenAt || a.createdAt || ''),
    inatividade: (a, b) => (b.diasSemEntrar ?? -1) - (a.diasSemEntrar ?? -1),
    progresso: (a, b) => (b.progresso ?? -1) - (a.progresso ?? -1),
    alertas: (a, b) => Number(b.alertaAlto) - Number(a.alertaAlto) || b.alertas - a.alertas,
    cadastro: (a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''),
  };
  // Paginação: a lista inteira pesa (e trava a tela) quando passa de algumas centenas de alunos.
  const limite = Math.min(200, Math.max(1, Number.parseInt(String(req.query.limite ?? ''), 10) || 50));
  const inicio = Math.max(0, Number.parseInt(String(req.query.inicio ?? ''), 10) || 0);
  const ordenada = list.sort(by[ordem]);
  res.json({ users: ordenada.slice(inicio, inicio + limite), total: ordenada.length, inicio, limite, filtro, ordem });
});

// Status da IA (chaves, uso, erros) e teste real de conexão.
router.get('/ai', async (req, res) => res.json(await aiStatusFull()));
router.post('/ai/check', async (req, res) => {
  resetProvider(); // relê MENTOR_PROVIDER/MENTOR_MODEL (troca de modelo sem reiniciar o servidor)
  const result = await checkAI();
  await audit.log({ action: 'admin-ai-check', userId: req.user.id, mentorOk: result.mentor.ok, assistenteOk: result.assistente.ok });
  res.json({ ...result, status: await aiStatusFull() });
});

// Testar a Estuvia AI pelo painel: a mensagem roda no Mentor COM A CONTA DO ADMIN (nunca na de um estudante).
// Volta a resposta, o tempo, as ferramentas usadas e os trechos recuperados. O texto não vai para nenhum log.
const aiTestLimiter = authUserLimiter;
router.post('/ai/test', aiTestLimiter, async (req, res) => {
  const parsed = z.object({ mensagem: z.string().trim().min(2).max(1500) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Escreva uma pergunta de teste (2 a 1500 caracteres).' });
  const t0 = Date.now();
  const eventos = [];
  const [reply, busca] = await Promise.all([
    handleMessage(req.user, { mensagem: parsed.data.mensagem, contexto: { tela: 'admin' }, historico: [] }, { onEvent: (e) => { if (e.tipo !== 'delta') eventos.push({ tipo: e.tipo, nome: e.nome || null, ms: Date.now() - t0 }); } }),
    searchKnowledge(parsed.data.mensagem, { k: 4 }),
  ]);
  await audit.log({ action: 'admin-ai-test', userId: req.user.id, modo: reply.modo, ms: Date.now() - t0 });
  res.json({
    ms: Date.now() - t0, modo: reply.modo, provedor: getProvider().nome, aviso: reply.aviso || null, texto: reply.texto,
    ferramentas: reply.ferramentas || [], fontes: reply.fontes || [], proposta: reply.proposta ? { titulo: reply.proposta.titulo, passos: reply.proposta.passos.length } : null, eventos,
    recuperacao: { modo: busca.modoBusca, ms: busca.buscaMs, encontrou: busca.encontrou, trechos: busca.trechos.map((t) => ({ id: t.id, titulo: t.titulo, categoria: t.categoriaLabel, oficial: t.oficial, similaridade: t.similaridade, metodo: t.metodo, desatualizado: t.desatualizado })) },
  });
});

// Libera a GPU: descarrega o modelo do Mentor (ele volta a carregar na próxima mensagem).
router.post('/ai/unload', async (req, res) => {
  const p = getProvider();
  if (p.id !== 'ollama') return res.status(400).json({ error: 'Só se aplica ao provedor Ollama.' });
  try {
    await unloadModel(p.modelo);
    if (aiConfig().enableRag) await unloadModel(aiConfig().embedModel).catch(() => {});
    await audit.log({ action: 'admin-ai-unload', userId: req.user.id });
    res.json({ ok: true, status: await aiStatusFull() });
  } catch (err) { res.status(502).json({ error: err.message }); }
});

// Reindexa a base de conhecimento (incremental: só os trechos novos ou alterados geram embedding).
let indexing = false;
router.post('/ai/index', async (req, res) => {
  if (indexing) return res.status(409).json({ error: 'Já existe uma indexação em andamento.' });
  indexing = true;
  try {
    const stats = await buildIndex();
    await audit.log({ action: 'admin-ai-index', userId: req.user.id, novos: stats.novos, total: stats.total });
    res.json({ ok: true, stats, status: await aiStatusFull() });
  } catch (err) {
    res.status(502).json({ error: `Indexação falhou: ${err.message}` });
  } finally { indexing = false; }
});

// Status do sistema (serviços e chaves) + métricas de requisições; ?check=1 testa cada serviço de verdade.
const HOURS = [1, 6, 24, 168];
router.get('/status', async (req, res) => {
  const horas = HOURS.includes(Number(req.query.horas)) ? Number(req.query.horas) : 24;
  const check = req.query.check === '1';
  const status = await systemStatus({ check });
  if (check) await audit.log({ action: 'admin-status-check', userId: req.user.id, geral: status.geral });
  res.json({ ...status, metricas: requestStats(horas) });
});

// Logs do servidor (memória, desde o último reinício).
router.get('/logs', (req, res) => {
  const nivel = ['info', 'aviso', 'erro'].includes(String(req.query.nivel)) ? String(req.query.nivel) : null;
  res.json(recentLogs({ nivel, q: String(req.query.q || '').slice(0, 100) }));
});

router.get('/users/:id', (req, res) => {
  const u = users.findById(req.params.id);
  if (!u) return res.status(404).json({ error: 'Usuário não encontrado.' });
  audit.log({ action: 'admin-student-view', userId: req.user.id, targetId: u.id }).catch(() => {});
  const p = u.profile || {};
  res.json({
    user: {
      ...summary(u),
      userAgent: u.lastUserAgent || null,
      perfil: { nacionalidade: p.nacionalidade, paisResidencia: p.paisResidencia, formacao: p.formacao, area: p.area, espanhol: p.espanhol, situacaoCandidatura: p.situacaoCandidatura, situacaoVisto: p.situacaoVisto },
      diasAtivosLista: (u.activeDays || []).slice(-30),
      modulos: userUsage(u),
    },
    relatorio: studentReport(u),
    eventos: audit.recent(100, (e) => e.userId === u.id || e.targetId === u.id || (e.email && e.email === u.email)).map(withEmail),
  });
});

// Suspender / reativar conta. A suspensão derruba as sessões abertas na próxima requisição.
router.post('/users/:id/block', async (req, res) => {
  const parsed = z.object({ bloqueado: z.boolean() }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Dados inválidos.' });
  const target = users.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });
  if (isAdmin(target)) return res.status(400).json({ error: 'Não é possível suspender um administrador.' });
  const user = await users.update(target.id, (u) => { u.blocked = parsed.data.bloqueado; if (u.blocked) u.tokenVersion += 1; });
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' }); // excluído durante a requisição
  await audit.log({ action: parsed.data.bloqueado ? 'admin-block' : 'admin-unblock', userId: req.user.id, targetId: user.id });
  res.json({ user: summary(user) });
});

// Papéis da equipe (moderação da comunidade, equipe do Radar). O papel "admin" não é concedido
// por aqui: só a conta ADMIN_EMAIL do .env é administradora.
router.post('/users/:id/role', async (req, res) => {
  const parsed = z.object({ papel: z.enum(ROLES.filter((r) => r !== 'admin')) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Papel inválido.' });
  const target = users.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });
  if (isAdmin(target)) return res.status(400).json({ error: 'O papel do administrador não pode ser alterado por aqui.' });
  const anterior = target.role || 'estudante';
  const user = await users.update(target.id, (u) => {
    u.role = parsed.data.papel; // "estudante" fica gravado para também anular o papel vindo do e-mail
    if (anterior !== parsed.data.papel) u.tokenVersion += 1; // a sessão aberta passa a refletir o novo papel
  });
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' }); // excluído durante a requisição
  await audit.log({ action: 'admin-role', userId: req.user.id, targetId: user.id, de: anterior, para: parsed.data.papel });
  res.json({ user: summary(user) });
});

// Anotações internas do admin sobre o estudante (o estudante não vê).
router.post('/users/:id/notes', async (req, res) => {
  const parsed = z.object({ texto: z.string().trim().min(1, 'Escreva a anotação.').max(1000) }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' });
  if (!users.findById(req.params.id)) return res.status(404).json({ error: 'Usuário não encontrado.' });
  const note = { id: newId(), texto: parsed.data.texto, em: new Date().toISOString(), por: req.user.email };
  const user = await users.touch(req.params.id, (u) => { u.adminNotes = [...(u.adminNotes || []), note].slice(-200); });
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' }); // excluído durante a requisição
  await audit.log({ action: 'admin-note-added', userId: req.user.id, targetId: req.params.id });
  res.status(201).json({ notas: user.adminNotes.slice().reverse() });
});
router.delete('/users/:id/notes/:noteId', async (req, res) => {
  const alvo = users.findById(req.params.id);
  if (!alvo) return res.status(404).json({ error: 'Usuário não encontrado.' });
  if (!(alvo.adminNotes || []).some((n) => n.id === req.params.noteId)) return res.status(404).json({ error: 'Anotação não encontrada.' });
  const user = await users.touch(req.params.id, (u) => { u.adminNotes = (u.adminNotes || []).filter((n) => n.id !== req.params.noteId); });
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' }); // excluído durante a requisição
  await audit.log({ action: 'admin-note-removed', userId: req.user.id, targetId: req.params.id });
  res.json({ notas: user.adminNotes.slice().reverse() });
});

// Encerra todas as sessões do usuário (ele precisa entrar de novo).
router.post('/users/:id/logout', async (req, res) => {
  const target = users.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });
  const user = await users.update(target.id, (u) => { u.tokenVersion += 1; });
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' }); // excluído durante a requisição
  await audit.log({ action: 'admin-logout-user', userId: req.user.id, targetId: user.id });
  res.json({ user: summary(user) });
});


// Link para o aluno criar uma nova senha (quem esqueceu e não recebe e-mail). O admin entrega o link à pessoa.
// Como o link dá acesso à conta, exige a senha do admin de novo e fica registrado. A senha atual só muda
// quando o link é usado, e o aluno é avisado por e-mail se houver envio configurado.
router.post('/users/:id/reset-link', authUserLimiter, async (req, res) => {
  const parsed = z.object({ senha: z.string().min(1).max(128) }).strict().safeParse(req.body);
  if (!parsed.success || !(await verifyPassword(parsed.data.senha, req.user.passwordHash))) {
    return res.status(403).json({ error: 'Sua senha de administrador está incorreta.' });
  }
  const target = users.findById(req.params.id);
  if (!target) return res.status(404).json({ error: 'Usuário não encontrado.' });
  if (isAdmin(target)) return res.status(400).json({ error: 'A senha do administrador é trocada nas variáveis do servidor.' });
  if (target.blocked) return res.status(400).json({ error: 'A conta está suspensa: reative antes de gerar o link.' });
  const origin = config.allowedOrigin || (config.isProd ? null : `${req.protocol}://${req.get('host')}`);
  if (!origin) return res.status(503).json({ error: 'Defina ALLOWED_ORIGIN no servidor para gerar o link.' });
  const token = newResetToken({ admin: true });
  const user = await users.update(target.id, (u) => { u.passwordReset = token.registro; });
  if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' }); // excluído durante a requisição
  await audit.log({ action: 'admin-reset-link', userId: req.user.id, targetId: user.id, ...clientInfo(req) });
  if (emailEnabled()) {
    await sendEmail({ to: user.email, subject: `${config.appName}: link de nova senha`, text: 'A equipe gerou um link para você criar uma nova senha, a seu pedido. Se não foi você quem pediu, avise a equipe: sua senha continua a mesma enquanto o link não for usado.' });
  }
  res.json({ link: resetLink(origin, token.valor), validoMin: RESET_TTL_MS / 60000 });
});

// ---------- Carteira de documentos: revisão editorial das exigências (sem mexer nas telas) ----------
router.get('/document-rules', (req, res) => {
  const rules = allDocRules();
  res.json({
    documentos: DOCUMENTS.map((d) => ({ id: d.id, nome: d.nome, categoria: d.categoria, fontes: d.fontes || [d.fonte], revisao: rules[d.id] || null })),
    fontes: SOURCES.map((s) => ({ id: s.id, orgao: s.orgao, titulo: s.titulo, url: s.url, revisadoEm: s.revisadoEm })),
  });
});

router.put('/document-rules/:docId', async (req, res) => {
  if (!DOCUMENTS.some((d) => d.id === req.params.docId)) return res.status(404).json({ error: 'Documento desconhecido.' });
  const parsed = z.object({
    aviso: z.string().trim().max(400).optional(),
    revisadoEm: isoDate().optional(),
    fontes: z.array(z.string().max(10)).max(6).optional(),
    remover: z.literal(true).optional(),
  }).strict().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Revisão inválida.' });
  const revisao = await setDocRule(req.params.docId, parsed.data.remover ? null : parsed.data, req.user.email);
  await audit.log({ action: 'admin-document-rule', userId: req.user.id, docId: req.params.docId });
  res.json({ revisao });
});

export default router;
