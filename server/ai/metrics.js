// Observabilidade da Estuvia AI: tempos de resposta, recuperação (RAG) e fila do modelo.
// Gravado no mesmo "analytics" dos contadores do painel (ai-health.js). NUNCA guarda texto de conversa,
// pergunta ou resposta: só números, nomes de ferramentas e mensagens de erro técnicas (truncadas).
import { analytics } from '../store.js';

const KEEP = 50;
const push = (arr, v) => [v, ...(arr || [])].slice(0, KEEP);
const stat = (s) => {
  const ult = s?.ultimos || [];
  const sorted = [...ult].sort((a, b) => a - b);
  const pct = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : null);
  return { n: s?.n || 0, mediaMs: s?.n ? Math.round(s.somaMs / s.n) : null, p50Ms: pct(50), p95Ms: pct(95), ultimoMs: ult[0] ?? null };
};

/**
 * Uma resposta completa do Mentor com IA.
 * @param {{ ms: number, etapas?: number, ferramentas?: number, primeiroTextoMs?: number|null, cargaMs?: number|null, modo: string }} r
 */
export function recordResponse(r) {
  analytics.mutate((a) => {
    a.aiMetrics ||= {};
    const m = a.aiMetrics;
    const key = r.modo === 'ia' ? 'resposta' : 'fallback';
    m[key] ||= { n: 0, somaMs: 0, ultimos: [] };
    m[key].n += 1; m[key].somaMs += r.ms; m[key].ultimos = push(m[key].ultimos, Math.round(r.ms));
    if (r.primeiroTextoMs != null) {
      m.primeiroTexto ||= { n: 0, somaMs: 0, ultimos: [] };
      m.primeiroTexto.n += 1; m.primeiroTexto.somaMs += r.primeiroTextoMs; m.primeiroTexto.ultimos = push(m.primeiroTexto.ultimos, Math.round(r.primeiroTextoMs));
    }
    if (r.cargaMs) m.ultimaCargaModeloMs = Math.round(r.cargaMs);
    m.ferramentas = (m.ferramentas || 0) + (r.ferramentas || 0);
    m.etapas = (m.etapas || 0) + (r.etapas || 0);
  });
}

/** Uma busca na base. modo: hibrida | lexica; erro = motivo de a busca semântica não ter rodado. */
export function recordRetrieval({ ms, modo, erro = null }) {
  analytics.mutate((a) => {
    a.aiMetrics ||= {};
    const r = (a.aiMetrics.rag ||= { n: 0, somaMs: 0, ultimos: [], hibrida: 0, lexica: 0, falhas: 0, ultimaFalha: null });
    r.n += 1; r.somaMs += ms; r.ultimos = push(r.ultimos, Math.round(ms));
    r[modo] = (r[modo] || 0) + 1;
    if (erro) { r.falhas += 1; r.ultimaFalha = { em: new Date().toISOString(), mensagem: String(erro).slice(0, 160) }; }
  });
}

/** Mensagem que esperou ou desistiu da fila (AI_MAX_CONCURRENT_REQUESTS). */
export function recordQueue({ esperaMs, desistiu }) {
  analytics.mutate((a) => {
    a.aiMetrics ||= {};
    const q = (a.aiMetrics.fila ||= { n: 0, somaMs: 0, ultimos: [], desistencias: 0 });
    q.n += 1; q.somaMs += esperaMs; q.ultimos = push(q.ultimos, Math.round(esperaMs));
    if (desistiu) q.desistencias += 1;
  });
}

/** Guarda acionada (tipo: vazamento-prompt, dado-sensivel, promessa, injecao-detectada…). Só a contagem. */
export function recordGuard(tipo) {
  analytics.mutate((a) => {
    a.aiMetrics ||= {};
    const g = (a.aiMetrics.guardas ||= {});
    g[tipo] = (g[tipo] || 0) + 1;
  });
}

export function metricsSummary() {
  const m = analytics.read((a) => a.aiMetrics || {});
  return {
    resposta: stat(m.resposta),
    primeiroTexto: stat(m.primeiroTexto),
    fallback: stat(m.fallback),
    rag: { ...stat(m.rag), hibrida: m.rag?.hibrida || 0, lexica: m.rag?.lexica || 0, falhas: m.rag?.falhas || 0, ultimaFalha: m.rag?.ultimaFalha || null },
    fila: { ...stat(m.fila), desistencias: m.fila?.desistencias || 0 },
    ferramentas: m.ferramentas || 0,
    etapas: m.etapas || 0,
    ultimaCargaModeloMs: m.ultimaCargaModeloMs || null,
    guardas: m.guardas || {},
  };
}
