// Memória e controle do estudante sobre o Mentor (user.mentor).
// O Mentor NÃO guarda conversas: a continuidade vem dos dados persistentes da Estuvia
// (jornada, documentos, agenda, finanças) + notas curtas que o estudante autorizou salvar.
//
// user.mentor = {
//   permissoes: { jornada, agenda, financas, documentos, moradia, radar, memoria },  (true = o Mentor pode usar)
//   preferencias: { proativo, tiposAviso: {...} },
//   notas: [{ id, tipo:'pendencia'|'lembrete', texto, documentoId?, missaoId?, journeyId?, criadaEm, resolvidaEm? }],
//   historico: [{ id, em, ferramenta, efeito, resumo, resultado }],   (ações executadas — Audit Log do estudante)
//   dispensados: { [insightId]: isoDate }
// }

import { users, newId, audit } from '../store.js';
import { aiConfig } from '../ai/config.js';

export const PERMISSIONS = {
  jornada: 'Jornada, rodadas e missões',
  agenda: 'Agenda e compromissos',
  financas: 'Planejamento financeiro e bolsas',
  documentos: 'Situação dos documentos',
  moradia: 'Moradia e viagem',
  radar: 'Radar de Oportunidades',
  memoria: 'Lembrar pendências, objetivos e preferências que você me contar',
  conversas: 'Guardar o histórico das nossas conversas (opcional)',
};
// "conversas" é opcional e começa DESLIGADA: sem o aceite do estudante, o chat vive só na aba do navegador.
export const DEFAULT_PERMISSIONS = Object.fromEntries(Object.keys(PERMISSIONS).map((k) => [k, k !== 'conversas']));
/** Rótulos visíveis: o histórico de conversas só aparece quando o servidor tem a memória ligada (AI_ENABLE_MEMORY). */
export const visiblePermissions = () => (aiConfig().enableMemory ? PERMISSIONS : Object.fromEntries(Object.entries(PERMISSIONS).filter(([k]) => k !== 'conversas')));

// Tipos de memória do estudante (notas que ELE autorizou guardar, uma a uma, pela confirmação).
export const NOTE_TYPES = {
  pendencia: 'Pendência',
  lembrete: 'Lembrete',
  objetivo: 'Objetivo declarado',
  preferencia: 'Preferência de comunicação',
  dificuldade: 'Dificuldade relatada',
  decisao: 'Decisão confirmada',
};

// Dados que NUNCA ficam na memória (vão para o modelo em conversas futuras):
// identificação (CPF, passaporte, cartão/conta, senha), saúde e dados bancários/financeiros pessoais.
const SENSITIVE_ID = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b[a-z]{2} ?\d{6}\b|\d{9,}|\b(?:\d{4}[ .-]){3}\d{1,7}\b|passaporte n|senha|password|contrase|cart[aã]o \d/i;
const SENSITIVE_HEALTH = /diagn[oó]stic|doen[cç]a|\bcid[- ]?\d|\bhiv\b|gravid|gr[aá]vida|c[aâ]ncer|depress|transtorno|medica[cç][aã]o|rem[eé]dio controlado|laudo m[eé]dico|defici[eê]ncia|embarazo|enfermedad/i;
const SENSITIVE_MONEY = /\bag[eê]ncia\b|conta corrente|conta poupan|\bpix\b|\biban\b|\bswift\b|saldo (de|da|do|banc)|sal[aá]rio de|renda de|extrato banc|cuenta bancaria|(r\$|€|us\$|\beur\b|\bbrl\b)\s?\d/i;
export const SENSITIVE = SENSITIVE_ID;
/** Motivo pelo qual um texto não pode ser guardado (null = pode). */
export function sensitiveReason(text) {
  const t = String(text || '');
  if (SENSITIVE_ID.test(t)) return 'identificacao';
  if (SENSITIVE_HEALTH.test(t)) return 'saude';
  if (SENSITIVE_MONEY.test(t)) return 'financeiro';
  return null;
}
const g = (re) => new RegExp(re.source, 'gi');
/** Versão para guardar no histórico: troca trechos sensíveis por [removido]. */
export function redact(text) {
  return String(text || '')
    .replace(g(SENSITIVE_ID), '[removido]')
    .replace(g(SENSITIVE_MONEY), '[removido]')
    .replace(new RegExp(`[^.!?\\n]*(?:${SENSITIVE_HEALTH.source})[^.!?\\n]*`, 'gi'), '[informação de saúde removida]');
}
export const INSIGHT_TYPES = {
  prazo: 'Prazos se aproximando',
  radar: 'Inscrições e alterações oficiais (Radar)',
  missao: 'Missões paradas ou com atenção',
  documentos: 'Documentos pendentes',
  financas: 'Planejamento financeiro',
  bolsa: 'Bolsas que exigem ação',
  chegada: 'Chegada à Espanha e prazos migratórios',
  memoria: 'Pendências que você me contou',
};
const MAX_NOTES = 50;
const MAX_HISTORY = 100;
const MAX_CONVERSATIONS = 20;
const MAX_TURNS = 40;
const DAY = 86_400_000;
// Retenção (AI_MEMORY_RETENTION_DAYS): conversas sem atividade e notas resolvidas há mais tempo somem.
const expired = (iso, now = Date.now()) => Boolean(iso) && now - Date.parse(iso) > aiConfig().retentionDays * DAY;

