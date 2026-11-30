# 11 — Radar de Oportunidades

Central que **descobre e monitora** oportunidades de estudo no exterior a partir de fontes oficiais e as conecta à jornada:
**Radar → Jornada → Rodadas → Missões → Agenda AI → Assistente de IA.**

Princípio: nenhum dado sobre abertura de inscrições é apresentado como confirmado sem fonte oficial, e **nunca** reaproveitamos o calendário de um ano como se fosse de outro. O ano anterior aparece somente como "Referência histórica", identificado como tal.

## Estado atual (Etapas 1, 2 e 3 entregues; Etapa 4 pendente)

| Etapa | Situação |
|---|---|
| 1 — Radar funcional (UGR + catálogo DUA) | ✅ Catálogo oficial da UGR (138 másteres, curso 2026/2027), cards, filtros, detalhe, links oficiais. O conector DUA consulta o catálogo das nove universidades públicas andaluzas e da UNIA; ele registra nome e ficha oficial, sem inferir requisitos não coletados. Calendário DUA 2026/2027 cadastrado; 2027/2028 aparece como **Não anunciado**. |
| 2 — Monitoramento automatizado | ✅ Conectores do calendário DUA, do listado UGR e das fichas UGR; snapshots com hash; comparação; validação; fila de revisão; agendador. |
| 3 — Alertas e Agenda AI | ✅ "Avise-me quando abrir", alertas sem duplicação, sugestões de Agenda com prazos oficiais preservados e detecção de mudanças. Prazos oficiais aparecem nas missões e na Agenda da jornada. |
| 4 — Expansão | ⏳ Conferir requisitos detalhados por programa nas outras universidades, conectar bolsas e cobrir outras regiões. Cada região precisa de conectores e regras próprias — **não presumir DUA fora da Andaluzia**. |

## Arquitetura

```
server/radar/
├── registry.js        SourceRegistry inicial (prioridade = autoridade normativa), canal de candidatura
├── http.js            Coleta educada: User-Agent, robots.txt, 4 s entre requisições por domínio, timeout,
│                      para em 401/403/429 (nunca contorna bloqueios), decodificação latin1/utf-8
├── dates.js           Datas em espanhol → ISO pelo ano do curso; fuso Europe/Madrid
├── connectors/
│   ├── dua-calendar.js   Calendário de másteres do DUA (fases, candidatura, adjudicações, resultas…)
│   ├── ugr-catalog.js    Listado oficial de másteres da UGR
│   └── ugr-program.js    Ficha de cada máster (curso, ECTS, código, coordenação, web, modalidade)
├── pipeline.js        coleta → snapshot → extração → validação → comparação → revisão/publicação
├── status.js          Estados determinísticos (nenhum estado vem de texto de IA)
├── notify.js          Alertas por mudança publicada e por data (abertura, prazo, resultados, confirmação)
├── service.js         Consultas, filtros, indicadores, detalhe, Agenda, contratos para jornada/assistente
├── admin.js           Painel: revisão, correções com evidência, registro manual (BOJA), simulação dev
├── scheduler.js       A cada 15 min roda fontes vencidas; a cada hora recalcula alertas por data (servidor comum).
│                      Na Vercel, runScheduled() roda via GET /api/cron/radar (routes/cron.js, CRON_SECRET)
├── db.js              Persistência em data/radar.json (escrita atômica) + snapshots brutos em data/radar-snapshots/
└── seed/              HTML oficial capturado em 24/10/2026 (carga inicial offline e testes)
server/routes/radar.js        API do estudante
server/routes/radar-admin.js  API do painel
public/js/views/radar.js      Explorar Oportunidades + detalhe
public/js/views/radar-admin.js Painel administrativo
public/css/radar.css
tests/radar.test.js
```

Com `DB_PROVIDER=supabase`, o estado do Radar (`sources`, `snapshots`, `programs`, `opportunities`, `windows`, `events` etc.) é persistido nas tabelas `radar_*` (uma por coleção; ver `docs/29-banco-de-dados.md`). Os snapshots HTML brutos continuam em `data/radar-snapshots/`.

