## Correções de conteúdo antes do piloto com amigos (check de 15/12/2026)

Branch `content-fixes-2026-12-15`, a partir da main `2ecf93b` (já com o PR #12). **Não fundir sem revisão. Sem deploy.**

### Correções obrigatórias

**1. Recolha do visto: 1 mês, não 2.** RD 1155/2024, art. 28.4: *"deberá recogerlo en el plazo máximo de un mes desde la notificación"*. Se não for recolhido, há renúncia e arquivo. Fonte nova **O43** (BOE-A-2024-24099, texto consolidado, conferido em 15/12/2026).
- O prazo da 5.9 passou a ser notificação + 1 mês. Mudou também o texto da 5.9, o resumo da rota (5.10), o Mentor guiado, o glossário, a FAQ e o motor (`VISTO_PRAZOS_TEXTO`, um texto único reutilizado).
- Pedir o visto pelo menos 2 meses antes das aulas continua igual (5.7).
- ⚠️ **Contradição entre fontes oficiais:** a página informativa do Ministerio de Inclusión (O6, atualizada em novembro de 2025) ainda diz *"deberá ser recogido en el plazo de dos meses"*. O regulamento em vigor diz 1 mês. A plataforma segue o BOE, que é mais restritivo e cumpre as duas fontes. A 5.9 avisa que há páginas que ainda falam em 2 meses. A divergência ficou registada no comentário da O6.

**2. Seguro de saúde: a regra geral completa vale para todos os consulados.** Fonte nova **O44**, os critérios interpretativos do Ministerio de Inclusión (PDF, atualização de 07/08/2025, conferido em 15/12/2026). Exige seguradora inscrita na DGSFP, seguro *"de tipo completo"* semelhante ao SNS, *"exento de copagos, reembolsos y periodos de carencia"* e mínimo de 30.000 € se houver limite.
- Corrigido em: missão 5.5 (novo bloco "O que vale para todos os consulados"), carteira (`document-catalog.js`, `documents.js`), FAQ, glossário e uma nova intenção do Mentor guiado, `seguro-saude`. O detalhe extra de São Paulo (sem limite de cobertura) continua.

**3. Prazo de decisão em duas fases.** RD 1155/2024, art. 36.3: a autorização é resolvida em até 7 dias desde a comunicação do consulado, e o silêncio conta como desfavorável. Art. 36.4: se a autorização for favorável, o consulado emite o visto em até 1 mês.
- A 5.8 passou a mostrar uma **data de referência** (pedido + 7 dias + 1 mês), já não um "prazo de 1 mês com silêncio negativo".
- Aviso para não comprar passagem não reembolsável contando com 1 mês: na 5.8, no texto do motor, na FAQ da passagem e no Mentor.
- O motor passou a aceitar `meses` + `dias` no mesmo prazo relativo.
- A página do Consulado em São Paulo diz o mesmo (*"si la resolución sobre la autorización de estancia es favorable, la Oficina Consular resolverá el visado... en el plazo máximo de un mes"*).

### Correções menores
- **Links consulares:** com `scd=250`, todos os domínios mostravam o texto genérico/de Salvador. Abri cada página em 15/12/2026 e fiquei com: Porto Alegre `scd=227` (anexos "PORTO ALEGRE (C)"), Rio `246` (anexos "RÍO DE JANEIRO (C)"), Salvador `250`, São Paulo `263` (entrega na Rua Canadá 424). Todas respondem 200 e mostram o visto de estudos. Cada consulado tem agora `vistoEstudosVerificadoEm`. O39 e O41 foram atualizadas.
  - ⚠️ **Brasília:** não encontrei página própria do visto de estudos entre os scd 200 e 300. O link vai para a lista de vistos da própria Embaixada, que abre (200). **Por verificar.**
- **Carta de admissão (4.9), São Paulo:** importe, calendário, horários, 20 horas presenciais por semana, título apostilado e seguro do voo de ida ao regresso. ⚠️ Estes detalhes **não aparecem** na página em espanhol do consulado (scd=263). Ficam atribuídos à conferência do João de 09/12/2026, com "confirme com o consulado".
- **Pedido já na Espanha:** o pedido prorroga a situação legal até à resolução (art. 54.3), na 5.10, no motor e no Mentor.
  - ⚠️ Nota: o art. 54.3 conta os 2 meses de antecedência **a partir do fim da situação legal**. O art. 54.1 (casos do 52.1.a) fala em 2 meses antes do início dos estudos. O texto atual do risco da rota Espanha usa a segunda leitura. Não mexi; vale uma revisão jurídica.
- **Tempo completo:** matrícula em pelo menos 90% dos créditos (art. 52.2), na 4.9 e no modelo de carta.
- **Brasília, demarcação:** ⚠️ **ficou "por confirmar"**. A página `Consulados.aspx` da Embaixada diz *"Cada consulado es competente en el área descrita en el mapa"* e não tem lista em texto. `Demarcacion.aspx` responde 404. Não há fonte oficial em texto para tirar o aviso.
- **Ressalva do DUA:** 400 €, até 6 opções e documentos aparecem como "acordo de 2026/27, referência até sair o de 2027/28" nas missões 3.4, 3.5, 4.2 e 4.4 e no aviso de ciclo do processo de candidatura. O aviso também cita o calendário oficial da Fase 1 de 2027/28 (13 a 29/01/2027; listas em 19/02, 12/03 e 06/04/2027; O40).
- **Fase 1 sem mestrado escolhido:** `journeyOfficialDeadlines` usa o calendário oficial (O40) quando a jornada não tem programa. Assim a janela aparece no painel (`proximoPrazo`), na Agenda (`/planner`) e na prévia da 3.2. Sem ano na jornada, usa o curso publicado cuja Fase 1 ainda não fechou. As Fases 2 e 3 não aparecem.
- **Landing:** pílula "Piloto fechado, só por convite" e aviso visível de piloto em desenvolvimento. "Cerca de 20 perguntas curtas" em vez de 5. Radar e Comunidade saíram da lista de recursos. Saiu também a chave i18n órfã dos "2 minutos".
- **Textos legais:** tirado o travessão longo da linha do encarregado de dados. Os `[PREENCHER]` ficam. Também troquei o "—" da tabela de comparação por "-".
- **Catálogo:** o número aparece com a origem: "N do catálogo do DUA e M só do catálogo próprio da UGR".
  - ⚠️ Na base local de dev dá 921 + 20 = 941. O LANCAMENTO.md (importação de 30/11) diz 923 + 18. A tela usa a contagem real; **confirmar em produção com `radar:verify`**.

### Testes
- Novo `tests/conteudo-piloto-2026-12-15.test.js` com 15 testes: recolha a 1 mês (incluindo o caso de fim de mês e a varredura de textos), seguro sem reembolso na regra geral, decisão em duas fases, Fase 1 visível sem programa (motor e API `/planner`), links consulares, ressalva do DUA, landing, travessões, catálogo e intenção `seguro-saude` do Mentor.
- `tests/jornada-piloto-2026-12-15.test.js` atualizado (5.8 = +7 dias +1 mês; 5.9 = +1 mês).
- `npm test`: **626/626**. `npm run typecheck`: **0 erros**. `npm run check`: **303/303**. `npm run test:e2e`: **74/74**.

### Fica por verificar
1. Divergência O6 × BOE sobre a recolha: avisar o Ministério ou só monitorizar.
2. Página do visto de estudos e demarcação de Brasília: confirmar por e-mail com a seção consular.
3. Detalhes extras de São Paulo na carta (20 h, importe, seguro desde o voo): fonte escrita.
4. Leitura do prazo de 2 meses no pedido feito na Espanha (art. 54.1 × 54.3).
5. Contagem do catálogo em produção.

### Continua a depender do João na Vercel
- `INVITE_CODES` definida (registo só por convite).
- Nenhuma chave de IA ativa (Mentor em modo guiado).
- Recuperação de senha testada de ponta a ponta.
- Confirmar o deploy e o catálogo em produção com `npm run radar:verify`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
