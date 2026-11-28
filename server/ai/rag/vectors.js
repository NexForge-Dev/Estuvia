// Embeddings (Ollama /api/embed) e índice vetorial em arquivo.
//
// Por que arquivo e não um banco vetorial: a base tem centenas de trechos (não milhões). Busca exata por
// produto escalar em Float32 leva ~1 ms e não exige serviço nem dependência nova. Para o servidor dedicado,
// a mesma interface (loadIndex/saveIndex/nearest) pode ser reimplementada com pgvector no Postgres.
//
// Formato: { formato: 1, modelo, dim, criadoEm, atualizadoEm, itens: { [chunkId]: { versao, v: base64(Float32) } } }
// Vetores normalizados (norma 1): similaridade de cosseno = produto escalar.
import fs from 'node:fs';
import path from 'node:path';
import { aiConfig, assertAllowedBaseUrl } from '../config.js';
import { corpus, embedText } from './corpus.js';

// Modelos com instrução de consulta recomendada pelos autores (Qwen3-Embedding). Os documentos vão sem prefixo.
const QUERY_PREFIX = {
  'qwen3-embedding': 'Instruct: Given a student question about studying a master\'s degree in Spain, retrieve passages that answer it\nQuery: ',
};
const prefixFor = (model) => Object.entries(QUERY_PREFIX).find(([k]) => model.startsWith(k))?.[1] || '';

const normalizeVec = (arr) => {
  const v = Float32Array.from(arr);
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
};
const toB64 = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
const fromB64 = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };

/**
 * Gera embeddings no Ollama.
 * @param {string[]} inputs
 * @param {{ model?: string, query?: boolean, timeoutMs?: number, fetchImpl?: typeof fetch }} [opts]
 */
export async function embed(inputs, { model, query = false, timeoutMs = 60_000, fetchImpl = globalThis.fetch } = {}) {
  const cfg = aiConfig();
  const m = model || cfg.embedModel;
  assertAllowedBaseUrl(cfg.ollamaBaseUrl);
  const pre = query ? prefixFor(m) : '';
  let res;
  try {
    res = await fetchImpl(`${cfg.ollamaBaseUrl}/api/embed`, {
      method: 'POST',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'Content-Type': 'application/json', ...cfg.ollamaHeaders },
      // keep_alive curto: o modelo de embeddings não precisa ficar ocupando a GPU junto com o de conversa.
      body: JSON.stringify({ model: m, input: inputs.map((t) => pre + t), truncate: true, keep_alive: cfg.keepAlive, options: { use_mmap: cfg.useMmap } }),
    });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? `embeddings sem resposta em ${Math.round(timeoutMs / 1000)} s` : `Ollama fora do ar (${err.cause?.code || err.message})`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(res.status === 404 ? `modelo de embeddings "${m}" não instalado (ollama pull ${m})` : `erro de embeddings (${res.status}) ${body.slice(0, 120)}`);
  }
  /** @type {any} */
  const data = await res.json();
  if (!Array.isArray(data.embeddings) || data.embeddings.length !== inputs.length) throw new Error('resposta de embeddings inválida');
  return data.embeddings.map(normalizeVec);
}

// ---------- Índice em arquivo ----------
let cache = null; // { mtimeMs, file, data, vectors: Map<id, Float32Array> }

export function loadIndex({ fresh = false } = {}) {
  const file = aiConfig().indexFile;
  let st;
  try { st = fs.statSync(file); } catch { cache = null; return null; }
  if (!fresh && cache && cache.file === file && cache.mtimeMs === st.mtimeMs) return cache;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data.formato !== 1 || !data.itens) return null;
    const vectors = new Map(Object.entries(data.itens).map(([id, it]) => [id, fromB64(it.v)]));
    cache = { file, mtimeMs: st.mtimeMs, data, vectors };
    return cache;
  } catch (err) {
    console.error(`[rag] índice ilegível (${file}): ${err.message}`);
    return null;
  }
}

function saveIndex(data) {
  const file = aiConfig().indexFile;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file); // troca atômica: uma busca nunca lê um índice pela metade
  cache = null;
}

/** Situação do índice para o painel admin. */
export function indexInfo() {
  const idx = loadIndex();
  const cfg = aiConfig();
  if (!idx) return { existe: false, arquivo: cfg.indexFile, modeloConfigurado: cfg.embedModel };
  const all = corpus();
  const desatualizados = all.filter((c) => idx.data.itens[c.id]?.versao !== c.versao).length;
  return {
    existe: true, arquivo: cfg.indexFile, modelo: idx.data.modelo, modeloConfigurado: cfg.embedModel, dim: idx.data.dim,
    trechos: idx.vectors.size, corpus: all.length, pendentes: desatualizados, atualizadoEm: idx.data.atualizadoEm, criadoEm: idx.data.criadoEm,
    ultimaIndexacao: idx.data.ultimaIndexacao || null,
  };
}

/**
 * (Re)constrói o índice. Incremental: só gera embedding de trechos novos ou alterados (versao diferente).
 * Trocar AI_EMBED_MODEL refaz tudo (vetores de modelos diferentes não são comparáveis).
 * @param {{ onProgress?: (feitos: number, total: number) => void, batch?: number, model?: string }} [opts]
 */
export async function buildIndex({ onProgress, batch = 16, model } = {}) {
  const t0 = Date.now();
  const cfg = aiConfig();
  const m = model || cfg.embedModel;
  const prev = loadIndex({ fresh: true });
  const sameModel = prev?.data.modelo === m;
  const all = corpus();
  const itens = {};
  const todo = [];
  for (const c of all) {
    const old = sameModel ? prev.data.itens[c.id] : null;
    if (old && old.versao === c.versao) itens[c.id] = old;
    else todo.push(c);
  }
  let dim = sameModel ? prev.data.dim : null;
  for (let i = 0; i < todo.length; i += batch) {
    const part = todo.slice(i, i + batch);
    const vecs = await embed(part.map(embedText), { model: m });
    part.forEach((c, j) => { itens[c.id] = { versao: c.versao, v: toB64(vecs[j]) }; dim = vecs[j].length; });
    onProgress?.(Math.min(i + batch, todo.length), todo.length);
  }
  const removidos = prev && sameModel ? Object.keys(prev.data.itens).filter((id) => !itens[id]).length : 0;
  const now = new Date().toISOString();
  const stats = { total: all.length, novos: todo.length, reaproveitados: all.length - todo.length, removidos, ms: Date.now() - t0, em: now };
  saveIndex({ formato: 1, modelo: m, dim, criadoEm: sameModel ? prev.data.criadoEm : now, atualizadoEm: now, ultimaIndexacao: stats, itens });
  return stats;
}

/** k vizinhos mais próximos (produto escalar, vetores normalizados). */
export function nearest(idx, qv, { k = 20, allow = null } = {}) {
  const out = [];
  for (const [id, v] of idx.vectors) {
    if (allow && !allow.has(id)) continue;
    let s = 0;
    for (let i = 0; i < v.length; i++) s += v[i] * qv[i];
    out.push({ id, sim: s });
  }
  return out.sort((a, b) => b.sim - a.sim).slice(0, k);
}