### Fontes monitoradas

| Fonte | Método | Frequência | Autoridade |
|---|---|---|---|
| Calendário DUA (`mo_calendario.php`) | HTML público | 6 h | datas de candidatura |
| Listado de másteres UGR | HTML público | 24 h | catálogo |
| Fichas dos másteres UGR | HTML público, 12 por execução | 2 h (≈ todas por dia) | dados do programa |
| BOJA | revisão manual (buscador bloqueado por robots.txt) | — | normativa (prioridade máxima) |
| Catálogo DUA (`mo_catalogo.php`) | HTML público, consulta POST por universidade e fase, 2 universidades por execução | 3 h (≈ todas a cada 15 h) | oferta DUA; vínculo do código DUA |
| Fichas dos másteres no DUA (`mo_catalogo_ficha.php`) | HTML público, POST com o código DUA, 10 por execução | 2 h (≈ todas por dia) | critérios de seleção, requisitos, idioma exigido, graduações de acesso |
| Portal DUA, SAAP UGR | revisão manual | — | canal / orientação |

As frequências são metas configuráveis, não garantia de atualização instantânea. Falhas usam recuo exponencial (15 min → até a frequência da fonte). As execuções são dimensionadas para caber numa função serverless de 60 s (medido: catálogo ≈ 22 s por lote de 2 universidades; fichas ≈ 3,6 s cada).

#### Ficha do máster no DUA (critérios e requisitos)

A ficha que o portal do DUA abre no botão "Ver ficha" é a fonte mais completa e padronizada para as dez universidades públicas andaluzas. O conector `connectors/dua-program.js` extrai:

- **Critérios e pesos** ("CRITERIOS Y BAREMO"): ex.: nota média 40 %, currículo 30 %, entrevista 20 %, idiomas 10 %. "Somente nota do expediente" quando a ficha diz que não há outros critérios.
- **Requisitos adicionais**, com a marcação oficial de obrigatório (vermelho = "de obligado cumplimiento").
- **Idioma exigido**, *derivado* do texto dos requisitos (idioma + nível do QECR mais próximo da menção). Sempre exibido com a frase oficial. Requisito não obrigatório só conta se o texto exigir algo ("se requerirá", "será necesario"); regras de preferência e menções como "título español" são ignoradas.
- **Graduações de acesso** por preferência (alta/média/baixa), condicionadas a requisito e demais aceitas, inclusive as linhas genéricas "titulación equivalente a…", que costumam enquadrar o diploma estrangeiro.
- Início e fim do curso, centro.

Vagas e preço não constam da ficha. Ficha devolvida em branco (código inexistente) vai para revisão e nunca vira "sem requisitos".

**Vínculo UGR ↔ DUA.** A UGR tem catálogo próprio (fonte principal da lista de másteres); o catálogo do DUA usa outros códigos. Ao coletar o catálogo DUA de uma universidade com catálogo próprio, o pipeline **não cria cópias** `dua-*`: grava `duaCodigo` no programa existente, casando pela web própria do máster (presente nos dois catálogos) e, na falta dela, pelo nome normalizado. Só vínculos únicos nos dois sentidos são aceitos; os demais vão para uma revisão `vinculo-dua`. Medido em 12/11/2026: 111 de 138 másteres UGR vinculados (os restantes são duplos, Erasmus Mundus, sedes de Ceuta/Melilla e títulos fora do DUA). Universidades sem catálogo próprio recebem os programas `dua-<código>` diretamente.

Os dados chegam à interface em três lugares: painel **Como funciona a seleção** no detalhe do Radar; filtro **Meu nível de espanhol** (sem ficha DUA, o máster fica fora do filtro: não presumimos "não exige"); e `programForJourney` (`idioma` no formato do catálogo, `outrosIdiomas`, `criterios`), que alimenta a elegibilidade (missão 1.4), a aplicabilidade da missão 2.5 e as dicas.

