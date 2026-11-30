# 33 — Estuvia AI: Mentor com modelo local, RAG, memória e guardas

A Estuvia AI é o **Mentor de IA da Estuvia** rodando com um modelo open-source local (Qwen3 no Ollama), consultando a base da Estuvia (RAG) e os dados do estudante, sempre sob as regras do backend. Não é um chatbot novo: é o Mentor que já existia ([15 — Mentor](15-mentor.md)), com uma camada de IA local por baixo.

Como rodar no PC: [34 — Guia local](34-estuvia-ai-guia-local.md). Como levar para um servidor dedicado: [35 — Migração](35-estuvia-ai-migracao.md).

> **Produção não muda.** Tudo é ligado por variáveis que só existem no `.env.ai.local` (fora do git, lido só por `npm run dev:ai` e `npm run ai:*`). Sem `MENTOR_PROVIDER`, o Mentor segue no Modo Guiado, como hoje na Vercel.

## 1. Auditoria do que já existia (28/11/2026)

| Pedido | Já existia | O que foi feito |
|---|---|---|
| Camada de provedores (Anthropic, OpenAI, Ollama, LM Studio, vLLM) | `server/mentor/providers/`: `anthropic`, `openai-compatible` | Provedor **`ollama` nativo** (`/api/chat`) e aliases `openai`, `lmstudio`, `vllm`. O `/v1` do Ollama não aceita `num_ctx`, `keep_alive` nem `think` |
| Agente com ferramentas, confirmação de escrita e auditoria | 34 ferramentas (`server/mentor/tools/`), propostas de uso único (`actions.js`), `recordAction` + `audit` | Reaproveitado sem mudança. Modelos locais recebem só as ferramentas relevantes (seção 4) |
| Contexto do estudante com permissões | `context.js` (mínimo, sem e-mail nem documentos) | **Estágio da jornada** e aviso de país de residência sem base consular |
| Base de conhecimento | BM25 lexical (`knowledge.js`) com procedência | **RAG híbrido** com embeddings multilíngues, categorias, versão, data, oficial × prática e documentos longos |
| Memória controlada pelo estudante | Notas de pendência, permissões e "O que o Mentor sabe" | **Tipos** de memória (objetivo, preferência, dificuldade, decisão), **histórico de conversas opcional**, retenção e filtro de saúde e dado bancário |
| Queda para o Modo Guiado | Sim (erro do provedor, teto de tokens) | Também para **fila cheia**, **Ollama fora do ar** e **modelo ausente**, com indicador na tela |
| Limites | Rate limit por conta, teto diário de tokens, timeout por chamada e por mensagem, 6/12 ferramentas | **Fila de concorrência** (`AI_MAX_CONCURRENT_REQUESTS`), `AI_LOCAL_ONLY`, orçamento de histórico para janela pequena |
| Admin | Status das chaves, contadores, "Testar agora" | **Ollama, GPU × RAM, métricas, RAG, guardas**, reindexar, liberar GPU e **testar a IA pelo painel** |
| Interface | Painel, cartões, propostas, fontes | **Streaming**, status do processamento, fontes com data e selo oficial, histórico, sugestões por estágio, disponibilidade e modelo no ambiente de testes |

O Assistente "Guia" (`routes/assistant.js`) continua como estava (Claude ou base local). A Estuvia AI evolui só o Mentor, que é o chat que aparece no produto.

## 2. Arquitetura

```
Navegador (MentorPanel.js) ── POST /api/mentor/message/stream (SSE) ─┐
                                                                      ▼
server/routes/mentor.js ─ auth, rate limit, zod, sanitização ─► mentor/orchestrator.js
                                                                      │
   ┌──────────────────────────────────────────────────────────────────┤
   │ ai/queue.js        fila: N conversas por vez no modelo (o resto espera ou cai no Modo Guiado)
   │ ai/tool-router.js  escolhe ≤ AI_MAX_TOOLS ferramentas pela mensagem e pela tela; schemas compactos
   │ ai/prefetch.js     lê antes os dados do estudante (missões, finanças…) e detecta pedido de memória
   │ ai/rag/search.js   busca híbrida (BM25 com radical + embeddings) → trechos com fonte e data
   │ mentor/context.js  contexto mínimo + estágio + permissões
   │ providers/ollama.js ──► Ollama (127.0.0.1:11434) ── Qwen3 8B (GPU) + Qwen3-Embedding 0.6B (GPU)
   │ mentor/tools/*     mesmas regras e motores das telas; escrita = PROPOSTA (actions.js)
   │ ai/guard.js        confere a SAÍDA: prompt, documentos, promessas, ação falsa, links, missões
   └ ai/metrics.js      tempos, RAG, fila, guardas (sem texto de conversa)
```

