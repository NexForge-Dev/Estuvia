// Busca na base da Estuvia AI: lexical (BM25, já existente) + semântica (embeddings), fundidas por RRF.
//
//   - Sem AI_ENABLE_RAG, sem índice ou com o Ollama fora do ar: só lexical (o Mentor continua funcionando).
//   - Prioridade: fonte oficial > orientação prática; revisão recente > antiga. Fonte revisada há mais de
//     AI_STALE_DAYS dias vem marcada "desatualizada" para o modelo avisar o estudante.
//   - "encontrou: false" quando nada passa do limiar: o Mentor deve dizer que não sabe, não improvisar.
import { retrieve, publicChunk, normalize, stem } from '../../mentor/knowledge.js';
import { aiConfig } from '../config.js';
import { corpus, CATEGORIES } from './corpus.js';
import { embed, loadIndex, nearest } from './vectors.js';
import { recordRetrieval } from '../metrics.js';

// Limiar de similaridade por modelo (calibrado em scripts/ai/eval-embeddings.mjs com perguntas reais).
// Qwen3-Embedding: no escopo mín 0,625, fora do escopo máx 0,524 → 0,58. BGE-M3: 0,579 × 0,550 → 0,565 (margem menor).
const MIN_SIM = { 'qwen3-embedding': 0.58, 'bge-m3': 0.565 };
export const minSimFor = (model) => Object.entries(MIN_SIM).find(([k]) => model.startsWith(k))?.[1] ?? 0.5;
const RRF_K = 60;
const DAY = 86_400_000;

let byId = null;
let byIdLen = 0;
const chunkMap = () => {
  const all = corpus();
  if (!byId || byIdLen !== all.length) { byId = new Map(all.map((c) => [c.id, c])); byIdLen = all.length; }
  return byId;
};

/** Embedding da pergunta com cache curto (mesma pergunta em várias etapas do laço). */
// A chave é o TEXTO da pergunta do estudante: expira em 10 min para não guardar perguntas na memória do
// servidor por tempo indefinido (o cache só serve para a mesma mensagem e repetições próximas).
const Q_TTL_MS = 10 * 60_000;
const qCache = new Map();
async function queryVector(q, model) {
  const key = `${model}\n${q}`;
  const now = Date.now();
  const hit = qCache.get(key);
  if (hit && now - hit.at < Q_TTL_MS) return hit.v;
  const [v] = await embed([q], { model, query: true, timeoutMs: 8000 });
  qCache.delete(key);
  qCache.set(key, { v, at: now });
  for (const [k, e] of qCache) { if (qCache.size <= 200 && now - e.at < Q_TTL_MS) break; qCache.delete(k); }
  return v;
}

/**
 * Janela do trecho focada na pergunta: as linhas com mais termos da pergunta (por radical), na ordem original,
 * até `max` caracteres. Cortar às cegas no início perdia a frase que responde (cenário R7: "documentos NÃO
 * precisam de apostila nesta etapa" estava no caractere 901 de um trecho cortado em 600).
 */
export function focusText(texto, pergunta, max = 900) {
  if (texto.length <= max) return texto;
  const q = new Set(normalize(pergunta).split(/[^a-z0-9]+/).filter((w) => w.length > 3).map(stem));
  // Texto quebrado em colunas (linha seguinte recuada = continuação) vira uma linha só antes de dividir.
  const lines = texto.replace(/\n[ \t]{2,}(?=\S)/g, ' ').split(/\n+|(?<=[.;:])\s+(?=[A-ZÀ-Ú-])/).map((l, i) => ({ l, i, s: normalize(l).split(/[^a-z0-9]+/).filter((w) => q.has(stem(w))).length }));
  const keep = new Set([0]);
  let size = lines[0].l.length;
  for (const x of [...lines].sort((a, b) => b.s - a.s || a.i - b.i)) {
    if (keep.has(x.i) || !x.s) continue;
    if (size + x.l.length > max) continue;
    keep.add(x.i); size += x.l.length + 1;
  }
  const out = [];
  let prev = -1;
  for (const x of lines) if (keep.has(x.i)) { if (prev >= 0 && x.i !== prev + 1) out.push('(…)'); out.push(x.l); prev = x.i; }
  return out.join('\n');
}