**Em produção (Vercel):** não há processo contínuo; a coleta agendada (`GET /api/cron/radar`, chamada pelo Vercel Cron diário e pelo GitHub Actions a cada 2 h, ver `LANCAMENTO.md`) roda as fontes vencidas. **O site da Junta de Andalucía recusa conexões da Vercel** (verificado em 13/11/2026: o `robots.txt` falha de lá e responde normalmente de uma conexão residencial). As fontes desse host ficam fora do agendador (`RADAR_IMPORT_ONLY_HOSTS`) e são atualizadas por `npm run radar:import` (`scripts/radar-import.mjs` → `POST /api/radar/admin/import` → `server/radar/replay.js`, que reprocessa as páginas gravadas pelo pipeline normal). Fora da Vercel, ainda vale: no painel do Radar, rode "Catálogo de másteres do DUA" uma vez (a UGR vai primeiro enquanto não tiver vínculo) e depois "Fichas dos másteres no DUA" até cobrir os ~111 programas (≈ 11 execuções de 10).

#### Nota média na escala espanhola

Muitos másteres selecionam só ou principalmente pela nota média. O procedimento oficial do DUA para título estrangeiro (fonte O1) converte a média com a fórmula do art. 7: **Ce = 5 + 5 × (Co − Cm) / (CM − Cm)** (Co = média de origem; Cm = mínima para aprovação; CM = máxima da escala). Pelo art. 4, sem o histórico com a média final ou sem o certificado da escala, vale a mínima aprovatória (5). A convocatória também aceita a declaração de equivalência do Ministério, que segue outra metodologia.

- `public/js/data/grade.js` (módulo puro, usado no navegador e no servidor): `duaGrade`, `profileGrade`, `usesGrade` (critério do baremo que usa a nota) e `fmtNota`. A mínima para aprovação é sempre informada pelo estudante, porque muda de uma universidade para outra.
- Perfil: `notaMedia`, `notaMaxima` e `notaMinima` (os três juntos; o servidor recusa média fora da escala).
- Interface: calculadora em **Meu perfil** e na ferramenta da Missão 2.3; linha "Sua média na escala espanhola" no painel de seleção do Radar; item "Nota média na escala espanhola" na elegibilidade (missão 1.4), só quando o baremo da ficha usa a nota, com o peso do critério; contexto do Mentor.
- O valor é uma estimativa do estudante: a nota oficial é calculada pela universidade.

### Regras de publicação

- **Extração incerta** (mês ausente, intervalo invertido, rótulo sem candidatura) ou **ano inconsistente** (documento do curso 2027/2028 citando "enero de 2026") → fila de revisão; nada é publicado.
- **Calendário novo** de um ano ainda inexistente, extraído sem incertezas → publicado como "Confirmada em fonte oficial" e dispara "Novas datas publicadas!".
- **Alteração de prazo de candidatura já publicado** → revisão obrigatória; o dado antigo continua no ar até a aprovação. Aprovada, gera histórico e o alerta "Datas oficiais alteradas".
- **Conflito** com dado de fonte de maior autoridade (ex.: registro manual do BOJA) → revisão indicando qual autoridade prevalece; o sistema não escolhe arbitrariamente.
- **Programa que some do catálogo** → nunca é apagado; vira revisão.
- **Fonte fora do ar** → o último dado verificado continua visível com "atualização pendente"; após 72 h sem verificação bem-sucedida, o estado passa a **Informação desatualizada**.

### Estados

`nao-anunciado`, `previsto`, `anunciadas`, `abertas` (exige janela vigente **e** canal de inscrição confirmado), `encerradas`, `em-avaliacao`, `adjudicacoes`, `resultas`, `suspenso`, `desatualizado`. Calculados em `status.js` a partir de datas, fuso de Madri e saúde da fonte. Quando uma fase está em pós-candidatura e a seguinte já tem datas futuras, o card mostra **Inscrições anunciadas** (a próxima ação possível); o estado de cada fase aparece no detalhe.

Vagas ofertadas nunca significam vagas disponíveis, e a mudança de estado da oportunidade nunca significa que o estudante se candidatou (isso é registrado na missão 3.6).

