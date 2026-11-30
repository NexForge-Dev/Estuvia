# 34 — Estuvia AI: guia para rodar no seu PC

Passo a passo para ligar a Estuvia AI (Mentor com Qwen3 local) no Windows, testado numa RTX 4060 Laptop (8 GB), i9 e 16 GB de RAM. Arquitetura e resultados: [33 — Estuvia AI](33-estuvia-ai.md).

> Nada aqui muda a produção. O `.env` de produção, a Vercel e o `npm start` continuam iguais. A IA local só liga com `npm run dev:ai`, que lê o `.env.ai.local` (fora do git).

## Resumo do dia a dia

```powershell
npm run ai:start     # sobe o Ollama em 127.0.0.1 e carrega o modelo e os embeddings na GPU
npm run dev:ai       # Estuvia em http://localhost:3000 com o Mentor de IA (Ctrl+C para parar)
npm run ai:status    # o que está carregado, quanto está na GPU e na RAM
npm run ai:stop      # descarrega os modelos (libera a GPU) e encerra o Ollama
```

A IA e o servidor da Estuvia são independentes: parar o Ollama não derruba a Estuvia (o Mentor cai no Modo Guiado e avisa), e parar a Estuvia não descarrega o modelo.

## 1. Instalar o Ollama

```powershell
winget install --id Ollama.Ollama -e
```

O instalador coloca o Ollama em `%LOCALAPPDATA%\Programs\Ollama` e cria um ícone na bandeja que **inicia sozinho com o Windows**. O `npm run ai:stop` encerra os dois. Se não quiser o Ollama ligado ao entrar no Windows, desative "Ollama" em Configurações → Aplicativos → Inicialização.

O servidor escuta só em `127.0.0.1:11434`. Não mude `OLLAMA_HOST` para `0.0.0.0`: a API do Ollama não tem autenticação e não pode ficar exposta na rede.

## 2. Baixar os modelos

Comandos usados nesta máquina (GGUF oficiais da Qwen no Hugging Face; o Ollama confere o sha256 de cada arquivo):

```powershell
$o = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
& $o pull hf.co/Qwen/Qwen3-8B-GGUF:Q4_K_M            # 5,0 GB — modelo do Mentor
& $o pull hf.co/Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0  # 0,6 GB — embeddings (RAG)
& $o pull hf.co/Qwen/Qwen3-4B-GGUF:Q4_K_M            # 2,5 GB — opcional, para máquinas com menos VRAM
# Nomes curtos usados pela configuração:
& $o cp hf.co/Qwen/Qwen3-8B-GGUF:Q4_K_M qwen3:8b
& $o cp hf.co/Qwen/Qwen3-Embedding-0.6B-GGUF:Q8_0 qwen3-embedding:0.6b
& $o cp hf.co/Qwen/Qwen3-4B-GGUF:Q4_K_M qwen3:4b
```

Em outra rede, `ollama pull qwen3:8b` e `ollama pull qwen3-embedding:0.6b` (biblioteca oficial do Ollama) também servem.