export function mentorState(user) {
  const m = user.mentor || {};
  return {
    permissoes: { ...DEFAULT_PERMISSIONS, ...(m.permissoes || {}) },
    preferencias: { proativo: true, ...(m.preferencias || {}), tiposAviso: { ...Object.fromEntries(Object.keys(INSIGHT_TYPES).map((k) => [k, true])), ...(m.preferencias?.tiposAviso || {}) } },
    notas: (m.notas || []).filter((n) => !(n.resolvidaEm && expired(n.resolvidaEm))),
    historico: m.historico || [],
    conversas: (m.conversas || []).filter((c) => !expired(c.atualizadaEm)),
    dispensados: m.dispensados || {},
  };
}

const ensure = (u) => {
  u.mentor ??= {};
  u.mentor.notas ??= [];
  u.mentor.historico ??= [];
  u.mentor.dispensados ??= {};
  return u.mentor;
};

export const can = (user, perm) => !perm || mentorState(user).permissoes[perm] !== false;

/**
 * @param {string} userId
 * @param {{ permissoes?: Record<string, any>, preferencias?: any }} mudanca
 */
export async function setPreferences(userId, { permissoes, preferencias }) {
  return users.update(userId, (u) => {
    const m = ensure(u);
    if (permissoes) m.permissoes = { ...(m.permissoes || {}), ...permissoes };
    if (preferencias) m.preferencias = { ...(m.preferencias || {}), ...preferencias, tiposAviso: { ...(m.preferencias?.tiposAviso || {}), ...(preferencias.tiposAviso || {}) } };
    // Desligar a memória apaga o que já estava guardado.
    if (permissoes?.memoria === false) m.notas = [];
    if (permissoes?.conversas === false) m.conversas = [];
  });
}

export async function addNote(userId, note) {
  let saved;
  await users.update(userId, (u) => {
    const m = ensure(u);
    const dup = m.notas.find((n) => !n.resolvidaEm && n.texto === note.texto);
    if (dup) { saved = dup; return; }
    saved = { id: newId(), tipo: 'pendencia', ...note, criadaEm: new Date().toISOString() };
    m.notas = m.notas.filter((n) => !(n.resolvidaEm && expired(n.resolvidaEm)));
    m.notas.push(saved);
    if (m.notas.length > MAX_NOTES) m.notas = m.notas.slice(-MAX_NOTES);
  });
  return saved;
}

export async function resolveNote(userId, id) {
  let found = null;
  await users.update(userId, (u) => {
    const n = ensure(u).notas.find((x) => x.id === id);
    if (n && !n.resolvidaEm) { n.resolvidaEm = new Date().toISOString(); found = n; }
  });
  return found;
}

export async function deleteNote(userId, id) {
  await users.update(userId, (u) => { const m = ensure(u); m.notas = m.notas.filter((n) => n.id !== id); });
}

export async function clearMemory(userId) {
  await users.update(userId, (u) => { const m = ensure(u); m.notas = []; m.historico = []; m.dispensados = {}; m.conversas = []; });
  audit.log({ action: 'mentor.memory-cleared', userId }).catch(() => {});
}

export async function dismissInsight(userId, id) {
  await users.update(userId, (u) => { ensure(u).dispensados[id] = new Date().toISOString(); });
}

export const openNotes = (user) => mentorState(user).notas.filter((n) => !n.resolvidaEm);

// ---------- Histórico de conversas (opcional, controlado pelo estudante) ----------
// Só grava com AI_ENABLE_MEMORY=true no servidor E a permissão "conversas" ligada pelo estudante.
// O texto passa por redact() antes de ser guardado; as respostas guardam só o texto (sem cartões nem dados).
export const conversationsOn = (user) => aiConfig().enableMemory && mentorState(user).permissoes.conversas === true;

/**
 * Acrescenta uma troca (pergunta + resposta) à conversa. Cria a conversa se o id não existir.
 * @param {string} userId
 * @param {{ conversaId?: string|null, pergunta: string, resposta: string, assunto?: string|null }} troca
 * @returns {Promise<string|null>} id da conversa
 */
