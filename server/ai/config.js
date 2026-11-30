// Configuração da Estuvia AI (Mentor com modelo de linguagem, RAG e memória).
// Tudo vem de variáveis de ambiente e é lido A CADA USO (os testes e o painel mudam valores em tempo de execução).
// Padrões seguros: sem MENTOR_PROVIDER o Mentor continua no Modo Guiado e nada aqui muda a produção.
//
//   AI_ENV                     local | production            (padrão: local fora de produção)
//   AI_LOCAL_ONLY              true → o servidor de inferência PRECISA estar em 127.0.0.1/localhost
//   AI_ENABLE_RAG              true → busca semântica (embeddings) somada à busca lexical
//   AI_ENABLE_MEMORY           true → o estudante pode ATIVAR o histórico de conversas no servidor
//   AI_MAX_CONTEXT_TOKENS      janela de contexto pedida ao modelo (Ollama: num_ctx)
//   AI_MAX_CONCURRENT_REQUESTS quantas conversas o modelo atende ao mesmo tempo (fila com espera curta)
//   AI_QUEUE_WAIT_MS           quanto uma mensagem espera na fila antes de cair no Modo Guiado
//   AI_MAX_OUTPUT_TOKENS       teto de tokens gerados por chamada (Ollama: num_predict). Resposta enrolada não segura a GPU
//   AI_MAX_TOOLS               quantas ferramentas vão ao modelo por mensagem (modelos pequenos: menos é melhor)
//   AI_EMBED_MODEL             modelo de embeddings (Ollama)
//   AI_INDEX_FILE              arquivo do índice vetorial
//   AI_STALE_DAYS              fonte revisada há mais que isso = "pode estar desatualizada"
//   AI_MEMORY_RETENTION_DAYS   conversas e memórias resolvidas mais antigas que isso são apagadas
//   OLLAMA_BASE_URL            servidor Ollama (padrão http://127.0.0.1:11434)
//   OLLAMA_KEEP_ALIVE          quanto tempo o modelo fica carregado após a última mensagem (ex.: 10m, 0 = descarrega)
//   OLLAMA_THINK               true → deixa o Qwen3 "pensar" antes de responder (mais lento)
//   OLLAMA_USE_MMAP            true → mantém o arquivo do modelo mapeado na RAM (padrão false: com o modelo
//                              100% na GPU, false reduziu a RAM do 8B de 2,1 GB para 0,8 GB nesta máquina)
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const env = (k) => (process.env[k] ?? '').trim();
const bool = (k, def) => { const v = env(k).toLowerCase(); return v ? ['1', 'true', 'sim', 'yes', 'on'].includes(v) : def; };
const int = (k, def, min, max) => { const v = Number(env(k)); return env(k) && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def; };

export const aiConfig = () => {
  const isProd = process.env.NODE_ENV === 'production';
  const aiEnv = env('AI_ENV') || (isProd ? 'production' : 'local');
  return {
    aiEnv,
    // Em ambiente local o padrão é exigir servidor local; em produção, só quando pedido.
    localOnly: bool('AI_LOCAL_ONLY', aiEnv === 'local'),
    enableRag: bool('AI_ENABLE_RAG', false),
    enableMemory: bool('AI_ENABLE_MEMORY', false),
    maxContextTokens: int('AI_MAX_CONTEXT_TOKENS', 8192, 2048, 131072),
    maxConcurrent: int('AI_MAX_CONCURRENT_REQUESTS', 1, 1, 64),
    queueWaitMs: int('AI_QUEUE_WAIT_MS', 45_000, 0, 600_000),
    maxTools: int('AI_MAX_TOOLS', 10, 3, 64),
    maxOutputTokens: int('AI_MAX_OUTPUT_TOKENS', 1024, 128, 8192),
    embedModel: env('AI_EMBED_MODEL') || 'qwen3-embedding:0.6b',
    indexFile: env('AI_INDEX_FILE') || path.join(here, '..', '..', 'data', 'ai', 'rag-index.json'),
    staleDays: int('AI_STALE_DAYS', 180, 7, 3650),
    retentionDays: int('AI_MEMORY_RETENTION_DAYS', 30, 1, 365),
    ollamaBaseUrl: (env('OLLAMA_BASE_URL') || 'http://127.0.0.1:11434').replace(/\/$/, ''),
    keepAlive: env('OLLAMA_KEEP_ALIVE') || '10m',
    think: bool('OLLAMA_THINK', false),
    useMmap: bool('OLLAMA_USE_MMAP', false),
    // Chave do proxy HTTPS na frente de um Ollama remoto (o Ollama em si não tem autenticação). Só no backend.
    ollamaHeaders: env('OLLAMA_API_KEY') ? { Authorization: `Bearer ${env('OLLAMA_API_KEY')}` } : {},
    // Baixa: respostas sobre regras oficiais precisam ser estáveis (0,2 e 0,3 mediram igual na avaliação; 0,3 teve as melhores rodadas).
    temperature: Math.min(1, Math.max(0, Number(env('AI_TEMPERATURE') || 0.3))),
    // Provedor e modelo aparecem na tela do estudante só fora de produção (ambiente de testes).
    showProvider: aiEnv !== 'production' && !isProd,
  };
};

/** Endereço de rede local? (127.0.0.0/8, ::1, localhost) — usado por AI_LOCAL_ONLY. */
export function isLoopbackUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return host === 'localhost' || host === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
  } catch { return false; }
}

/** Recusa um servidor remoto quando AI_LOCAL_ONLY está ligado (o erro vira Modo Guiado). */
export function assertAllowedBaseUrl(url) {
  if (aiConfig().localOnly && !isLoopbackUrl(url)) {
    throw new Error(`AI_LOCAL_ONLY=true, mas o servidor de IA não é local (${new URL(url).host}). Use 127.0.0.1 ou desligue AI_LOCAL_ONLY.`);
  }
}