## Modelo de dados (data/radar.json ou estado Supabase)

| Entidade | Chave / conteúdo |
|---|---|
| `sources` (SourceRegistry) | url, instituição, tipo, prioridade, método, frequência, última consulta, última verificação ok, estado, falhas seguidas |
| `snapshots` (SourceSnapshot) | fonte, chave, versão, data da coleta, hash do conteúdo extraído, hash bruto, referência ao HTML salvo |
| `programs` | programa oficial + `ficha` conferida (UGR) + `duaCodigo` e `fichaDua` (critérios, requisitos, idioma, graduações) |
| `opportunities` (Opportunity) | `programId--AAAA-AAAA`, universidade, tipo, ano acadêmico, procedimento, URL oficial, suspensão |
| `windows` (AdmissionWindow) | `dua-masteres:2026/2027:F1`, abertura, encerramento, fuso, confirmação, texto original |
| `events` (AdmissionEvent) | adjudicação, reclamação, confirmação/matrícula/reserva, resultas, taxa de título |
| `availability` (ProgramAvailability) | vagas ofertadas/remanescentes **somente** com fonte oficial (vazio hoje: as fichas da UGR não publicam vagas) |
| `revisions` (OpportunityRevision) | campo, anterior, novo, evidência (fonte, snapshot, trecho), validação, autor |
| `reviews` | fila de revisão |
| `subscriptions` / `alerts` | acompanhamento e alertas (deduplicados por chave) |
| `agendaLinks` | atividade da Agenda ↔ data oficial que a originou |

As janelas pertencem ao **procedimento** (DUA) e ao ano: valem para todos os másteres andaluzes daquele ciclo.

## API

Pública (personaliza se houver sessão):
- `GET /api/radar/opportunities` — filtros: `q, ano, pais, cidade, universidade, area, modalidade, idioma, nivelIdioma, precoMax, situacao, bolsas=sim, compativel=sim, acompanhando=sim, limit, offset`. Retorna itens, facetas, indicadores e avisos de filtros sem dados na fonte.
- `GET /api/radar/opportunities/:id` — detalhe: calendário por fase, requisitos, documentos, missões, sugestões de Agenda, histórico, fontes.

Estudante (login):
- `PUT|DELETE /api/radar/opportunities/:id/subscription` — `{ eventos?: [calendario, abertura, encerramento, requisitos, resultados, confirmacao, bolsas] }`
- `GET /api/radar/me` — alertas, acompanhamentos e alterações oficiais que afetam a Agenda
- `POST /api/radar/alerts/read`
- `POST /api/radar/opportunities/:id/agenda` — `{ itens: [{ id, data?, inicio?, fim? }] }` (prazo oficial mantém a data)
- `POST /api/radar/agenda-changes/:linkId` — `{ aceitar }`

Admin (`role: admin` ou `role: radar`, concedido pelo administrador em `#/admin/aluno/:id`; `RADAR_ADMIN_EMAILS` só vale fora de produção): `GET /api/radar/admin`, `POST /import` (páginas coletadas fora da Vercel, ver `npm run radar:import`), `POST /sources`, `POST /sources/:id/run`, `PUT /sources/:id/availability`, `POST /reviews/:id`, `POST /calendars`, `GET|POST|DELETE /corrections`, `GET /history`, `GET /revisions/suspeitas`, `POST /revisions/:id/invalidate`, `GET /snapshots/:id/evidencia`, `POST /republish` e `POST /community/import`. (A antiga rota de simulação `/dev/simulate` foi removida.)

## Integrações (contratos em `server/radar/service.js`)

| Função | Uso |
|---|---|
| `programForJourney(id)` | Programa do Radar no formato de `catalog.programById` para criar jornadas |
| `officialDeadlines(user)` | Prazos oficiais confirmados das jornadas ligadas ao Radar (Agenda AI e missões 3.2/3.6/3.9/3.10) |
| `radarContext(question, { user })` | Fatos verificados para o assistente; diz explicitamente quando **não** há calendário |
| `findOfficialMatch({ link, universidadeId, titulo })` | Duplicata contra o Radar oficial (Comunidade) |
| `forgetUser(id)` / `exportUser(id)` | Exclusão e exportação de dados do estudante |