/**
 * @param {string} pergunta
 * @param {{ k?: number, temas?: string[]|null, categorias?: string[]|null, now?: Date }} [opts]
 */
export async function searchKnowledge(pergunta, { k = 4, temas = null, categorias = null, now = new Date() } = {}) {
  const t0 = performance.now();
  const cfg = aiConfig();
  const map = chunkMap();
  const okChunk = (c) => c && (!temas || temas.includes(c.tema)) && (!categorias || categorias.includes(c.categoria));

  // 1. Lexical (sempre)
  const lex = retrieve(pergunta, { k: 20, min: 0.8, stem: true }).map((r) => ({ ...r, c: map.get(r.chunk.id) })).filter((r) => okChunk(r.c));
  // 2. Semântica (quando ligada e com índice do mesmo modelo)
  let sem = [];
  let modo = 'lexica';
  let erro = null;
  if (cfg.enableRag) {
    const idx = loadIndex();
    if (!idx) erro = 'índice vetorial ausente (rode npm run ai:index)';
    else {
      try {
        const qv = await queryVector(pergunta, idx.data.modelo);
        const min = minSimFor(idx.data.modelo);
        sem = nearest(idx, qv, { k: 20 }).map((r) => ({ ...r, c: map.get(r.id) }))
          // Vetor de versão antiga (texto mudou depois da indexação) não entra: poderia citar o texto velho.
          .filter((r) => okChunk(r.c) && idx.data.itens[r.id]?.versao === r.c.versao && r.sim >= min);
        modo = 'hibrida';
      } catch (err) {
        erro = err.message;
      }
    }
  }

  // 3. Fusão (Reciprocal Rank Fusion) + prioridade oficial/recente
  const fused = new Map();
  const add = (id, rank, extra) => {
    const cur = fused.get(id) || { id, rrf: 0, lexScore: null, cobertura: null, sim: null };
    cur.rrf += 1 / (RRF_K + rank);
    Object.assign(cur, extra);
    fused.set(id, cur);
  };
  lex.forEach((r, i) => add(r.c.id, i + 1, { lexScore: r.score, cobertura: r.cobertura }));
  sem.forEach((r, i) => add(r.c.id, i + 1, { sim: Number(r.sim.toFixed(3)) }));

  const results = [...fused.values()].map((f) => {
    const c = map.get(f.id);
    const idade = c.atualizadoEm ? Math.floor((now.getTime() - Date.parse(c.atualizadoEm)) / DAY) : null;
    const desatualizado = idade === null ? null : idade > cfg.staleDays;
    // Trecho só lexical com cobertura baixa (uma palavra solta) não sustenta resposta sozinho. Com a busca
    // semântica ativa, um trecho que ela NÃO aprovou só vale se cobrir quase toda a pergunta.
    const forte = (f.sim !== null) || (f.cobertura ?? 0) >= (modo === 'hibrida' ? 0.8 : 0.5);
    const score = f.rrf * (1 + (c.oficial ? 0.3 : 0) + (desatualizado === false ? 0.1 : 0) - (desatualizado ? 0.3 : 0)) * (forte ? 1 : 0.5);
    return { c, score, sim: f.sim, cobertura: f.cobertura, idade, desatualizado, forte, metodo: f.sim !== null && f.lexScore !== null ? 'hibrida' : f.sim !== null ? 'semantica' : 'lexica' };
  }).sort((a, b) => b.score - a.score).slice(0, k);

  const ms = performance.now() - t0;
  recordRetrieval({ ms, modo, erro });
  return {
    trechos: results.map((r) => ({
      ...publicChunk(r.c),
      categoria: r.c.categoria, categoriaLabel: CATEGORIES[r.c.categoria], oficial: r.c.oficial,
      atualizadoEm: r.c.atualizadoEm, versao: r.c.versao, desatualizado: r.desatualizado,
      relevancia: Number(r.score.toFixed(4)), similaridade: r.sim, metodo: r.metodo,
    })),
    encontrou: results.some((r) => r.forte),
    modoBusca: modo,
    ...(erro && cfg.enableRag ? { avisoBusca: 'Busca semântica indisponível agora: usei só a busca por palavras.' } : {}),
    buscaMs: Math.round(ms),
  };
}