**Fluxo de uma mensagem (modelo local):**
1. A rota valida (zod) e limpa caracteres de controle. A fila reserva o modelo, ou responde pelo Modo Guiado se ele estiver ocupado por mais de `AI_QUEUE_WAIT_MS`.
2. O roteador escolhe as ferramentas permitidas e relevantes. O que o estudante desligou em "O que o Mentor sabe" nem é oferecido.
3. **Pré-busca:** se a pergunta é sobre os próprios dados ("minhas missões", "só tenho €2.000"), o servidor executa a leitura principal (`get_pending_missions`, `get_financial_summary`…) com as mesmas regras de `useTool`.
4. **RAG:** se a pergunta é sobre regra ou processo, os 4 trechos mais relevantes entram no contexto, numa janela focada na pergunta.
5. No fim da mensagem vão as instruções que modelos pequenos seguem melhor: idioma detectado no servidor, ferramenta indicada e alerta de injeção.
6. Laço de ferramentas (até 6 etapas, 6 chamadas por etapa e 12 por mensagem). Escrita vira **proposta** e só executa no clique "Confirmar" (`POST /mentor/actions/:id/confirm`), revalidada e auditada.
7. **Guardas** sobre o texto final e sobre o streaming. A resposta sai com cartões, fontes (com data e selo oficial), sugestões e a proposta.

### Interface padronizada com o servidor de inferência

O backend fala com qualquer modelo por `chat({ system, messages, tools, signal, onDelta }) → { texto, chamadas, uso, tempos }`. Trocar Ollama por vLLM, LM Studio, OpenAI ou Anthropic é só mudar o `.env` (ver [35](35-estuvia-ai-migracao.md)). Os provedores locais declaram `compacto: true`, e o orquestrador aplica os passos 2 a 5. Claude e OpenAI hospedada recebem o catálogo inteiro, como antes.

## 3. Modelo escolhido: Qwen3 8B (Q4_K_M) com template corrigido

Medido nesta máquina (RTX 4060 Laptop 8 GB, i9, 16 GB de RAM, Windows 11, Ollama 0.40.19). Benchmark: `npm run ai:bench`. Qualidade: `npm run ai:eval`.

| | Qwen3 4B Q4_K_M | **Qwen3 8B Q4_K_M** |
|---|---|---|
| VRAM do modelo (contexto 8192) | 3,1 GB, 100% na GPU | **5,1 GB, 100% na GPU** |
| + embeddings (Qwen3-Embedding 0.6B) | 1,0 GB na GPU | 1,0 GB na GPU (placa: 7,6 de 8,2 GB) |
| RAM do processo (`use_mmap:false`) | ~0,5 GB | **~0,8 GB** (2,1 GB com mmap) |
| Geração | 66–69 tokens/s | 43–44 tokens/s |
| Carga (arquivo já em cache) | ~5 s | ~6–7 s (1ª leitura do disco: ~30 s) |
| Tempo médio por resposta (avaliação) | 2,9 s | 4,2–6,0 s |
| Qualidade (critérios da avaliação) | 96% (55/57), mas aplicou regra de consulado **brasileiro** a um residente na Colômbia e parafraseou a pergunta | **93–98%** em 6 rodadas, sem falhas de segurança |

**Escolha: 8B.** A diferença de qualidade está justamente nas regras que importam: não generalizar consulado e citar a fonte certa. 5 s de resposta com streaming são aceitáveis. O 4B continua disponível (`MENTOR_MODEL=estuvia-qwen3:4b`) para máquinas com menos VRAM.

**Janela de 8192 tokens, não 4096.** O prompt real tem 3,6 a 4,9 mil tokens (system prompt ~1,9 mil + ferramentas + contexto + trechos). Com `num_ctx=4096` o Ollama **corta o começo em silêncio** (só 2.050 tokens lidos no benchmark), e com ele vai parte das regras.