Ligados (verificados ponta a ponta em 24/10/2026):
- `POST /api/journeys` aceita ids do Radar; o motor usa o objeto de `programForJourney`.
- Missões 3.2, 3.6, 3.9 e 3.10 recebem o prazo oficial (origem `oficial`, com `fonteUrl`), que substitui o declarado; aparecem também em `j.prazos` e na Agenda como `prazo-oficial`.
- O assistente injeta `radarContext(...).texto` no prompt da IA; no modo offline deve usar `.resposta` (texto pronto para o estudante).
- `DELETE /me` chama `forgetUser`; `/me/export` inclui `exportUser`.
- Atividades criadas pelo Radar na Agenda têm `origem: 'radar'`, `oportunidadeId` e `oportunidadeTipo: 'radar'` (preservados nas edições e não removidos pelo replanejamento da Agenda AI).

## Desenvolvimento

- `RADAR_SCHEDULER=off` desliga o atualizador (os testes fazem isso).
- `RADAR_ADMIN_EMAILS=email1,email2` libera o painel em `#/radar/admin` **apenas em desenvolvimento/testes**. Em produção o cadastro não verifica e-mail, então o papel é concedido no painel admin (Papel → Equipe do Radar).
- `RADAR_DATA_FILE` muda o arquivo da base (padrão: `data/radar.json`).
- **Simulação**: no painel (somente fora de produção), "Simular publicação" cria um calendário marcado como **DADO DEMONSTRATIVO** em toda a interface para testar alertas e Agenda; nunca sobrescreve calendário oficial e pode ser removido por completo.

## Limitações conhecidas

- Idioma **de ensino**, preço e vagas não constam das fichas (UGR nem DUA): os filtros correspondentes avisam isso em vez de inventar. O nível **exigido** vem da ficha DUA.
- 27 másteres UGR sem vínculo único com o DUA ficam sem ficha de critérios (revisão `vinculo-dua`).
- O BOJA não tem coleta automática (buscador bloqueado por robots.txt); entra por revisão manual.
- Notificações apenas na plataforma (sem e-mail).
- Bolsas: o indicador lê `server/content/scholarships.js`; hoje nenhuma tem edital aberto confirmado, então o número é 0.

## Proteção de dados do Radar (hardening, 13/11/2026)

### Correções manuais protegidas (`server/radar/overrides.js`)
- Corrigíveis pelo painel (com motivo e URL de evidência): **Programa** `nome`, `webPropria`, `duaCodigo`, `codigo`, `modalidade`; **Oportunidade** `suspensao`; **Janela** `abertura`, `encerramento`, `confirmacao`; **Evento** `inicio`, `fim`, `rotulo`.
- Cada campo corrigido guarda em `overrides[campo]`: valor do admin, **último valor da fonte**, quem, quando, motivo e evidência. O campo da entidade é sempre o valor efetivo.
- As coletas passam por `applyCollectedField`/`mergeCollected`/`collectFields` (pipeline): num campo corrigido, só atualizam o valor da fonte e registram a revisão `fonte-divergente`; nunca sobrescrevem o valor do admin. Janelas e eventos corrigidos não são removidos se a fonte deixar de listá-los (ficam `ausenteNaFonte`). No calendário, a detecção de "alteração crítica" compara com o valor da **fonte**, não com o corrigido.
- Suspensão de oportunidade é uma correção como as outras: nenhuma coleta a remove; reativar só com "Remover correção".
- Painel (`#/radar/admin`): seção "Correções manuais" (valor da fonte × valor do admin, quem/quando/motivo, histórico, remover), "Histórico de um registro" e invalidação de revisões.
- API: `POST /api/radar/admin/corrections`, `DELETE /api/radar/admin/corrections`, `GET /api/radar/admin/corrections`, `GET /api/radar/admin/history?entidade=&id=`.