export async function appendConversation(userId, { conversaId, pergunta, resposta, assunto = null }) {
  let id = null;
  await users.update(userId, (u) => {
    const m = ensure(u);
    if (!conversationsOn(u)) return;
    const now = new Date().toISOString();
    m.conversas = (m.conversas || []).filter((c) => !expired(c.atualizadaEm));
    let c = conversaId ? m.conversas.find((x) => x.id === conversaId) : null;
    if (!c) {
      c = { id: newId(), criadaEm: now, atualizadaEm: now, titulo: redact(pergunta).slice(0, 60), mensagens: [] };
      m.conversas.push(c);
    }
    c.mensagens.push({ role: 'user', content: redact(pergunta).slice(0, 3000), em: now }, { role: 'assistant', content: redact(resposta).slice(0, 4000), em: now });
    if (c.mensagens.length > MAX_TURNS) c.mensagens = c.mensagens.slice(-MAX_TURNS);
    if (assunto) c.assunto = assunto;
    c.atualizadaEm = now;
    if (m.conversas.length > MAX_CONVERSATIONS) m.conversas = m.conversas.sort((a, b) => a.atualizadaEm.localeCompare(b.atualizadaEm)).slice(-MAX_CONVERSATIONS);
    id = c.id;
  });
  return id;
}

export const listConversations = (user) => mentorState(user).conversas
  .map((c) => ({ id: c.id, titulo: c.titulo, assunto: c.assunto || null, criadaEm: c.criadaEm, atualizadaEm: c.atualizadaEm, mensagens: c.mensagens.length }))
  .sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm));
export const getConversation = (user, id) => mentorState(user).conversas.find((c) => c.id === id) || null;

export async function deleteConversation(userId, id) {
  await users.update(userId, (u) => { const m = ensure(u); m.conversas = (m.conversas || []).filter((c) => c.id !== id); });
}
export async function clearConversations(userId) {
  await users.update(userId, (u) => { ensure(u).conversas = []; });
  audit.log({ action: 'mentor.conversations-cleared', userId }).catch(() => {});
}

// ---------- Audit Log ----------
// Toda ação de escrita do Mentor (confirmada ou recusada pelo backend) é registrada em dois lugares:
// no log global (sem conteúdo pessoal) e no histórico do próprio estudante, que ele pode consultar.
/**
 * @param {string} userId
 * @param {{ ferramenta: string, efeito: string, resumo?: string, resultado: string, propostaId?: string, erro?: string }} acao
 */
export async function recordAction(userId, { ferramenta, efeito, resumo, resultado, propostaId, erro }) {
  const entry = { id: newId(), em: new Date().toISOString(), ferramenta, efeito, resumo: String(resumo || '').slice(0, 200), resultado, ...(erro ? { erro: String(erro).slice(0, 200) } : {}) };
  await users.update(userId, (u) => {
    const m = ensure(u);
    m.historico.push(entry);
    if (m.historico.length > MAX_HISTORY) m.historico = m.historico.slice(-MAX_HISTORY);
  });
  audit.log({ action: `mentor.${resultado}`, userId, ferramenta, efeito, propostaId: propostaId || null }).catch(() => {});
  return entry;
}

// ---------- Expurgo (retenção) ----------
// mentorState() só esconde o que passou da retenção; aqui o dado vencido é APAGADO da base (conversas sem
// atividade e notas resolvidas há mais de AI_MEMORY_RETENTION_DAYS). Roda no cron diário. Devolve quantos
// itens saíram, para o log do cron.
export async function purgeExpiredMemory(now = Date.now()) {
  const vencido = (u) => (u.mentor?.conversas || []).some((c) => expired(c.atualizadaEm, now))
    || (u.mentor?.notas || []).some((n) => n.resolvidaEm && expired(n.resolvidaEm, now));
  let conversas = 0;
  let notas = 0;
  const contas = await users.updateWhere(vencido, (u) => {
    const antes = { c: (u.mentor.conversas || []).length, n: (u.mentor.notas || []).length };
    u.mentor.conversas = (u.mentor.conversas || []).filter((c) => !expired(c.atualizadaEm, now));
    u.mentor.notas = (u.mentor.notas || []).filter((n) => !(n.resolvidaEm && expired(n.resolvidaEm, now)));
    conversas += antes.c - u.mentor.conversas.length;
    notas += antes.n - u.mentor.notas.length;
  });
  if (contas) audit.log({ action: 'mentor.memory-purged', contas, conversas, notas }).catch(() => {});
  return { contas, conversas, notas };
}