Depois, crie os modelos com o template corrigido (sem isso o raciocínio do Qwen3 vaza na resposta, ver [33](33-estuvia-ai.md#3-modelo-escolhido-qwen3-8b-q4_k_m-com-template-corrigido)):

```powershell
npm run ai:start -- --no-warm
npm run ai:setup     # cria estuvia-qwen3:8b e estuvia-qwen3:4b a partir de scripts/ai/modelfiles
```

## 3. Configurar

```powershell
copy scripts\ai\ai.env.example .env.ai.local
```

Os valores do exemplo são os medidos nesta máquina:

| Variável | Valor | Por quê |
|---|---|---|
| `MENTOR_PROVIDER` / `MENTOR_MODEL` | `ollama` / `estuvia-qwen3:8b` | 8B teve a melhor qualidade e cabe 100% na GPU |
| `AI_MAX_CONTEXT_TOKENS` | `8192` | o prompt real tem 3,6–4,9 mil tokens; 4096 corta as regras |
| `AI_MAX_CONCURRENT_REQUESTS` | `1` | duas gerações ao mesmo tempo dividem a GPU de 8 GB |
| `AI_MAX_TOOLS` | `8` | menos ferramentas = prompt menor e escolhas melhores num modelo pequeno |
| `OLLAMA_KEEP_ALIVE` | `10m` | o modelo sai da GPU 10 min depois da última mensagem (`0` = descarrega na hora) |
| `OLLAMA_USE_MMAP` | `false` | RAM do 8B: 2,1 GB → 0,8 GB |
| `AI_ENABLE_RAG` / `AI_EMBED_MODEL` | `true` / `qwen3-embedding:0.6b` | busca semântica multilíngue |
| `AI_ENABLE_MEMORY` | `true` | permite ao estudante **ativar** o histórico de conversas (continua opcional para cada um) |
| `AI_LOCAL_ONLY` | `true` | recusa servidor de IA fora de 127.0.0.1 |
| `AI_DAILY_TOKENS_PER_USER` | `0` | modelo local não cobra por token |
| `MENTOR_TIMEOUT_MS` / `MENTOR_DEADLINE_MS` | `90000` / `180000` | a 1ª mensagem inclui carregar o modelo na GPU |

## 4. Indexar a base (RAG)

```powershell
npm run ai:index
```

Lê ~450 trechos (FAQ, regras do DUA, processo real, manual, missões, documentos, visto, TIE, bolsas, moradia…), gera os embeddings (~22 s) e salva em `data/ai/rag-index.json`. Rode de novo quando o conteúdo mudar: só os trechos alterados são reprocessados. Pelo painel: **#/admin/ia → Reindexar base**.

## 5. Iniciar e parar

```powershell
npm run ai:start     # Ollama em 127.0.0.1 + modelo e embeddings na GPU
npm run dev:ai       # Estuvia com a IA local (porta 3000)
```

Consumo medido com tudo carregado:

| | VRAM | RAM |
|---|---|---|
| `estuvia-qwen3:8b` (contexto 8192) | 5,06 GB (100% na GPU) | ~0,8 GB |
| `qwen3-embedding:0.6b` | 0,96 GB (100% na GPU) | ~0,6 GB |
| Placa inteira (com o Windows) | 7,6 de 8,2 GB | — |

Se o `ai:status` mostrar menos de 100% na GPU, outro programa está usando a placa (jogos, edição de vídeo, abas pesadas). O modelo continua funcionando, só mais lento. Feche o programa ou use `MENTOR_MODEL=estuvia-qwen3:4b` (3,1 GB).

Para liberar a GPU: `npm run ai:stop`, ou só descarregar e manter o Ollama no ar: `npm run ai:stop -- --keep-server`.

## 6. Conversar com a Estuvia AI

1. Abra http://localhost:3000, entre (ou crie uma conta) e clique no botão **Mentor** (canto inferior direito) ou vá em `#/mentor`.
2. O selo mostra **IA ativa**, e a linha "Ambiente de testes · Ollama (estuvia-qwen3:8b)" aparece porque `AI_ENV=local`. Em produção o estudante não vê o modelo.
3. A resposta aparece enquanto é escrita, com o status ("Consultando a base oficial da Estuvia…"), as **fontes consultadas** (data de revisão e selo "oficial"), cartões e sugestões.
4. Alterações (agenda, missão, memória…) chegam como **proposta**: nada muda até você clicar em **Confirmar**.
5. O relógio no topo do painel abre as conversas anteriores, se você ativou o histórico em **O que o Mentor sabe**.

A 1ª mensagem depois de carregar o modelo leva mais tempo; as seguintes, de 3 a 6 s.

## 6b. Voz: "eu falo, ele escreve"

O botão de **microfone** no Mentor grava a sua fala e escreve o texto na caixa de mensagem. Você revisa e envia. A transcrição é **local**: whisper.cpp rodando no seu PC; o áudio não vai para nenhum serviço externo, não é gravado em disco e o texto não vai para log.

Instalação (feita nesta máquina em 28/11/2026, com o sha256 conferido no GitHub e no Hugging Face):

```powershell
# 1. whisper.cpp para Windows, versão CPU com BLAS (21 MB), em %LOCALAPPDATA%\Programs\whisper.cpp
#    https://github.com/ggml-org/whisper.cpp/releases  →  whisper-blas-bin-x64.zip (b5907)
# 2. Modelo em %LOCALAPPDATA%\Programs\whisper.cpp\models
#    https://huggingface.co/ggerganov/whisper.cpp  →  ggml-small-q5_1.bin (181 MB)
#    opcional, mais preciso e mais lento: ggml-large-v3-turbo-q5_0.bin (547 MB)
```

No `.env.ai.local`: `AI_ENABLE_STT=true`, `AI_STT_URL=http://127.0.0.1:8178` e `AI_STT_MODEL=ggml-small-q5_1.bin`. O `npm run ai:start` liga o servidor de transcrição junto com o Ollama, e o `npm run ai:stop` desliga os dois. O microfone só aparece quando o serviço está no ar.

**Por que na CPU:** a GPU de 8 GB já está com 7,6 GB ocupados pelo Mentor (8B + embeddings).

**Medição** (linha de comando, ~12 s de fala em português, incluindo carregar o modelo): small em 3,1 s e turbo em 11,2 s; os dois transcreveram a frase de teste sem erro. Com o servidor no ar o modelo fica carregado, então cada pedido deve levar menos que isso; **essa medição ainda não foi feita**.

Limites: até 60 s por gravação e 60 gravações por hora por conta. O navegador pede permissão para usar o microfone na primeira vez.

Em produção a Vercel bloqueia o microfone (`Permissions-Policy: microphone=()` no `vercel.json`) e não há servidor de transcrição. Para ligar lá, troque para `microphone=(self)` e aponte `AI_STT_URL` para um whisper-server atrás de proxy com chave (`AI_STT_API_KEY`), como o Ollama no [35](35-estuvia-ai-migracao.md).

## 7. Painel do administrador

`#/admin/ia` (conta do `ADMIN_EMAIL`): Ollama, modelos carregados (GPU × RAM), GPU, tempos (média, p95), RAG, fila, guardas acionadas, base indexada, **Reindexar base**, **Liberar GPU** e **Testar a IA** (a pergunta roda com a conta do admin).

## 8. Testes

```powershell
npm test                              # tudo, inclusive tests/estuvia-ai.test.js (Ollama falso, sem GPU)
npm run ai:eval                       # qualidade com o modelo real: 17 cenários (precisa do ai:start)
npm run ai:eval -- estuvia-qwen3:4b   # mesmo teste com outro modelo
npm run ai:eval-embeddings            # compara BM25 × embeddings e calibra o limiar do "não sei"
npm run ai:bench                      # VRAM/RAM, tokens/s e carga por modelo e janela de contexto
```

`ai:eval` usa um banco temporário: não toca o `data/db.json`. Resultados em `data/ai/`.

## Problemas conhecidos

**`ollama pull qwen3:8b` falha com `x509: certificate signed by unknown authority`.** Nesta rede, o endereço de download da biblioteca do Ollama (`*.r2.cloudflarestorage.com`) recebe um certificado falso ("Packetland / core1.netops.test"). Algo entre o PC e a internet (roteador, provedor ou filtro) intercepta esse domínio. O `registry.ollama.ai` e o Hugging Face passam com certificados legítimos. **Não desligue a verificação TLS.** Use os comandos `hf.co/...` do passo 2 e, se puder, investigue o filtro da rede: um certificado falso num domínio de nuvem é sinal de interceptação.

**O Mentor responde "A IA está indisponível agora".** Rode `npm run ai:status`. Se o Ollama estiver fora do ar, use `npm run ai:start`. Se o modelo não estiver na lista, faça os passos 2 e o `ai:setup`.

**Respostas lentas (> 20 s).** Veja a % na GPU no `ai:status`. Opções diferentes de carga (`use_mmap`, `num_ctx`) entre chamadas fazem o Ollama recarregar o modelo: use sempre os comandos `npm run ai:*`, que leem o mesmo `.env.ai.local`.

**O raciocínio em inglês aparece na resposta ("Okay, the user…").** Você está usando `qwen3:8b` em vez de `estuvia-qwen3:8b`. Rode `npm run ai:setup`.
