# 35 — Estuvia AI: migração para servidor dedicado

Hoje tudo roda no PC de desenvolvimento ([34](34-estuvia-ai-guia-local.md)). Este guia mostra o que muda para atender estudantes reais com um servidor de inferência dedicado, **sem reescrever o Mentor, o RAG nem o frontend**.

## Peças e onde cada uma fica

| Peça | Hoje (PC) | Servidor dedicado | Interface que não muda |
|---|---|---|---|
| Aplicação (Express) | `npm run dev:ai` | Vercel (como hoje) ou VM própria | `/api/mentor/*` |
| Servidor de inferência | Ollama em 127.0.0.1 | VM com GPU: Ollama ou vLLM | `chat({ system, messages, tools, signal, onDelta })` (`server/mentor/providers/`) |
| Banco de dados | JSON local | Supabase (como hoje em produção) | `store.js` |
| Base vetorial | `data/ai/rag-index.json` | Arquivo no servidor da aplicação, ou pgvector no Supabase | `loadIndex` / `buildIndex` / `nearest` (`server/ai/rag/vectors.js`) |
| Documentos dos estudantes | Disco/Supabase Storage | Supabase Storage (como hoje) | **Nunca vão para o modelo** |

## 1. Servidor de inferência

Recomendado: VM Linux com GPU de 24 GB (L4, A10G ou RTX 4090). Cabem o Qwen3 8B (ou 14B), os embeddings e várias conversas em paralelo. Com 8B e 24 GB, `OLLAMA_NUM_PARALLEL=4` atende 4 estudantes ao mesmo tempo.

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull qwen3:8b && ollama pull qwen3-embedding:0.6b
ollama create estuvia-qwen3:8b -f scripts/ai/modelfiles/estuvia-qwen3-8b.Modelfile
# /etc/systemd/system/ollama.service.d/override.conf
#   Environment=OLLAMA_HOST=127.0.0.1:11434 OLLAMA_FLASH_ATTENTION=1 OLLAMA_KV_CACHE_TYPE=q8_0
#   Environment=OLLAMA_NUM_PARALLEL=4 OLLAMA_MAX_LOADED_MODELS=2 OLLAMA_KEEP_ALIVE=-1
```

**O Ollama não tem autenticação: nunca o exponha direto.** Coloque na frente um proxy HTTPS com chave (Caddy ou nginx), aceitando só o IP ou a rede da aplicação:

```
ia.estuvia.exemplo {
  @semchave not header Authorization "Bearer {env.ESTUVIA_AI_KEY}"
  respond @semchave 401
  reverse_proxy 127.0.0.1:11434
}
```

Para mais carga, troque o Ollama por **vLLM** (lotes contínuos, bem mais conversas por GPU). O Mentor fala com ele pelo provedor compatível com OpenAI:

```
MENTOR_PROVIDER=vllm
MENTOR_BASE_URL=https://ia.estuvia.exemplo/v1
MENTOR_API_KEY=...            # a chave do proxy
MENTOR_MODEL=Qwen/Qwen3-8B
AI_COMPACT=true               # servidor remoto, mas modelo pequeno: mantém o modo compacto
```

## 2. Configuração da aplicação

```
AI_ENV=production
MENTOR_PROVIDER=ollama
MENTOR_MODEL=estuvia-qwen3:8b
OLLAMA_BASE_URL=https://ia.estuvia.exemplo
AI_LOCAL_ONLY=false               # agora o servidor de IA é remoto
AI_ENABLE_RAG=true
AI_ENABLE_MEMORY=true             # só depois de atualizar a política de privacidade (abaixo)
AI_MAX_CONCURRENT_REQUESTS=4      # = OLLAMA_NUM_PARALLEL por instância da aplicação
AI_MAX_CONTEXT_TOKENS=8192
AI_DAILY_TOKENS_PER_USER=300000   # mesmo sem custo por token, limita abuso
```

Com o proxy, defina também `OLLAMA_API_KEY=<a chave do proxy>`: o Mentor, os embeddings e o painel enviam `Authorization: Bearer …` em toda chamada. A chave fica só no backend.

Na Vercel, a fila (`AI_MAX_CONCURRENT_REQUESTS`) vale **por instância**. Com várias instâncias, o limite real fica no servidor de inferência (`OLLAMA_NUM_PARALLEL` ou o lote do vLLM). O tempo da função precisa cobrir o `MENTOR_DEADLINE_MS`.

## 3. Base vetorial

O índice em arquivo serve até alguns milhares de trechos (busca exata em ~1 ms). Duas opções:

- **Arquivo no deploy (mais simples):** rode `npm run ai:index` no build com acesso ao servidor de embeddings e publique `data/ai/rag-index.json` junto com a aplicação (`AI_INDEX_FILE`).
- **pgvector no Supabase (quando a base crescer):** tabela `ai_chunks(id text primary key, versao text, embedding vector(1024), atualizado_em timestamptz)` com índice HNSW. Reimplemente `loadIndex`/`nearest` em `vectors.js` com a mesma assinatura. `search.js` e o Mentor não mudam. A migração é aditiva: não altera tabelas existentes.

## 4. Privacidade e LGPD antes de abrir para estudantes

- **Histórico de conversas:** a política atual diz que o Mentor não grava conversas. Ele continua opcional e desligado por padrão, mas atualize a política (finalidade, retenção de `AI_MEMORY_RETENTION_DAYS`, como apagar) antes de `AI_ENABLE_MEMORY=true` em produção.
- **Operador de dados:** se o servidor de inferência for de terceiros (nuvem com GPU), ele trata o contexto do estudante. Registre-o como operador e escolha região (UE/Brasil) compatível com a política.
- **Logs:** o Ollama e o vLLM não registram prompts por padrão. Mantenha assim (sem `OLLAMA_DEBUG`). A Estuvia só registra números e erros técnicos.

## 5. Checklist de virada

1. Servidor de inferência no ar, atrás de proxy HTTPS com chave e firewall.
2. `npm run ai:eval` apontando para o servidor novo: qualidade igual ou melhor que a do PC.
3. Teste de carga: N conversas simultâneas, p95 do painel abaixo de 15 s.
4. Variáveis na Vercel (ou na VM) e reindexação.
5. Painel **#/admin/ia**: Ollama no ar, modelo 100% na GPU, nenhuma queda para o Modo Guiado.
6. Plano de volta: tirar `MENTOR_PROVIDER` devolve o Mentor ao Modo Guiado na hora, sem deploy de código.