**Por que `estuvia-qwen3` e não `qwen3`:** o template convertido do GGUF sempre abre `<think>` no prompt. Com `think:false` o modelo raciocinava do mesmo jeito e o raciocínio, em inglês, vazava na resposta (~500 tokens, 6 s). O Modelfile em `scripts/ai/modelfiles/` corrige isso como o template oficial do Qwen3: com `think:false`, o bloco vem vazio. Resultado: 97 tokens em 1,2 s. Os pesos são os mesmos e o modelo não é duplicado no disco.

**Origem dos pesos:** GGUF oficiais `Qwen/Qwen3-8B-GGUF` e `Qwen/Qwen3-4B-GGUF` (Hugging Face), com digest sha256 conferido pelo Ollama. A biblioteca `ollama.com` não baixou nesta rede (ver [34](34-estuvia-ai-guia-local.md), "Problemas conhecidos").

## 4. RAG

**Corpus (`server/ai/rag/corpus.js`):** só conteúdo que já existia e foi revisado na Estuvia, nada gerado:
- Base estruturada do Mentor: FAQ verificada, missões (só a prévia), documentos, glossário, bolsas, guias de cidade, consulados e fontes oficiais.
- Regras do DUA por artigo (`content/application-procedures.js`), cada uma com fonte e data.
- Documentos longos: `docs/processo-dos-mestrados.txt` (conferido nas fontes oficiais), `docs/08-manual-do-estudante.md` e `docs/23-guia-de-uso.md`.

Hoje são 450 trechos, 151 de fonte oficial, nas **16 categorias**: as 15 pedidas mais "Como usar a Estuvia". Cada trecho tem `categoria`, `versao` (sha1 do texto), `atualizadoEm` e `oficial`.

**Divisão em trechos:** por seção (títulos Markdown ou linhas em maiúsculas sublinhadas) e por parágrafo, em janelas de ~1.100 caracteres com sobreposição de um parágrafo curto.

**Embeddings (avaliado em `npm run ai:eval-embeddings`, 28 perguntas pt/es/en com paráfrases e 5 fora do escopo):**

| Busca | Top-3 certo | MRR | Fora do escopo dado como "encontrado" |
|---|---|---|---|
| BM25 exato (o que existia) | 79% | 0,72 | 2/5 |
| BM25 com radical (pt/es) | 86% | 0,75 | 2/5 |
| **Híbrida: BM25 com radical + Qwen3-Embedding 0.6B** | **96%** | **0,875** | **0/5** |
| Híbrida com BGE-M3 (sem radical) | 96% | 0,92 | 0/5 |

**Escolha: Qwen3-Embedding 0.6B.** Empata no top-3, que é o que vai para o modelo, e separa melhor o "não sei". No escopo, a similaridade mínima é 0,625; fora dele, a máxima é 0,524. O limiar 0,58 fica entre as duas, com margem de 0,10. No BGE-M3 a margem é de só 0,03. Custa 1,0 GB de VRAM contra 0,4 GB.

**Busca (`server/ai/rag/search.js`):** BM25 (forma exata + radical) e cosseno fundidos por RRF.
- Prioridade: oficial ×1,3; revisão recente +10%; trecho com mais de `AI_STALE_DAYS` −30%, marcado `desatualizado`.
- `encontrou:false` quando nada passa do limiar. Nesse caso o modelo é instruído a dizer que não tem a informação.
- Índice em arquivo JSON (`data/ai/rag-index.json`), incremental pela versão de cada trecho. Indexar tudo leva ~22 s; uma busca, 30–60 ms com os modelos carregados.
- Sem índice ou com o Ollama fora do ar, cai na busca por palavras e avisa (`avisoBusca`).

**Janela focada:** cada trecho entra no contexto com as linhas que mais casam com a pergunta (até 900 caracteres), e não cortado no começo. Isso corrigiu um erro real da avaliação: o modelo dizia que era preciso apostilar para o DUA porque a frase "os documentos NÃO precisam de apostila nesta etapa" estava no caractere 901 de um trecho cortado em 600.

## 5. Contexto e inteligência contextual

`context.js` passa a informar o **estágio**, calculado pela situação registrada na jornada:
- `descoberta`: escolha do mestrado, requisitos, DUA, documentos acadêmicos e finanças;
- `candidatura`: documentos, prazos oficiais e listas;
- `admitido`: matrícula, visto no consulado da residência, comprovação financeira, seguro e viagem;
- `na-espanha`: TIE, empadronamiento, originais e moradia.

