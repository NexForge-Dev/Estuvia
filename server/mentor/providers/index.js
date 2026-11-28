// AI Provider: camada de abstração. A lógica de negócio (ferramentas, regras, confirmações)
// não depende de nenhum fornecedor. Hoje o padrão é "nenhum" → Modo Guiado (sem custo).
//
// Interface de um provedor:
//   { id, nome, disponivel: boolean,
//     async chat({ system, messages, tools, signal }) → { texto, chamadas: [{ id, nome, input }], parada, bruto } }
// messages (formato neutro):
//   { role: 'user'|'assistant', content: string }
//   { role: 'assistant', content: string, chamadas: [{ id, nome, input }] }
//   { role: 'tool', resultados: [{ id, nome, conteudo (string JSON), erro: boolean }] }
//
// Configuração (.env):
//   MENTOR_PROVIDER = none | anthropic | ollama | openai-compatible | openai | lmstudio | vllm   (padrão: none)
//   MENTOR_MODEL    = modelo do provedor (anthropic: claude-opus-5-5; ollama: qwen3:4b)
//   OLLAMA_BASE_URL (ollama, padrão http://127.0.0.1:11434) — API nativa: num_ctx, keep_alive, think, streaming
//   MENTOR_BASE_URL / MENTOR_API_KEY   (openai-compatible: OpenAI, LM Studio, vLLM… e o /v1 do Ollama)
//   AI_LOCAL_ONLY=true → recusa servidor de inferência fora de 127.0.0.1 (ver server/ai/config.js)
//   MENTOR_TIMEOUT_MS = tempo máximo de UMA chamada ao modelo (padrão 60 s)
//
// O retorno de chat() pode trazer uso: { entrada, saida } (tokens) para o teto diário por estudante.

import { anthropicProvider } from './anthropic.js';
import { openAICompatibleProvider } from './openai-compatible.js';
import { ollamaProvider } from './ollama.js';
import { aiConfig, assertAllowedBaseUrl } from '../../ai/config.js';

/** Tempo máximo de uma chamada ao provedor (lido a cada uso para os testes poderem reduzir). */
export function providerTimeoutMs() {
  const v = Number(process.env.MENTOR_TIMEOUT_MS);
  return Number.isFinite(v) && v > 0 ? v : 60_000;
}

// Aliases do provedor compatível com chat completions, com o endereço padrão de cada servidor.
const COMPATIBLE = {
  'openai-compatible': '',
  openai: 'https://api.openai.com/v1',
  lmstudio: 'http://127.0.0.1:1234/v1',
  vllm: 'http://127.0.0.1:8000/v1',
};

const none = { id: 'none', nome: 'Modo Guiado (sem IA generativa)', disponivel: false };

let cached = null;
export function getProvider() {
  if (cached) return cached;
  const id = (process.env.MENTOR_PROVIDER || 'none').toLowerCase();
  try {
    if (id === 'anthropic') cached = anthropicProvider({ model: process.env.MENTOR_MODEL });
    else if (id === 'ollama') cached = ollamaProvider({ baseUrl: process.env.OLLAMA_BASE_URL || aiConfig().ollamaBaseUrl, model: process.env.MENTOR_MODEL });
    else if (COMPATIBLE[id]) {
      const baseUrl = process.env.MENTOR_BASE_URL || COMPATIBLE[id];
      if (baseUrl) assertAllowedBaseUrl(baseUrl);
      cached = openAICompatibleProvider({ baseUrl, apiKey: process.env.MENTOR_API_KEY, model: process.env.MENTOR_MODEL });
    } else cached = none;
  } catch (err) {
    console.error(`[mentor] provedor "${id}" indisponível: ${err.message}. Usando Modo Guiado.`);
    cached = none;
  }
  return cached;
}

/** Para testes: injeta um provedor falso. */
export function setProvider(p) { cached = p; }
/** Relê o .env na próxima chamada (testes e troca de modelo sem reiniciar). */
export function resetProvider() { cached = null; }
