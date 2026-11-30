// Situação do servidor de inferência (painel admin e indicador de disponibilidade do Mentor).
//   /api/version → no ar?      /api/tags → modelos instalados      /api/ps → modelos CARREGADOS, com quanto
//   está na VRAM (size_vram) e quanto ficou na RAM (size - size_vram): é a divisão real GPU × CPU.
//   nvidia-smi → uso da GPU (só quando o Ollama é local: numa máquina remota, a GPU não é a deste servidor).
import { execFile } from 'node:child_process';
import { aiConfig, isLoopbackUrl } from './config.js';

const MB = 1024 * 1024;
/** @returns {Promise<any>} */
const get = async (path, ms = 2500) => {
  const res = await fetch(`${aiConfig().ollamaBaseUrl}${path}`, { headers: aiConfig().ollamaHeaders, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`${path} respondeu ${res.status}`);
  return res.json();
};

/** GPU NVIDIA local (nvidia-smi). null quando não há placa/driver ou o servidor de IA é remoto. */
export function gpuInfo() {
  if (!isLoopbackUrl(aiConfig().ollamaBaseUrl)) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'], { timeout: 3000, windowsHide: true }, (err, out) => {
      if (err || !out) return resolve(null);
      const [nome, total, usado, uso, temp] = String(out).split('\n')[0].split(',').map((x) => x.trim());
      resolve({ nome, vramTotalMb: Number(total), vramUsadaMb: Number(usado), utilizacaoPct: Number(uso), temperaturaC: Number(temp) });
    });
  });
}

let cached = null;
let cachedAt = 0;
/** @param {{ fresh?: boolean }} [opts] */
export async function ollamaStatus({ fresh = false } = {}) {
  if (!fresh && cached && Date.now() - cachedAt < 5000) return cached;
  const cfg = aiConfig();
  const t0 = Date.now();
  const out = { baseUrl: cfg.ollamaBaseUrl, local: isLoopbackUrl(cfg.ollamaBaseUrl), noAr: false, versao: null, latenciaMs: null, instalados: [], carregados: [], gpu: null, erro: null };
  try {
    const v = await get('/api/version');
    out.noAr = true;
    out.versao = v.version || null;
    out.latenciaMs = Date.now() - t0;
    const [tags, ps, gpu] = await Promise.all([get('/api/tags').catch(() => ({ models: [] })), get('/api/ps').catch(() => ({ models: [] })), gpuInfo()]);
    out.instalados = (tags.models || []).map((m) => ({ nome: m.name, tamanhoMb: Math.round((m.size || 0) / MB), quantizacao: m.details?.quantization_level || null, parametros: m.details?.parameter_size || null }));
    out.carregados = (ps.models || []).map((m) => {
      const total = m.size || 0;
      const vram = m.size_vram || 0;
      return {
        nome: m.name, totalMb: Math.round(total / MB), vramMb: Math.round(vram / MB), ramMb: Math.round((total - vram) / MB),
        naGpuPct: total ? Math.round((vram / total) * 100) : 0, contexto: m.context_length || null, expiraEm: m.expires_at || null,
      };
    });
    out.gpu = gpu;
  } catch (err) {
    out.erro = err.name === 'TimeoutError' ? 'sem resposta em 2,5 s' : (err.cause?.code === 'ECONNREFUSED' ? 'Ollama não está rodando (conexão recusada)' : err.message);
  }
  cached = out;
  cachedAt = Date.now();
  return out;
}

/** Modelo do Mentor está instalado? (o nome pode vir sem ":latest") */
export const hasModel = (st, name) => Boolean(name) && st.instalados.some((m) => m.nome === name || m.nome === `${name}:latest`);

/** Descarrega um modelo da memória (keep_alive 0). Usado pelo painel e por `npm run ai:stop`. */
export async function unloadModel(model) {
  const res = await fetch(`${aiConfig().ollamaBaseUrl}/api/generate`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...aiConfig().ollamaHeaders }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ model, keep_alive: 0 }),
  });
  cached = null;
  if (!res.ok) throw new Error(`não consegui descarregar ${model} (${res.status})`);
  return true;
}
