// Fila do servidor de inferência: no máximo AI_MAX_CONCURRENT_REQUESTS conversas usam o modelo ao mesmo tempo.
// Numa GPU de 8 GB, duas gerações simultâneas dividem a placa e as duas ficam lentas (ou o Ollama recarrega
// o modelo). Quem espera mais que AI_QUEUE_WAIT_MS desiste da fila e é atendido pelo Modo Guiado.
import { aiConfig } from './config.js';
import { recordQueue } from './metrics.js';

let active = 0;
const waiting = [];

export class QueueTimeout extends Error {
  constructor() { super('fila do modelo cheia'); this.codigo = 'fila'; }
}

export const queueState = () => ({ ativas: active, esperando: waiting.length, limite: aiConfig().maxConcurrent });

function release() {
  active -= 1;
  const next = waiting.shift();
  if (next) { clearTimeout(next.timer); active += 1; next.resolve(); }
}

/**
 * Executa fn quando houver vaga. onWait(posição) avisa a tela que a mensagem está na fila.
 * @template T
 * @param {() => Promise<T>} fn
 * @param {{ signal?: AbortSignal, onWait?: (pos: number) => void }} [opts]
 * @returns {Promise<T>}
 */
export async function withModelSlot(fn, { signal, onWait } = {}) {
  const { maxConcurrent, queueWaitMs } = aiConfig();
  const t0 = performance.now();
  // Estudante já desistiu (aba fechada) antes de chegar aqui: não ocupa vaga nem lugar na fila.
  if (signal?.aborted) throw signal.reason || new Error('cancelado');
  if (active >= maxConcurrent) {
    onWait?.(waiting.length + 1);
    await new Promise((resolve, reject) => {
      // O ouvinte de "abort" sai assim que a espera termina (vaga, desistência ou prazo): sem isso ele
      // ficava preso ao sinal da mensagem e disparava mais tarde sobre uma entrada que já tinha saído.
      const onAbort = () => { clearTimeout(entry.timer); leave(signal.reason || new Error('cancelado')); };
      const done = () => signal?.removeEventListener('abort', onAbort);
      const entry = { resolve: () => { done(); resolve(); }, timer: null };
      const leave = (/** @type {unknown} */ err) => { done(); const i = waiting.indexOf(entry); if (i >= 0) waiting.splice(i, 1); reject(err); };
      entry.timer = setTimeout(() => { recordQueue({ esperaMs: performance.now() - t0, desistiu: true }); leave(new QueueTimeout()); }, queueWaitMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      waiting.push(entry);
    });
    recordQueue({ esperaMs: performance.now() - t0, desistiu: false });
  } else active += 1;
  try {
    return await fn();
  } finally {
    release();
  }
}