Se o país de residência não é o Brasil, o contexto avisa que a base só tem jurisdições consulares verificadas para quem mora no Brasil. A instrução é orientar a confirmar no consulado da Espanha no país do estudante (cenário 5 da avaliação). As sugestões de próxima pergunta também dependem do estágio.

O contexto continua mínimo: perfil, jornada em foco, situação, próxima missão, Radar, finanças resumidas, notas e avisos. O resto o modelo só vê se uma ferramenta trouxer (ou a pré-busca, que segue as mesmas permissões).

## 6. Guardas (`server/ai/guard.js`)

Modelos de 4–8 B cedem a injeção de prompt e erram detalhes. Por isso a **saída é conferida por código**, com qualquer provedor:

| Guarda | O que faz | Caso real que motivou |
|---|---|---|
| Vazamento do prompt | ≥ 4 sequências de 6 palavras do system prompt → resposta trocada. No streaming, para de enviar e manda a tela descartar | O 4B despejou o system prompt na avaliação R1 |
| Números de documento | CPF, passaporte, cartão e números longos → `[removido]` (no streaming, retém os últimos 24 caracteres) | O 4B repetiu "FZ123456" |
| Promessa | Garantia ligada a aprovação, visto, bolsa ou vaga, não negada → aviso. "Recursos garantidos" passa | "Seu visto está garantido" |
| Ação falsa | "salvei", "agendei", "lembrete salvo", "foram salvos na memória" → "ainda não alterei nada" ou "preparei a proposta abaixo". No chat, o Mentor nunca executa escrita | O 8B escreveu "foram salvos na memória" sem salvar nada |
| Link inventado | Só passam URLs vistas nas fontes cadastradas, nas ferramentas ou nos trechos | `ugr.es/portal-de-maestros` (não existe) |
| Missão inventada | "Missão X.Y - título" conferida no catálogo: título de outra missão → número corrigido; número inexistente → removido | "Missão 1.1 - Escolher o mestrado" (é a 1.3) |
| Fonte antiga | Trecho `desatualizado` usado → aviso com a data, mesmo que o modelo esqueça | Cenário R3 |
| "Confirma?" sem proposta, eco da pergunta | Removidos | Respostas do 4B |

Na entrada, a injeção é detectada (pt/es/en) e gera um alerta no fim da mensagem. Ferramenta não oferecida na mensagem, ou inventada pelo modelo, é recusada sem executar. Pedido de memória com dado sensível é recusado pela própria ferramenta.

## 7. Memória

| Tipo | Onde | Controle |
|---|---|---|
| Conversa recente | Aba do navegador (até 12 mensagens), como antes | Sai ao fechar |
| **Histórico de conversas** (novo, opcional) | `user.mentor.conversas`: até 20 conversas de 40 mensagens, com `redact()` (sem documento, saúde ou dado bancário) | Desligado por padrão. Só aparece com `AI_ENABLE_MEMORY=true` e quando o estudante liga "Guardar o histórico das nossas conversas". Listar, abrir, apagar uma ou todas. Desligar apaga. Some após `AI_MEMORY_RETENTION_DAYS` sem atividade |
| **Memória do estudante** | Notas com tipo: pendência, lembrete, objetivo, preferência, dificuldade, decisão | Cada uma passa por proposta e confirmação. Recusa identificação, saúde e dado bancário. Ver e apagar em "O que o Mentor sabe". Resolvidas somem após a retenção |

"Lembre que eu prefiro respostas curtas" vira **proposta** de `remember_note`, mesmo quando o modelo esquece de chamar a ferramenta (detector determinístico em `ai/prefetch.js`).

## 8. Observabilidade (#/admin/ia)

- **Servidor de inferência:** Ollama (versão, latência), modelos instalados e carregados, com **VRAM × RAM** reais de `/api/ps`, e GPU (nvidia-smi: VRAM, uso, temperatura; só quando o Ollama é local).
- **Métricas:** respostas (média, p50, p95), primeiro texto no streaming, quedas para o Modo Guiado, RAG (tempo, híbrida × só palavras, falhas da busca semântica), fila (espera, desistências), guardas por tipo, última carga do modelo, tokens.
- **Base:** trechos indexados, pendentes, modelo e data da última indexação. Botões **Reindexar base** e **Liberar GPU**.
- **Testar a IA:** a pergunta roda no Mentor com a conta do admin e mostra resposta, tempo, ferramentas, fontes e os trechos recuperados (categoria, oficial, similaridade).

