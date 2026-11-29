// Transcrição de voz da Estuvia AI ("eu falo, ele escreve"): whisper.cpp (whisper-server) LOCAL.
//
// O áudio vai do navegador para o backend da Estuvia e daqui para o whisper-server em 127.0.0.1; não passa
// por nenhum serviço externo, não é gravado em disco e o texto não vai para log. O texto volta para a caixa
// de mensagem: o estudante revisa e só então envia ao Mentor.
//
//   AI_ENABLE_STT   true → mostra o microfone no Mentor (padrão: false; a produção não muda)
//   AI_STT_URL      whisper-server (padrão http://127.0.0.1:8178); com AI_LOCAL_ONLY precisa ser local
//   AI_STT_API_KEY  chave do proxy, se o servidor for remoto (mesmo padrão do OLLAMA_API_KEY)
import { aiConfig, assertAllowedBaseUrl } from './config.js';

const env = (k) => (process.env[k] ?? '').trim();
export const sttConfig = () => ({
  enabled: ['1', 'true', 'sim', 'on'].includes(env('AI_ENABLE_STT').toLowerCase()),
  url: (env('AI_STT_URL') || 'http://127.0.0.1:8178').replace(/\/$/, ''),
  headers: env('AI_STT_API_KEY') ? { Authorization: `Bearer ${env('AI_STT_API_KEY')}` } : {},
  timeoutMs: Number(env('AI_STT_TIMEOUT_MS')) || 45_000,
});

// WAV PCM 16 bits (o navegador converte para 16 kHz mono): ~32 KB por segundo. 60 s ≈ 1,9 MB.
export const MAX_SECONDS = 60;
export const MAX_BYTES = 44 + 16_000 * 2 * MAX_SECONDS + 4096;

/** Confere o cabeçalho WAV e devolve a duração em segundos (null = não é WAV PCM válido). */
export function wavSeconds(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  // Procura os blocos "fmt " e "data" (podem vir outros blocos no meio).
  let off = 12;
  let rate = 0; let channels = 0; let bits = 0; let dataLen = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      if (size < 16 || off + 24 > buf.length) return null; // bloco fmt truncado
      if (buf.readUInt16LE(off + 8) !== 1) return null; // só PCM
      channels = buf.readUInt16LE(off + 10); rate = buf.readUInt32LE(off + 12); bits = buf.readUInt16LE(off + 22);
    } else if (id === 'data') { dataLen = Math.min(size, buf.length - off - 8); break; }
    off += 8 + size + (size % 2);
  }
  if (!rate || !channels || !bits || !dataLen) return null;
  return dataLen / (rate * channels * (bits / 8));
}

let cached = null;
let cachedAt = 0;
/** O servidor de transcrição está no ar? (cache de 10 s; usado pelo indicador do microfone) */
export async function sttAvailable() {
  const cfg = sttConfig();
  if (!cfg.enabled) return false;
  if (cached !== null && Date.now() - cachedAt < 10_000) return cached;
  try {
    if (aiConfig().localOnly) assertAllowedBaseUrl(cfg.url);
    const res = await fetch(`${cfg.url}/`, { headers: cfg.headers, signal: AbortSignal.timeout(1500) });
    cached = res.status < 500;
  } catch { cached = false; }
  cachedAt = Date.now();
  return cached;
}

/**
 * Transcreve um WAV. lang: 'pt' | 'es' | 'en' | 'auto'.
 * @param {Buffer} wav
 * @param {{ lang?: string, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ texto: string, ms: number }>}
 */
export async function transcribe(wav, { lang = 'auto', signal } = {}) {
  const cfg = sttConfig();
  if (aiConfig().localOnly) assertAllowedBaseUrl(cfg.url);
  const t0 = Date.now();
  const form = new FormData();
  form.append('file', new Blob([wav], { type: 'audio/wav' }), 'fala.wav');
  form.append('response_format', 'json');
  form.append('language', ['pt', 'es', 'en'].includes(lang) ? lang : 'auto');
  form.append('temperature', '0');
  const timeout = AbortSignal.timeout(cfg.timeoutMs);
  let res;
  try {
    res = await fetch(`${cfg.url}/inference`, { method: 'POST', body: form, headers: cfg.headers, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch (err) {
    cached = false; cachedAt = Date.now();
    throw new Error(err.name === 'TimeoutError' ? 'a transcrição demorou demais' : 'o serviço de transcrição está fora do ar');
  }
  if (!res.ok) throw new Error(`o serviço de transcrição respondeu ${res.status}`);
  /** @type {any} */
  const data = await res.json().catch(() => ({}));
  // whisper.cpp marca silêncio/ruído com [BLANK_AUDIO], (música) etc.: isso não é fala.
  const texto = String(data.text || '').replace(/\[[^\]]*\]|\((?:m[uú]sica|music|risos|ru[ií]do|silêncio)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
  return { texto, ms: Date.now() - t0 };
}