### Persistência confirmada
- `save()` (`server/radar/db.js`) **rejeita** quando a gravação falha (antes, engolia o erro e a rota respondia 200). A falha vai para o log com o código do erro.
- Toda execução (`runSource`) grava primeiro as evidências (Storage) e depois o banco; só então `persistido: true`. Em qualquer falha: a memória é **recarregada do banco** (`reloadRadarStore`), a execução é registrada com `resultado: 'erro'`, `persistido: false`, e a rota responde **503**. Ações do painel usam o mesmo princípio (`commit()` em `server/radar/admin.js`).
- `POST /api/radar/admin/import` responde `persistido: true` só com o banco confirmado. O importador (`npm run radar:import`) exige essa confirmação, repete 5xx/rede com espera (5 s, 20 s) e termina com código de erro se um lote não for gravado.
- Repetir é seguro: snapshots são deduplicados pelo hash do conteúdo, revisões só registram mudança real (antes ≠ depois, sem depender da ordem das chaves), alertas têm chave de deduplicação e a fila de revisão também.
- Execuções: uma por vez por instância (fila única em `runSource`). Entre instâncias, a versão por linha do banco recusa gravação sobre dados velhos (conflito → recarga → repetir). Cada execução tem `id`, `inicio`, `fim`, `duracaoMs`, `alvos`, `itens`, `mudancas`, `evidencias`, `resultado`, `erro` e `persistido`.

### Reconciliação de identificadores
- Os identificadores vêm da fonte (UGR: slug da página; DUA: código). Antes de criar um programa "novo", o catálogo procura o mesmo mestrado entre os da mesma universidade e do mesmo catálogo que **sumiram**: mesmo site oficial, mesmo código da universidade (não vale no DUA, onde o código é o próprio identificador) ou mesmo nome normalizado.
- Evidência forte e única → é o mesmo: mantém o identificador antigo, o novo vira apelido (`aliases`), revisão `reconciliada`. Oportunidades, inscrições, jornadas e opções continuam no identificador antigo.
- Só nome parecido, ou mais de um candidato → cria o novo e abre a revisão `possivel-renomeacao`. Aprovar (escolhendo o antigo) une: o novo ganha `aliasDe` e some das listas; quem guardou o id novo recebe o programa original (`programForJourney` resolve o apelido na leitura). Rejeitar não volta a sugerir o par.
- Nenhuma reconciliação grava em contas de estudantes.

### Evidências duráveis
- HTML original e conteúdo extraído de cada snapshot vão para o Storage (`putEvidence` em `server/storage.js`): bucket privado `estuvia-meta` (já existente), prefixo `radar-evidencias/`, gzip, nome = hash SHA-256 do conteúdo (gravar de novo é idempotente). Sem Supabase, em `RADAR_EVIDENCE_DIR` (padrão: `data/radar-evidencias`).
- O snapshot no banco guarda `evidencia: { html, conteudo }` (as chaves) e fica leve. `GET /api/radar/admin/snapshots/:id/evidencia[?tipo=conteudo]` devolve a página original como texto puro (nunca renderizada).
- Snapshots anteriores a esta mudança têm `referencia` para um arquivo da instância que já não existe e `conteudo` no próprio banco; a página original deles não é recuperável.

### Retenção (nada é apagado em silêncio: cada poda vai para o log)
- **Revisões:** nunca apagadas. Revisões registradas por engano são **invalidadas** (`validacao: 'invalidada'`, com quem/quando/motivo) e continuam no histórico. `GET /api/radar/admin/revisions/suspeitas` lista as de antes = depois; `scripts/radar-invalidar-revisoes.mjs` as mostra e só invalida com `--aplicar`.
- **Snapshots:** as 10 versões mais recentes de cada página, mais qualquer versão citada por uma revisão ou por um item aberto da fila (sem o antigo teto global de 600). Evidências no Storage não são apagadas.
- **Alertas:** não lidos nunca são apagados. Lidos: ficam ao menos 365 dias e, além disso, até 500 por estudante (sem teto global).
- **Execuções:** as 5.000 mais recentes.