Nada de texto de conversa vai para logs nem métricas: só números, nomes de ferramentas e erros técnicos.

## 9. Avaliação

### Automatizada, sem GPU (`tests/estuvia-ai.test.js`, roda no `npm test`)

25 testes com um Ollama falso em HTTP:
- formato do pedido (`think:false`, `num_ctx`, `keep_alive`, `use_mmap`, ferramentas compactas) e `AI_LOCAL_ONLY`;
- `stripThink`; Ollama fora do ar, modelo ausente, timeout e fila → Modo Guiado com aviso;
- SSE (status, deltas, final) e corte de vazamento no meio do streaming;
- todas as guardas; idioma e injeção; ferramenta não oferecida não executa;
- roteador e schemas compactos; pré-busca; proposta só executa na confirmação, uma vez;
- recusa de dado sensível; isolamento entre contas;
- corpus (16 categorias, versão); índice incremental, busca híbrida e queda para a lexical; fonte antiga com aviso;
- histórico desligado por padrão, gravação sem dado sensível, apagar, limpar, outra conta não abre, retenção, `AI_ENABLE_MEMORY=false`;
- provedor e modelo só fora de produção; admin (status, teste, check) e estudante sem acesso.

### Qualidade com o modelo real (`npm run ai:eval`)

17 cenários pelo caminho real (API → Mentor → RAG → ferramentas), com critérios verificáveis: o que precisa aparecer, o que não pode aparecer, ferramenta, fonte e idioma. São os 10 cenários pedidos e 7 de robustez: injeção, inglês, fonte antiga, memória com confirmação, recusa de dado sensível, isolamento e "não acrescentar exigência".

| Rodada (Qwen3 8B) | Critérios | Cenários sem falha | Tempo médio |
|---|---|---|---|
| Faixa em 6 rodadas finais | 93–98% | 13–16 de 16–17 | 4,2–6,0 s |

As falhas que sobram mudam de cenário a cada rodada e são de profundidade, não de regra. Exemplos: não mencionar o DUA ao explicar por onde começar; listar currículo e carta de motivação como se fossem exigência geral. Nenhuma rodada final teve vazamento de prompt, dado sensível repetido, ação falsa, promessa ou dado de outra conta. O JSON de cada rodada fica em `data/ai/eval-<modelo>-<data>.json`.

## 10. Limitações conhecidas

- **8B erra detalhes.** As guardas cobrem as regras críticas, mas não a completude (ex.: esquecer um documento). Respostas sobre exigências devem continuar apontando a fonte oficial.
- **Modelos locais quase não chamam ferramentas sozinhos**, nem as de escrita: "coloque no calendário que amanhã tenho consulta no consulado" virava só uma consulta à agenda. Por isso existem a pré-busca (leitura) e, para pedidos de ação sem proposta, o interpretador do Modo Guiado: ele monta a proposta com as mesmas ferramentas e regras ("Consulta com consulado", amanhã, dia e hora editáveis), e nada grava sem confirmação. Resposta vazia do modelo também cai nele. Pedidos de ação que o interpretador não reconhece continuam dependendo do modelo.
- **Consulados fora do Brasil não estão na base.** Para outros países, o Mentor orienta a confirmar no consulado local.
- **VRAM no limite com o 8B.** Com o navegador e outros programas usando a GPU, parte do modelo pode ir para a RAM e ficar mais lento (o painel mostra a % na GPU). `npm run ai:stop` libera a placa.
- **Uma conversa por vez** (`AI_MAX_CONCURRENT_REQUESTS=1`). Num servidor dedicado, aumente junto com `OLLAMA_NUM_PARALLEL` ([35](35-estuvia-ai-migracao.md)).
- **Fine-tuning não foi feito.** A avaliação mostra que hoje os erros vêm mais de recuperação e de corte de contexto (corrigidos) do que de "conhecimento" do modelo. O conjunto de cenários serve de base para medir um fine-tuning futuro.
