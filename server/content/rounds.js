// Definições reutilizáveis da jornada Brasil → Mestrado oficial na Andaluzia (base: manual UGR [M]).
// Conteúdo puro: regras de status/desbloqueio vivem em server/journey-engine.js.
//
// Campos de uma missão (todos opcionais exceto id/titulo/objetivos):
//   resumo, objetivo, porque, comoExecutar[{titulo,texto}], dicas[]
//   objetivos[{id, texto, tipo?: check|auto|data|texto|situacao, regra?, campo?}]
//   dependencias[missionId]        — missões que precisam estar concluídas (ou não aplicáveis)
//   requer {campo, valores, rotulo} — decisão EXTERNA (ex.: admissão) registrada na situação da jornada
//   aguardandoSe {campo, valores}  — fica "aguardando terceiros" automaticamente nessa situação
//   atencaoSe {campo, valores, texto}
//   urgenteSe {campo, valores}     — vira prioridade crítica nessa situação
//   regra                          — aplicabilidade (requisito do programa, perfil ou situação)
//   condicional / condicaoTexto    — o estudante pode marcar "não se aplica" após conferir
//   opcional                       — recomendação: não conta como pendência se não for iniciada
//   prioridade: alta|media|baixa, tempoEstimado, duracaoMin (Agenda), documentos[], fontes[]
//   tag, criterio, prazo, marco, acoes[], ferramenta
//   processo: true                  — a tela da missão mostra o processo oficial DESTE mestrado (server/application-process.js)
//   alertasProcesso[chave]          — alertas do processo do mestrado que deixam a missão em "atenção" (canal, fase, ficha)
//   objetivo tipo 'escolha'         — valor escolhido entre opcoes (validado no servidor), gravado em dados[campo]
//   soDua: true                     — passo do Distrito Único Andaluz: "não aplicável" para mestrado com procedimento próprio
//   concluiSozinhaSe: regraAuto     — conclui sozinha quando a regra já vale (ex.: 1.2 com mestrado já escolhido)
//   objetivo.gate: admissao|visto    : passo de compromisso (contratar, emitir, comprar, pagar): só abre depois da condição
//   riscoAntecipar                   : texto do risco que o estudante confirma para adiantar um passo com gate
//   objetivo.opcional                : aparece, mas não conta para concluir · objetivo.espelho {missao, objetivo}: mesmo fato
//   prazo: [..] | {tipo:'relativo', base:'inicioAulas'|campo, meses (pode ser negativo)} | {tipo:'campo', campo, se}
//   alertaVisto / alertaIdioma / alertaFinanceiro: alertas fortes (risco), não dependências · validadeDocs[]: documentos perecíveis
//   Textos com {deProvincia} viram "de Granada", "de Sevilla"... pela universidade da jornada

// Guia curto de apostila e tradução (Missões 2.2 e 5.6; a Carteira usa o mesmo texto em document-catalog.js).
// Conferido em 15/12/2026: O24 (MAEC: tradução de tradutor jurado nomeado pelo Ministério tem caráter oficial perante
// órgãos espanhóis), O18 (CNJ: apostila em cartório no Brasil), O41 (consulados: documentos estrangeiros apostilados e traduzidos).
export const GUIA_TRADUCAO = 'Tradutor juramentado brasileiro (da Junta Comercial) NÃO é o mesmo que tradutor-intérprete jurado nomeado pelo Ministério de Asuntos Exteriores da Espanha (MAEC). A tradução do tradutor jurado do MAEC tem caráter oficial perante os órgãos espanhóis (O24); a de um tradutor juramentado brasileiro é um documento brasileiro, e a aceitação depende do órgão que vai recebê-la. A ordem certa: 1) apostile o ORIGINAL no cartório (O18); 2) depois traduza o documento já apostilado. Antes de pagar, pergunte ao seu consulado: "a apostila também precisa ser traduzida?" e "aceitam tradução de tradutor juramentado brasileiro ou só de tradutor jurado nomeado pelo MAEC?". Registre a resposta na Missão 5.2.';

const SITUACAO = {
  adjudicacao: [['nao-enviada', 'Candidatura não enviada'], ['aguardando', 'Aguardando resultado'], ['admitido', 'Admitido(a) na 1ª preferência'], ['admitido-outra-opcao', 'Admitido(a) em outra opção, em lista de espera nas preferidas'], ['lista-espera', 'Só em lista de espera'], ['nao-admitido', 'Não admitido(a)'], ['exige-acao', 'Exige ação ou revisão (ex.: documentação pendente)'], ['excluido', 'Excluído(a) / perdi o direito no processo']],
  // "vaga-confirmada" (valor antigo) = matrícula da Fase 1 com o pagamento a cuenta de 400 € (O1 art. 6).
  matricula: [['nao-iniciada', 'Não iniciada'], ['vaga-confirmada', 'Pagamento a cuenta feito (Fase 1)'], ['reservada', 'Vaga reservada (em lista nas preferidas)'], ['matriculado', 'Matriculado(a) (provisória até a conferência dos documentos)']],
  visto: [['preparacao', 'Preparação'], ['apresentada', 'Solicitação apresentada'], ['em-analise', 'Em análise'], ['doc-adicional', 'Exige documentação adicional'], ['aprovado', 'Aprovado'], ['indeferido', 'Indeferido']],
};
// Resultados com vaga atribuída: abrem a Rodada 4 (matrícula) e o pedido de visto.
const ADMITIDO = ['admitido', 'admitido-outra-opcao'];
export { SITUACAO, ADMITIDO };

export const JOURNEY_TEMPLATE = {
  id: 'br-andaluzia-master',
  titulo: 'Brasil → Mestrado oficial na Andaluzia',
  versao: '2026-10-24',
  base: 'Manual Brasil → Universidad de Granada [M] + fontes oficiais',
};

/**
 * Campos descritos no cabeçalho deste arquivo; todos opcionais exceto id, titulo e objetivos.
 * @typedef {{ id: string, titulo: string, objetivos: any[], rodada?: number, label?: string, rota?: string, resumo?: string, objetivo?: string,
 *   porque?: string, comoExecutar?: any[], dicas?: string[], errosComuns?: string[], resultado?: string, criterio?: string,
 *   dificuldade?: string, tutorial?: any, acoes?: any[], dependencias?: string[], requer?: any, aguardandoSe?: any, atencaoSe?: any,
 *   urgenteSe?: any, regra?: any, condicional?: boolean, condicaoTexto?: string, opcional?: boolean, aguardavel?: boolean,
 *   prioridade?: string, tempoEstimado?: string, duracaoMin?: number, documentos?: string[], fontes?: string[], tag?: string,
 *   prazo?: any, marco?: string, ferramenta?: string, processo?: boolean, alertasProcesso?: string[], soDua?: boolean, concluiSozinhaSe?: string,
 *   riscoAntecipar?: string, alertaVisto?: boolean, alertaIdioma?: boolean, alertaFinanceiro?: string, validadeDocs?: string[] }} Mission
 * @typedef {{ numero: number, titulo: string, missoes: Mission[], [campo: string]: any }} Round
 */

/** @type {Round[]} */
export const ROUNDS = [
  {
    numero: 1,
    titulo: 'Encontrando meu mestrado',
    etapa: 'Planejamento acadêmico e escolha do mestrado',
    banner: '/img/rounds/academico.svg',
    icone: 'compass',
    resumo: 'Programas compatíveis com sua formação, idioma, objetivos e capacidade financeira.',
    conclusao: 'Programas selecionados, requisitos e custos iniciais compreendidos.',
    missoes: [
      {
        id: '1.1', titulo: 'Criar meu perfil acadêmico',
        resumo: 'Nacionalidade, residência, graduação, idiomas, orçamento e ano de ingresso.',
        objetivo: 'Ter um perfil completo que personalize toda a jornada.',
        porque: 'Requisitos, consulado, missões condicionais e orçamento dependem do seu perfil.',
        comoExecutar: [{ titulo: 'Onde preencher', texto: 'Em "Meu perfil" ou no onboarding. Tudo pode ser editado depois.' }],
        objetivos: [
          { id: 'origem', texto: 'Nacionalidade e país de residência informados', tipo: 'auto', regra: 'perfilOrigem' },
          { id: 'formacao', texto: 'Graduação e instituição de origem informadas', tipo: 'auto', regra: 'perfilFormacao' },
          { id: 'idioma', texto: 'Nível de espanhol (e certificado, se houver) informado', tipo: 'auto', regra: 'perfilIdioma' },
          { id: 'ano', texto: 'Ano acadêmico de ingresso definido nesta jornada', tipo: 'auto', regra: 'temAnoAcademico' },
        ],
        prioridade: 'alta', tempoEstimado: '10 min', duracaoMin: 15, fontes: ['M'], tag: 'pratica',
        criterio: 'Perfil acadêmico completo.', acoes: [{ tipo: 'interna', rota: '/perfil', rotulo: 'Abrir meu perfil' }],
      },
      {
        id: '1.2', titulo: 'Explorar universidades',
        resumo: 'Universidades públicas andaluzas, com filtros por cidade, área, modalidade e duração.',
        objetivo: 'Conhecer as opções antes de escolher.',
        porque: 'A candidatura pelo DUA permite combinar programas de diferentes universidades públicas andaluzas.',
        comoExecutar: [{ titulo: 'Catálogo', texto: 'Use o catálogo da plataforma, montado a partir das fichas oficiais do DUA, e confira cada máster no portal de másteres do DUA.' }],
        objetivos: [
          { id: 'catalogo', texto: 'Explorar o catálogo com filtros' },
          { id: 'portal', texto: 'Consultar o portal oficial de másteres' },
        ],
        prioridade: 'media', tempoEstimado: '1 h', duracaoMin: 60, fontes: ['O5', 'O4'], tag: 'verificado',
        criterio: 'Universidades e programas explorados.', ferramenta: 'catalogo', concluiSozinhaSe: 'temProgramaPrincipal',
        acoes: [{ tipo: 'interna', rota: '/mestrados', rotulo: 'Abrir catálogo' }, { tipo: 'oficial', fonte: 'O5', rotulo: 'Portal de másteres do DUA' }],
      },
      {
        id: '1.3', titulo: 'Encontrar meu mestrado',
        resumo: 'Selecione um ou mais programas e leia a ficha oficial.',
        objetivo: 'Ter o mestrado desta jornada definido e sua ficha oficial lida.',
        porque: 'Cada programa define requisitos de acesso, idioma, critérios de seleção e documentos próprios.',
        comoExecutar: [
          { titulo: 'O que olhar na ficha', texto: 'Nome oficial, duração, vagas (quando informadas), requisitos acadêmicos e de idioma, critérios de seleção, custos e página oficial.' },
          { titulo: 'Dúvidas', texto: 'Não presuma pela regra de outro curso. Anote as dúvidas para a Missão 3.8 (contato com a universidade).' },
        ],
        objetivos: [
          { id: 'programa', texto: 'Mestrado desta jornada definido', tipo: 'auto', regra: 'temProgramaPrincipal' },
          { id: 'ficha', texto: 'Ler a ficha oficial (requisitos, critérios, custos)' },
          { id: 'opcoes', texto: 'Adicionar meus programas de interesse em "Minhas opções"', tipo: 'auto', regra: 'temOpcoes' },
        ],
        dependencias: ['1.2'], prioridade: 'alta', tempoEstimado: '1–2 h', duracaoMin: 90, fontes: ['O3', 'O4'], tag: 'verificado',
        criterio: 'Programa definido e ficha oficial lida.', acoes: [{ tipo: 'programa', rotulo: 'Abrir ficha oficial do meu mestrado' }], processo: true, alertasProcesso: ['canal', 'homologacao'],
      },
      {
        id: '1.4', titulo: 'Verificar minha elegibilidade',
        resumo: 'Compare os requisitos do mestrado com o seu perfil, sem presumir.',
        objetivo: 'Saber o que você já atende, o que falta e o que precisa de confirmação.',
        porque: 'A plataforma não marca ninguém como elegível sem evidência suficiente. A decisão é da universidade.',
        comoExecutar: [
          { titulo: 'Leitura do resultado', texto: '"Atende (declarado)", "falta comprovar" ou "não confirmado". Nenhum desses estados garante admissão.' },
          { titulo: 'Graduação aceita', texto: 'Informe o curso da sua graduação no perfil: comparamos com as graduações que a ficha do DUA aceita (preferência alta, média ou baixa). A comissão do máster é quem confere a equivalência do seu diploma.' },
          { titulo: 'Mestrados que habilitam para uma profissão', texto: 'Para mestrado que NÃO habilita para profissão regulada, não é preciso homologar o diploma antes (O1 art. 4). Os mestrados habilitantes (por exemplo Psicología General Sanitaria, Profesorado, Abogacía, engenharias e arquitetura habilitantes) seguem regras próprias e algumas universidades podem pedir o título homologado ou uma certificação específica. Se o seu mestrado for habilitante, confirme na ficha do DUA e com a coordenação antes de se candidatar (Missões 2.8 e 3.8).' },
        ],
        objetivos: [
          { id: 'acesso', texto: 'Conferir o requisito de titulação de acesso' },
          { id: 'idioma', texto: 'Conferir o requisito de idioma do programa' },
          { id: 'criterios', texto: 'Conferir critérios de seleção e documentos específicos' },
        ],
        dependencias: ['1.3'], prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O1', 'O3', 'O30'], tag: 'verificado',
        criterio: 'Elegibilidade preliminar conferida com base em evidências.', ferramenta: 'elegibilidade', processo: true, alertasProcesso: ['ficha', 'homologacao', 'etapa'],
      },
      {
        id: '1.5', titulo: 'Criar meu planejamento financeiro inicial',
        resumo: 'Quanto o projeto custa e quanto você já tem, antes da candidatura.',
        objetivo: 'Ter uma estimativa inicial do custo total e dos recursos disponíveis.',
        porque: 'O dinheiro define destino, data de mudança e a comprovação do visto. Planejar cedo dá tempo de buscar bolsas e apoio.',
        comoExecutar: [{ titulo: 'Simulador', texto: 'Preencha custos e recursos no módulo "Como vou financiar meus estudos?". Valores são estimativas suas.' }],
        objetivos: [
          { id: 'custos', texto: 'Calcular meus custos no planejamento financeiro', tipo: 'auto', regra: 'temCustos' },
          { id: 'recursos', texto: 'Registrar os recursos que já tenho (mesmo que seja zero)', tipo: 'auto', regra: 'temRecursosInformados' },
        ],
        // Última da rodada: com o mestrado escolhido (1.3) e conferido (1.4), o custo já inclui a matrícula real.
        // Rodada 1 é uma sequência única (1.1 → 1.5): duas missões abertas ao mesmo tempo confundiam.
        dependencias: ['1.4'],
        prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 45, fontes: ['O6'], tag: 'estimativa',
        criterio: 'Custos e recursos iniciais registrados.', ferramenta: 'financeiro',
        acoes: [{ tipo: 'interna', rota: '/financiamento', rotulo: 'Abrir planejamento financeiro' }],
      },
    ],
  },
  {
    numero: 2,
    titulo: 'Preparando minha candidatura',
    etapa: 'Preparação documental e requisitos',
    banner: '/img/rounds/documentos.svg',
    icone: 'folder',
    resumo: 'Documentação acadêmica para a pré-inscrição universitária.',
    conclusao: 'Documentação preparada para a pré-inscrição.',
    missoes: [
      {
        id: '2.1', titulo: 'Preparar meu passaporte',
        resumo: 'Validade e apresentação do documento.', objetivo: 'Passaporte válido para toda a estadia, digitalizado.',
        porque: 'Ele será usado na candidatura, no visto e na viagem; renovar leva tempo. Para o visto de estudos, a regra oficial pede passaporte em vigor com vigência mínima de um ano (Ministerio de Inclusión).',
        comoExecutar: [{ titulo: 'Validade', texto: 'A validade deve cobrir o período da estadia autorizado. Se não cobrir, agende a renovação com antecedência.' }, { titulo: 'Pedido de visto', texto: 'A lista dos consulados da Espanha no Brasil pede passaporte com validade mínima de 1 ano, pelo menos 2 páginas em branco e emitido há no máximo 10 anos (O41, conferido em 15/12/2026 nas páginas dos 5 consulados).' }, { titulo: 'O arquivo fica com você', texto: 'Na fase piloto a Estuvia não guarda arquivos: digitalize e guarde o PDF no seu computador ou na sua nuvem. Aqui você só marca o que já fez.' }, { titulo: 'Consulado em São Paulo (SP, PR, MS)', texto: 'Passaporte com pelo menos 2 páginas em branco, e RG (ou RNE) válido por pelo menos 180 dias depois do fim do visto (O39, conferido em 09/12/2026). Outro consulado pode ter regra diferente: confira a página dele.' }],
        objetivos: [
          { id: 'validade', texto: 'Verificar a validade' },
          { id: 'renovar', texto: 'Renovar, se necessário (ou confirmar que não é necessário)' },
          { id: 'digital', texto: 'Digitalizar a página de dados e guardar o arquivo com você' },
        ],
        prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 30, documentos: ['passaporte'], fontes: ['O23', 'O6', 'O41', 'O39', 'M'], tag: 'verificado', aguardavel: true,
        criterio: 'Passaporte válido e digitalizado.',
      },
      {
        id: '2.2', titulo: 'Preparar meu diploma',
        resumo: 'Requisitos acadêmicos para diplomas estrangeiros.', objetivo: 'Diploma (ou documento aceito) em mãos e digitalizado.',
        porque: 'É a base do acesso. Para pedir acesso a mestrado oficial, não é necessária homologação prévia: a universidade verifica a equivalência de nível.',
        comoExecutar: [
          { titulo: 'Solicite à universidade', texto: 'Peça o diploma ou verifique na convocatória qual documento substitutivo é aceito se ainda não o tiver.' },
          { titulo: 'Data-limite do título', texto: 'O título precisa estar concluído e os direitos de expedição pagos até a data-limite da sua fase. Curso 2027/28, calendário oficial publicado (O40, conferido em 15/12/2026): Fase 1, 29 de janeiro de 2027. Fases 2 e 3 de 2027/28: ainda não publicadas, por confirmar (no ciclo 2026/27 foram 4 de setembro e 5 de outubro, só como referência). O Radar avisa quando saírem. Sem o diploma, vale a certificação supletória que mostre a data desse pagamento ou, na Fase 1, que você cumpre todos os requisitos para obter o título. Com título estrangeiro isso vale em TODAS as fases: a exceção para quem ainda cursa a graduação (requisitos 4 e 5) é só para universidade espanhola ou PARS andaluz, na Fase 3 (O1 art. 4; O2 arts. 2 e 3, Anexo I).' },
          { titulo: 'Homologação', texto: 'A verificação de equivalência para acesso ao mestrado não reconhece o diploma para outras finalidades (ex.: exercício profissional). Alguns mestrados exigem o título homologado: veja a Missão 2.8.' },
          { titulo: 'Apostila e tradução: a diferença que mais gera recusa', texto: GUIA_TRADUCAO },
          { titulo: 'Apostila: providencie antes de viajar', texto: 'Na candidatura a apostila não é exigida (O1 art. 4). Na matrícula, a UGR exige de quem tem título de fora da União Europeia o diploma ORIGINAL com a Apostila da Haia, mais uma cópia (O37). A apostila é feita no Brasil, em cartório (O18): faça antes de viajar, para não depender de alguém no Brasil depois. Em outra universidade, confira a página de matrícula dela.' },
        ],
        objetivos: [
          { id: 'obter', texto: 'Ter o diploma ou a certificação supletória com a data de pagamento da expedição' },
          { id: 'prazo-titulo', texto: 'Confirmar que o título estará concluído e a expedição paga até a data-limite da minha fase' },
          { id: 'conferir', texto: 'Conferir nome, curso e data' },
          { id: 'digital', texto: 'Digitalizar em PDF legível e guardar o arquivo com você' },
        ],
        prioridade: 'alta', tempoEstimado: '1–3 semanas (emissão)', duracaoMin: 45, documentos: ['diploma'], fontes: ['O1', 'O2', 'O40', 'O18', 'O24'], tag: 'verificado', aguardavel: true,
        prazo: { tipo: 'usuario', rotulo: 'Data-limite do título (expedição paga)' }, processo: true,
        criterio: 'Diploma digitalizado, conferido e dentro da data-limite da fase.',
      },
      {
        id: '2.3', titulo: 'Preparar meu histórico acadêmico',
        resumo: 'Histórico universitário, notas e informações solicitadas.', objetivo: 'Preparar o histórico acadêmico da graduação para a candidatura ao mestrado.',
        porque: 'O histórico é usado para avaliar seu perfil e, muitas vezes, pontua na seleção.',
        comoExecutar: [
          { titulo: 'Versão oficial', texto: 'Peça o histórico oficial (com assinatura ou validação digital) à secretaria da sua universidade.' },
          { titulo: 'Completo', texto: 'Disciplinas, notas, carga horária e data de conclusão devem estar presentes.' },
        ],
        objetivos: [
          { id: 'obter', texto: 'Obter o histórico acadêmico' },
          { id: 'completo', texto: 'Conferir se o documento está completo' },
          { id: 'requisitos', texto: 'Verificar os requisitos da universidade' },
          { id: 'digital', texto: 'Preparar o arquivo digital' },
          { id: 'pronto', texto: 'Registrar que a documentação está pronta' },
        ],
        prioridade: 'alta', tempoEstimado: '1–2 semanas (emissão)', duracaoMin: 45, documentos: ['historico'], fontes: ['O1'], tag: 'verificado', aguardavel: true,
        criterio: 'Histórico oficial digitalizado e conferido.', ferramenta: 'nota-dua',
      },
      {
        id: '2.4', titulo: 'Verificar documentos acadêmicos complementares',
        resumo: 'Acesso à pós-graduação no país de origem, escala de notas e outros.', objetivo: 'Ter os documentos complementares que o processo vigente exigir.',
        porque: 'Para título estrangeiro não homologado, o DUA pede comprovação de que o título permite cursar pós-graduação no país de origem. A escala de notas permite avaliar corretamente a média; sem ela, a regra pode atribuir a nota mínima aprobatória.',
        comoExecutar: [{ titulo: 'Declaração de acesso à pós-graduação', texto: 'Baixe o modelo do Anexo II no portal de solicitações do DUA e peça que um órgão oficial do Brasil o emita (confirme com a sua universidade qual setor). Ele declara que a sua graduação permite cursar pós-graduação no Brasil e é exigido de todo título estrangeiro não homologado (O1 art. 4).' }, { titulo: 'Escala de notas', texto: 'Peça documento oficial com a nota mínima e máxima da escala e a nota mínima para aprovação. Sem a escala, o DUA pode considerar a nota mínima aprobatória.' }, { titulo: 'Declaração de equivalência da nota média (opcional)', texto: 'O Ministério de Ciencia, Innovación y Universidades emite, online e sem custo, a "Declaración de equivalencia de la nota media" de estudos feitos no exterior (O31). O DUA aceita essa declaração nas três fases; sem ela, a sua média é convertida pela fórmula oficial do acordo (O1 art. 7; O2 art. 12.2). Vale comparar os dois resultados antes de decidir: a declaração pode melhorar a sua classificação.' }, { titulo: 'Tradução e legalização', texto: 'Na pré-inscrição, a documentação deve estar em espanhol, mas a convocatória 2026/27 não exige em todos os casos tradução juramentada ou legalização já nessa etapa. A universidade pode pedir originais, apostila ou tradução juramentada na matrícula ou depois.' }],
        objetivos: [
          { id: 'conferir', texto: 'Baixar o modelo do Anexo II e conferir os requisitos na convocatória vigente' },
          { id: 'escala', texto: 'Obter a escala oficial de notas (ou registrar que aceito a nota mínima aprobatória)' },
          { id: 'acesso', texto: 'Obter declaração oficial de que a graduação permite cursar pós-graduação no Brasil' },
        ],
        dependencias: ['1.3'], prioridade: 'media', tempoEstimado: '1–2 semanas', duracaoMin: 45, documentos: ['escala-notas', 'acesso-pos'], fontes: ['O1', 'O2', 'O31'], tag: 'verificado', soDua: true,
        aguardavel: true,
        criterio: 'Declaração de acesso obtida e escala de notas preparada, ou consequência da ausência da escala compreendida.',
      },
      {
        id: '2.5', titulo: 'Verificar certificação de idioma',
        resumo: 'Obrigatória só quando o seu mestrado exige.', objetivo: 'Ter a comprovação de idioma no nível e formato que o programa aceita.',
        porque: 'Sem a comprovação exigida, a candidatura ao programa pode não ser considerada.',
        comoExecutar: [
          { titulo: 'Planeje a prova', texto: 'DELE e SIELE têm calendários próprios. Confirme qual certificado o programa aceita antes de pagar a prova.' },
          { titulo: 'Validade', texto: 'Confira se o programa impõe validade ou data mínima de emissão.' },
        ],
        objetivos: [
          { id: 'aceito', texto: 'Confirmar qual certificado o programa aceita' },
          { id: 'atende', texto: 'Certificado declarado atende ao nível exigido', tipo: 'auto', regra: 'certificadoAtende' },
          { id: 'digital', texto: 'Digitalizar o certificado e guardar o arquivo com você' },
          { id: 'exame', texto: 'Data do exame (DELE ou SIELE), se ainda vou fazer', tipo: 'data', campo: 'dataExameIdioma', opcional: true },
          { id: 'resultado', texto: 'Data prevista do resultado do exame', tipo: 'data', campo: 'dataResultadoIdioma', opcional: true },
        ],
        // Exigência provável mas não confirmada: risco visível, com a data do resultado comparada ao fim da candidatura.
        alertaIdioma: true,
        prazo: { tipo: 'campo', campo: 'dataResultadoIdioma', rotulo: 'Resultado do exame de espanhol' },
        dependencias: ['1.4'], regra: { tipo: 'requisito-programa', requisito: 'idioma', exigeCertificado: true },
        prioridade: 'alta', tempoEstimado: '1–4 meses (preparo + prova)', duracaoMin: 60, documentos: ['idioma'], fontes: ['O3'], tag: 'verificado', aguardavel: true,
        criterio: 'Certificado no nível exigido, digitalizado.',
      },
      {
        id: '2.6', titulo: 'Verificar currículo, cartas e outros documentos',
        resumo: 'Requisitos específicos de cada mestrado escolhido.', objetivo: 'Preparar os anexos específicos dos programas.',
        porque: 'Além dos documentos gerais, cada programa pode pedir CV, carta de motivação ou outros anexos que pontuam na seleção.',
        comoExecutar: [
          { titulo: 'Siga a ficha', texto: 'O card "Processo deste mestrado" lista os requisitos obrigatórios da ficha do DUA (texto oficial) e os documentos que os critérios de seleção costumam pedir. Use o formato pedido (modelo, limite de páginas, idioma).' },
          { titulo: 'Prazo', texto: 'A documentação específica é anexada eletronicamente DENTRO do prazo de solicitação da fase (O2 art. 9). Anexo enviado depois não é considerado.' },
        ],
        objetivos: [
          { id: 'listar', texto: 'Listar os anexos pedidos por cada programa' },
          { id: 'preparar', texto: 'Preparar cada anexo' },
          { id: 'revisar', texto: 'Revisar formato e idioma' },
        ],
        dependencias: ['1.3'], prioridade: 'media', tempoEstimado: '2–6 h', duracaoMin: 90, documentos: ['especificos'], fontes: ['O3'], tag: 'verificado',
        condicional: true, condicaoTexto: 'Só se os programas pedirem anexos específicos.', criterio: 'Anexos preparados, ou nenhum é exigido.',
        processo: true, alertasProcesso: ['ficha'],
      },
      {
        id: '2.7', titulo: 'Organizar minha documentação',
        resumo: 'Área de documentos com status por item.', objetivo: 'Todos os documentos da candidatura organizados e revisados.',
        porque: 'Nomes divergentes, páginas faltando ou arquivos ilegíveis são causas comuns de pendência.',
        comoExecutar: [{ titulo: 'Status', texto: 'Pendente → Em preparação → Pronto para envio → Enviado (ou Necessita correção). Marcar "pronto" não significa validação oficial.' }],
        objetivos: [
          { id: 'status', texto: 'Documentos da candidatura prontos, enviados ou não aplicáveis', tipo: 'auto', regra: 'docsCandidaturaProntos' },
          { id: 'nomes', texto: 'Conferir que meu nome está igual em todos os documentos' },
          { id: 'legiveis', texto: 'Abrir cada arquivo e confirmar que está legível' },
        ],
        dependencias: ['2.1', '2.2', '2.3'], prioridade: 'alta', tempoEstimado: '1 h', duracaoMin: 60,
        documentos: ['passaporte', 'diploma', 'historico', 'escala-notas', 'acesso-pos', 'idioma', 'especificos'], fontes: ['O1', 'M'], tag: 'pratica',
        criterio: 'Documentação revisada e pronta para a pré-inscrição.', ferramenta: 'documentos',
        acoes: [{ tipo: 'interna', rota: '/documentos', rotulo: 'Abrir área de documentos' }],
      },
      {
        id: '2.8', titulo: 'Obter a certificação do Ministério (Psicología General Sanitaria)',
        resumo: 'Só para o Máster en Psicología General Sanitaria (e duplos com ele).', objetivo: 'Ter a resolução favorável ou certificação exigida antes do fim do prazo de solicitação.',
        porque: 'Com título estrangeiro de Psicologia, o acesso a este máster exige, na data de fim do prazo de solicitação, a resolução favorável ou certificação de cumprimento dos requisitos da Orden CNU/1309/2018, emitida conforme a Resolución de 16 de noviembre de 2023 (O2 art. 9). Sem ela, a solicitação não vale.',
        comoExecutar: [
          { titulo: 'Pedido', texto: 'A certificação é emitida pelo Ministério de Ciencia, Innovación y Universidades conforme a Resolución de 16 de noviembre de 2023. Confira na sede eletrônica do Ministério o procedimento, os documentos e o prazo de resposta antes de planejar a candidatura: ela precisa estar em mãos no fim do prazo da sua fase.' },
          { titulo: 'Não é homologação do título', texto: 'O acordo pede a certificação específica para o acesso a este máster, não a homologação geral do diploma.' },
          { titulo: 'Fase 1', texto: 'O acordo da Fase 1 não repete a regra: confira a documentação específica publicada no portal do DUA para a Fase 1.' },
        ],
        objetivos: [
          { id: 'confirmar', texto: 'Confirmar a exigência na documentação específica do meu mestrado no portal do DUA' },
          { id: 'pedido', texto: 'Data do pedido ao Ministério', tipo: 'data', campo: 'dataPedidoCertificacaoPGS' },
          { id: 'resolucao', texto: 'Ter a resolução favorável ou certificação antes do fim do prazo de solicitação da minha fase' },
        ],
        regra: { tipo: 'processo', flag: 'exigeResolucaoPGS' },
        dependencias: ['1.3'], prioridade: 'alta', tempoEstimado: 'Meses (análise do Ministério)', duracaoMin: 60, documentos: ['certificacao-pgs'], fontes: ['O2'], tag: 'verificado', aguardavel: true,
        processo: true, criterio: 'Resolução favorável ou certificação obtida dentro do prazo.',
      },
    ],
  },
  {
    numero: 3,
    titulo: 'Conquistando minha vaga',
    etapa: 'Pré-inscrição e candidatura universitária',
    banner: '/img/rounds/candidatura.svg',
    icone: 'flag',
    resumo: 'Candidatura no Distrito Único Andaluz e acompanhamento da admissão.',
    conclusao: 'Candidatura acompanhada até um resultado ou encerramento do processo.',
    missoes: [
      {
        id: '3.1', titulo: 'Acessar o Distrito Único Andaluz',
        resumo: 'O portal oficial da candidatura.', objetivo: 'Conhecer o portal onde a candidatura acontece.',
        porque: 'A candidatura aos mestrados oficiais das universidades públicas andaluzas é feita no DUA.',
        comoExecutar: [{ titulo: 'Portal', texto: 'Acesse o portal oficial e localize a área de másteres.' }],
        objetivos: [{ id: 'abrir', texto: 'Abrir o portal oficial do DUA' }, { id: 'area', texto: 'Localizar a área de másteres' }],
        dependencias: ['1.3'], prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 20, fontes: ['O8', 'O5'], tag: 'verificado',
        criterio: 'Portal oficial acessado e área de másteres localizada.', soDua: true, acoes: [{ tipo: 'oficial', fonte: 'O8', rotulo: 'Abrir portal do DUA' }], alertasProcesso: ['canal'],
      },
      {
        id: '3.2', titulo: 'Identificar a fase de candidatura',
        resumo: 'Fase aplicável ao seu perfil e ano acadêmico.', objetivo: 'Saber em qual fase do DUA você deve se candidatar e qual é o prazo dela.',
        porque: 'A fase, as datas e os mestrados participantes mudam por ciclo. A fase exclusiva para títulos estrangeiros não oferece vagas em todos os mestrados.',
        comoExecutar: [
          { titulo: 'As três fases', texto: 'Fase 1 (janeiro): só nacionalidade estrangeira com título estrangeiro não homologado, e só nos mestrados em que a universidade reservou vagas. Fase 2 (junho): todos que já concluíram o título. Fase 3 (setembro): vagas que sobraram. Em qualquer fase, com título estrangeiro, o título precisa estar concluído até a data-limite da fase (O1 arts. 1, 2 e 9; O2 arts. 2 e 3). O card "Processo deste mestrado" mostra em quais fases o catálogo do DUA lista o seu mestrado.' },
          { titulo: 'Calendário 2027/28: Fase 1 oficial', texto: 'Calendário oficial publicado pela Junta de Andalucía (O40, conferido em 15/12/2026). Fase 1, curso 2027/28: candidatura de 13 a 29 de janeiro de 2027; título pago até 29 de janeiro de 2027; avaliação até 15 de fevereiro de 2027; 1ª lista em 19 de fevereiro, com pagamento a cuenta, reserva ou confirmação de 19 a 23 de fevereiro; 2ª lista em 12 de março, com prazo de 12 a 16 de março; 3ª e última lista em 6 de abril, com o último pagamento a cuenta de 6 a 8 de abril de 2027 (sem reserva). Esses prazos entram sozinhos no campo "Prazo" das missões e na Agenda.' },
          { titulo: 'Fases 2 e 3 de 2027/28: não publicadas', texto: 'As datas das Fases 2 e 3 de 2027/28 continuam "pendientes de publicación" (O40, 15/12/2026). Não conte com nenhuma data para elas: o Radar avisa quando saírem.' },
          { titulo: 'Convocatória do seu ano', texto: 'Confirme na convocatória do ciclo em que pretende ingressar os prazos de candidatura, adjudicação, alegações, matrícula, reserva e confirmação de lista de espera. Não reutilize calendário de anos anteriores.' },
          { titulo: 'Visto', texto: 'As Fases 2 e 3 terminam perto do início das aulas. Se você precisa de visto, compare essas datas com o prazo de antecedência exigido pelo seu consulado (Rodada 5) antes de escolher a fase.' },
          { titulo: 'Pergunte à universidade sobre a Fase 1', texto: 'Não encontramos uma fonte pública que diga quais mestrados abrem vagas na Fase 1. Antes de contar com ela, pergunte ao serviço de pós-graduação da universidade (ou à coordenação, se a página do mestrado indicar esse contato). Modelo, em espanhol, para copiar e completar: "Asunto: Plazas en la Fase 1 del DUA, Máster Universitario en [nombre del máster]. Estimados/as: Soy [su nombre], titulado/a en [su carrera] por la [su universidad] (Brasil), con título extranjero no homologado. Quisiera saber si el Máster Universitario en [nombre del máster] ofertará plazas en la Fase 1 del Distrito Único Andaluz para el curso [curso, p. ej. 2027/2028] y, si es posible, cuántas. Muchas gracias por su atención. Atentamente, [su nombre]." Guarde a resposta: ela vale como confirmação até o portal do DUA mostrar a oferta.' },
        ],
        objetivos: [
          { id: 'convocatoria', texto: 'Abrir a convocatória do meu ciclo' },
          { id: 'fase', texto: 'Fase em que vou me candidatar', tipo: 'escolha', campo: 'faseDua', opcoes: [['1', 'Fase 1 (exclusiva para estrangeiros)'], ['2', 'Fase 2'], ['3', 'Fase 3']] },
          { id: 'prazo', texto: 'Conferir o prazo da minha fase (campo "Prazo")' },
        ],
        dependencias: ['3.1'], prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O1', 'O2', 'O3', 'O40'], tag: 'verificado', alertaVisto: true, alertaIdioma: true,
        prazo: { tipo: 'usuario', rotulo: 'Prazo da minha fase no DUA' }, criterio: 'Fase compatível com o perfil e o mestrado escolhida, e prazo identificado na convocatória vigente.',
        processo: true, alertasProcesso: ['canal', 'fase', 'ciclo', 'homologacao'], soDua: true,
      },
      {
        id: '3.3', titulo: 'Criar minha candidatura',
        resumo: 'Acessar a solicitação, preencher os dados e avançar no formulário.', objetivo: 'Solicitação criada no portal oficial.',
        porque: 'É nela que você indicará as opções e anexará os documentos.',
        comoExecutar: [
          { titulo: 'Passo a passo', texto: '1) Entre na área de másteres; 2) crie a solicitação; 3) preencha dados pessoais e acadêmicos; 4) salve antes de sair.' },
          { titulo: 'Credenciais', texto: 'Guarde usuário e senha fora da plataforma, a Estuvia não pede nem armazena essas credenciais.' },
        ],
        objetivos: [{ id: 'criar', texto: 'Criar a solicitação' }, { id: 'dados', texto: 'Preencher dados pessoais e acadêmicos' }, { id: 'guardar', texto: 'Guardar as credenciais em local seguro' }],
        dependencias: ['3.2'], prioridade: 'alta', tempoEstimado: '40 min', duracaoMin: 45, fontes: ['O8'], tag: 'verificado', criterio: 'Solicitação criada.', alertasProcesso: ['canal', 'ciclo'], soDua: true,
      },
      {
        id: '3.4', titulo: 'Selecionar meus mestrados',
        resumo: 'Lista de preferência pronta antes de preencher o portal, respeitando o limite do ciclo vigente.', objetivo: 'Opções e ordem definidas na plataforma e reproduzidas no DUA.',
        porque: 'A adjudicação considera a ordem de preferência indicada.',
        comoExecutar: [
          { titulo: 'Limite de 6', texto: 'A solicitação aceita até 6 másteres, em ordem de preferência. Másteres que habilitam para a mesma profissão regulada contam como um só, assim como um interuniversitário em várias sedes (O1 art. 3; O2 art. 14.1). Regra do acordo do DUA de 2026/27 (O1), usada como referência até sair o acordo de 2027/28.' },
          { titulo: 'Preferência real', texto: 'Coloque primeiro o que você mais quer: ao receber vaga numa opção, as de menor preferência saem da disputa (O1 art. 6). Confira os requisitos e a fase de cada opção.' },
          { titulo: 'Comparar lado a lado', texto: 'A comparação mostra, para cada opção, idioma, graduação aceita, peso da nota e critérios de seleção pela ficha do DUA. Ela não ordena por você: a ordem é sua.' },
        ],
        objetivos: [
          { id: 'lista', texto: 'Montar minha lista em "Minhas opções"', tipo: 'auto', regra: 'temOpcoes' },
          { id: 'limite', texto: 'Lista com no máximo 6 mestrados (limite da solicitação no DUA)', tipo: 'auto', regra: 'opcoesNoLimite' },
          { id: 'dua', texto: 'Reproduzir as opções e a ordem no DUA' },
        ],
        dependencias: ['3.3', '1.4'], prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 30, fontes: ['O2'], tag: 'verificado',
        criterio: 'Mesma lista (até 6) e ordem na plataforma e no DUA.', acoes: [{ tipo: 'interna', rota: '/mestrados', rotulo: 'Minhas opções' }], ferramenta: 'comparar-opcoes', processo: true, alertasProcesso: ['canal'], soDua: true,
      },
      {
        id: '3.5', titulo: 'Anexar a documentação',
        resumo: 'Documentos exigidos pelo sistema para cada candidatura.', objetivo: 'Todos os anexos exigidos carregados no DUA.',
        porque: 'Anexos faltando podem deixar a candidatura incompleta.',
        comoExecutar: [
          { titulo: 'Confira o formato', texto: 'Respeite formato e tamanho de arquivo pedidos pelo portal. Depois, marque os documentos como "Enviado".' },
          { titulo: 'Idioma', texto: 'Na solicitação, os documentos devem estar em espanhol, mas não precisam de tradução juramentada nem legalização (O1 art. 4; O2 art. 9). Originais, cópias autênticas e traduções juramentadas podem ser pedidos na matrícula. Regra do acordo do DUA de 2026/27 (O1), usada como referência até sair o acordo de 2027/28.' },
          { titulo: 'Verdade dos documentos', texto: 'Documento falso ou que não corresponda à verdade causa exclusão imediata (O1 art. 4.a).' },
        ],
        objetivos: [{ id: 'anexar', texto: 'Anexar cada documento exigido no portal' }, { id: 'conferir', texto: 'Conferir que todos os anexos abriram corretamente' }, { id: 'status', texto: 'Atualizar os documentos para "Enviado"' }],
        dependencias: ['3.4', '2.7'], prioridade: 'alta', tempoEstimado: '40 min', duracaoMin: 45,
        documentos: ['passaporte', 'diploma', 'historico', 'escala-notas', 'acesso-pos', 'idioma', 'especificos'], fontes: ['O1', 'O2', 'O8'], tag: 'verificado',
        criterio: 'Anexos carregados e conferidos.', processo: true, alertasProcesso: ['canal'], soDua: true,
      },
      {
        id: '3.6', titulo: 'Enviar minha solicitação',
        resumo: 'Finalizar o procedimento na plataforma oficial.', objetivo: 'Candidatura enviada no DUA dentro do prazo da fase.',
        porque: 'Uma candidatura não enviada, ou fora do prazo, não participa da adjudicação. A Estuvia não envia por você.',
        comoExecutar: [
          { titulo: '1. Como acessar a plataforma', texto: 'Entre no portal oficial do DUA (Missão 3.1) com o usuário criado na Missão 3.3.' },
          { titulo: '2. Como identificar a fase de candidatura', texto: 'Confirme que a fase está aberta para o seu perfil e que o mestrado oferece vagas nela (Missão 3.2). Fases e cursos participantes mudam a cada ciclo.' },
          { titulo: '3. Como iniciar a solicitação', texto: 'Abra a solicitação de mestrado já criada; não crie uma nova se já existir uma em andamento.' },
          { titulo: '4. Como preencher os dados pessoais', texto: 'Use o nome exatamente como no passaporte. Confira e-mail e telefone: é por eles que você receberá avisos.' },
          { titulo: '5. Como selecionar os mestrados', texto: 'Inclua os programas da sua lista em "Minhas opções": no máximo 6 (O1 art. 3; O2 art. 14.1).' },
          { titulo: '6. Como organizar as preferências', texto: 'Ordene pela sua preferência real: a adjudicação respeita essa ordem. Durante o prazo você pode alterar a solicitação; cada alteração gera uma nova solicitação que substitui a anterior (O1 art. 3).' },
          { titulo: '7. Como anexar documentos', texto: 'Anexe cada documento exigido no formato e tamanho pedidos (Missão 3.5). Abra cada arquivo depois de enviar para conferir.' },
          { titulo: '8. Como revisar e enviar', texto: 'Revise todas as telas antes de confirmar. Depois do envio, alterações podem ser limitadas. Use o botão de envio do portal oficial, a Estuvia não envia por você.' },
          { titulo: '9. Como guardar o comprovante', texto: 'Baixe o comprovante logo após o envio e registre a referência na Missão 3.7.' },
        ],
        errosComuns: ['Enviar fora do prazo da sua fase (ou usar prazo de outro ano).', 'Nome diferente do passaporte nos dados pessoais.', 'Anexos ilegíveis ou faltando.', 'Fechar o portal sem baixar o comprovante.'],
        resultado: 'Candidatura enviada no DUA, com comprovante guardado e situação "Aguardando resultado" registrada.',
        objetivos: [{ id: 'revisar', texto: 'Revisar dados, opções e anexos' }, { id: 'enviar', texto: 'Enviar no portal oficial' }, { id: 'situacao', texto: 'Situação da candidatura', tipo: 'situacao', campo: 'adjudicacao', concluiQuandoNao: ['nao-enviada'] }],
        dependencias: ['3.5'], prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O1', 'O2', 'O8'], tag: 'verificado',
        prazo: { tipo: 'usuario', rotulo: 'Prazo de envio da minha fase no DUA' },
        marco: 'primeira-candidatura', criterio: 'Candidatura enviada e situação atualizada.', acoes: [{ tipo: 'oficial', fonte: 'O8', rotulo: 'Ir para o DUA' }], processo: true, alertasProcesso: ['canal', 'fase'], soDua: true,
      },
      {
        id: '3.7', titulo: 'Salvar o comprovante',
        resumo: 'A prova de que você se candidatou.', objetivo: 'Comprovante guardado e referenciado.',
        porque: 'Em caso de problema, o comprovante é sua evidência de envio no prazo.',
        comoExecutar: [{ titulo: 'Referência', texto: 'Anote número/data do comprovante. Guarde o PDF com você (no seu computador ou na sua nuvem): na fase piloto a Estuvia não guarda arquivos.' }],
        objetivos: [{ id: 'baixar', texto: 'Baixar o comprovante' }, { id: 'ref', texto: 'Referência do comprovante (número ou data)', tipo: 'texto', campo: 'comprovanteDua' }],
        dependencias: ['3.6'], prioridade: 'media', tempoEstimado: '10 min', duracaoMin: 15, documentos: ['comprovante-dua'], fontes: ['M'], tag: 'pratica',
        criterio: 'Comprovante salvo e referência registrada.', soDua: true,
      },
      {
        id: '3.8', titulo: 'Entrar em contato com a universidade',
        resumo: 'Recomendação: coordenação ou professor, quando houver dúvida relevante.', objetivo: 'Esclarecer uma dúvida relevante com o contato institucional correto.',
        porque: 'Recomendação baseada na experiência do idealizador, não é exigência de admissão e não aumenta, por si, suas chances. Evite mensagens genéricas em massa.',
        comoExecutar: [
          { titulo: 'Encontrar o contato', texto: '1) Abra a página oficial do mestrado; 2) procure "Profesorado", "Coordinación", "Organización" ou "Contacto"; 3) identifique o coordenador ou professor relacionado; 4) consulte o diretório da universidade (na UGR, o directorio de la UGR) para o e-mail institucional.' },
          { titulo: 'Mensagem', texto: 'Escreva em espanhol, de forma educada e específica. Use a ferramenta para gerar um rascunho e registre o envio.' },
        ],
        objetivos: [{ id: 'contato', texto: 'Registrar um contato encontrado em fonte oficial', tipo: 'auto', regra: 'temContatoAcademico' }, { id: 'rascunho', texto: 'Revisar o rascunho do e-mail' }, { id: 'enviado', texto: 'Registrar o envio (feito por mim, no meu e-mail)', tipo: 'auto', regra: 'contatoEnviado' }],
        dependencias: ['3.6'], opcional: true, prioridade: 'baixa', tempoEstimado: '45 min', duracaoMin: 45, fontes: ['O9', 'O10', 'M'], tag: 'pratica',
        criterio: 'Contato oficial encontrado e mensagem enviada (se você optar por esta recomendação).', ferramenta: 'contato-academico',
      },
      {
        id: '3.9', titulo: 'Acompanhar a adjudicação',
        resumo: 'Consulte o resultado e registre a sua situação.', objetivo: 'Saber o resultado e agir conforme a situação.',
        porque: 'Admitido, lista de espera, não admitido e "exige ação" pedem ações diferentes, às vezes com prazo curto.',
        comoExecutar: [
          { titulo: 'Datas', texto: 'Cadastre as datas de publicação da sua fase no campo "Prazo" para a Agenda lembrar você.' },
          { titulo: 'Depois de CADA lista: ação obrigatória', texto: 'Admitido na 1ª preferência: matricule-se. Admitido em outra opção: matricule-se (renunciando às listas preferidas) ou reserve a vaga e continue nas listas preferidas. Só em lista de espera: confirme que deseja continuar. Quem não age no prazo perde o direito no processo daquela fase (O1 art. 6; O2 art. 14.7). Na última lista da Fase 1 (a 3ª) e das Fases 2 e 3 (a 2ª), e nas resultas, não há reserva: quem recebe vaga deve matricular-se e, se quiser as opções preferidas, confirmar a lista de espera (O1 art. 6.6; O2 art. 4.b e Anexo I).' },
          { titulo: 'Alegações e revisão', texto: 'Depois de cada lista há um prazo curto de alegações/revisão, pedido no portal. Não se aceita revisão de lista anterior da mesma fase. Quem tem vaga provisória e quer reordenar as preferências usa a alegação (O1 arts. 6 e 10; O2 arts. 14.2 e 17).' },
          { titulo: 'Admitido não é matriculado', texto: 'Ser admitido não confirma os requisitos: a universidade confere os documentos na matrícula e pode anular a admissão se faltar algum (O1 art. 11; O2 art. 16).' },
          { titulo: 'Enquanto aguarda', texto: 'Adiante a trilha financeira, o dossiê do visto (Rodada 5) e a pesquisa de moradia.' },
        ],
        objetivos: [{ id: 'datas', texto: 'Cadastrar a data de publicação dos resultados (campo "Prazo")' }, { id: 'situacao', texto: 'Resultado da adjudicação', tipo: 'situacao', campo: 'adjudicacao', concluiQuandoNao: ['nao-enviada', 'aguardando'] }],
        dependencias: ['3.6'], aguardandoSe: { campo: 'adjudicacao', valores: ['aguardando'] },
        atencaoSe: { campo: 'adjudicacao', valores: ['exige-acao', 'excluido'], texto: 'Sua candidatura exige ação, está com documentação pendente ou você registrou exclusão. Confira a instrução oficial e o prazo de alegações o quanto antes.' },
        prioridade: 'alta', tempoEstimado: 'Semanas (calendário oficial)', duracaoMin: 15, fontes: ['O1', 'O2', 'O3'], tag: 'verificado', aguardavel: true,
        prazo: { tipo: 'usuario', rotulo: 'Publicação do resultado' }, criterio: 'Resultado registrado.', processo: true, alertasProcesso: ['canal', 'etapa'],
      },
      {
        id: '3.10', titulo: 'Acompanhar a lista de espera',
        resumo: 'Uma confirmação por adjudicação, com o prazo de cada lista.', objetivo: 'Não perder uma vaga que se abra para você.',
        porque: 'Quem está em lista de espera pode precisar confirmar interesse e acompanhar novas publicações.',
        comoExecutar: [
          { titulo: 'Uma confirmação por lista', texto: 'Quando o calendário oficial da sua fase está publicado, esta missão mostra uma confirmação para cada adjudicação, com o prazo dela, e a Agenda avisa. Marque cada uma depois de agir no portal. O ciclo só fecha depois da última lista da fase ou quando você registrar a matrícula (situação "Matriculado(a)"). Fase ainda sem calendário publicado: registre a próxima data no campo "Prazo".' },
          { titulo: 'A cada adjudicação', texto: 'Consulte o portal do DUA em cada publicação. Dentro do prazo, faça a matrícula ou reserva da vaga atribuída e confirme que deseja continuar nas listas de espera de maior preferência. Reservas e confirmações precisam ser ratificadas em CADA nova adjudicação (O1 art. 6; O2 art. 14.7). Na última adjudicação da fase e nas resultas não há reserva: só matrícula, com ou sem confirmação da lista de espera.' },
          { titulo: 'Última lista da Fase 1', texto: 'Quem não recebeu a 1ª preferência na última lista da Fase 1 precisa confirmar que deseja continuar na lista de espera: só assim concorre às vagas gerais das fases seguintes (O1 arts. 6 e 9).' },
          { titulo: 'Resultas (Fases 2 e 3)', texto: 'Nas listas de resultas a matrícula é obrigatória e não existe reserva (O2 art. 4.b).' },
        ],
        objetivos: [{ id: 'confirmar', texto: 'Em cada adjudicação, confirmar participação na lista e reservar/matricular quando solicitado' }, { id: 'datas', texto: 'Registrar a próxima publicação e o prazo de ação (campo "Prazo")' }, { id: 'acompanhar', texto: 'Consultar cada nova publicação até obter resultado final' }],
        regra: { tipo: 'situacao', campo: 'adjudicacao', valores: ['lista-espera', 'admitido-outra-opcao'] }, urgenteSe: { campo: 'adjudicacao', valores: ['lista-espera', 'admitido-outra-opcao'] },
        prioridade: 'alta', tempoEstimado: 'Semanas', duracaoMin: 15, fontes: ['O1', 'O2', 'O40'], tag: 'verificado', aguardavel: true, processo: true, soDua: true,
        prazo: { tipo: 'usuario', rotulo: 'Próxima publicação / confirmação' }, criterio: 'Ação registrada em cada lista até a última adjudicação da fase ou até a matrícula.',
      },
      {
        id: '3.11', titulo: 'Candidatar-me pelo canal próprio do programa',
        resumo: 'Para mestrados fora do DUA (Erasmus Mundus, Arqus): candidatura no canal oficial do programa.', objetivo: 'Candidatura enviada no canal oficial do programa, dentro do prazo dele.',
        porque: 'A universidade classifica este máster como de procedimento próprio: o Distrito Único Andaluz não vale para ele. Prazos, documentos e seleção são os publicados pelo programa.',
        comoExecutar: [
          { titulo: 'Canal oficial', texto: 'Abra o canal indicado no card "Processo deste mestrado" (publicado pela universidade). Leia requisitos, documentos, prazos e bolsas do próprio programa.' },
          { titulo: 'Nada é presumido', texto: 'A Estuvia não tem as regras internas de cada consórcio: confira tudo no canal oficial e registre aqui o envio e o resultado.' },
        ],
        objetivos: [
          { id: 'canal', texto: 'Abrir o canal oficial e ler requisitos, documentos e prazo do programa' },
          { id: 'docs', texto: 'Preparar os documentos que o programa pede' },
          { id: 'enviar', texto: 'Enviar a candidatura no canal oficial' },
          { id: 'situacao', texto: 'Situação da candidatura', tipo: 'situacao', campo: 'adjudicacao', concluiQuandoNao: ['nao-enviada'] },
        ],
        regra: { tipo: 'processo', flag: 'naoDua' }, acoes: [{ tipo: 'canal-programa', rotulo: 'Abrir o canal oficial do programa' }],
        dependencias: ['1.3'], prioridade: 'alta', tempoEstimado: 'Conforme o programa', duracaoMin: 60, fontes: ['M'], tag: 'pendente', processo: true,
        prazo: { tipo: 'usuario', rotulo: 'Prazo de candidatura do programa' }, marco: null, criterio: 'Candidatura enviada no canal do programa e situação registrada.',
      },
    ],
  },
  {
    numero: 4,
    titulo: 'Confirmando minha matrícula',
    etapa: 'Admissão e matrícula',
    banner: '/img/rounds/matricula.svg',
    icone: 'cap',
    resumo: 'Formalizar a vaga: admitido ≠ reservado ≠ matriculado ≠ documentos conferidos pela universidade.',
    conclusao: 'Matrícula formalizada, plano de pagamento registrado e carta de admissão para o consulado.',
    missoes: [
      {
        id: '4.1', titulo: 'Consultar o resultado oficial de admissão', resumo: 'Confira a publicação oficial.', objetivo: 'Confirmar sua admissão na fonte oficial.',
        porque: 'Decisões de admissão são externas: registre-as como estão na publicação. Se a vaga é numa opção que não é a sua 1ª preferência, você escolhe entre matricular-se (saindo das listas preferidas) ou reservar e continuar nelas.',
        objetivos: [{ id: 'consultar', texto: 'Consultar a publicação oficial', espelho: { missao: '3.9' } }, { id: 'opcao', texto: 'Identificar em qual opção fui admitido(a) e se é a minha 1ª preferência' }],
        requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Resultado: admitido(a)' }, urgenteSe: { campo: 'adjudicacao', valores: ADMITIDO },
        prioridade: 'alta', tempoEstimado: '15 min', duracaoMin: 15, fontes: ['O2'], tag: 'verificado', criterio: 'Admissão conferida na fonte oficial.',
      },
      {
        id: '4.2', titulo: 'Identificar a ação e o pagamento exigidos', resumo: 'Matrícula ou reserva, com o pagamento que a sua fase exige.', objetivo: 'Saber exatamente qual ação, qual pagamento e qual prazo valem para você.',
        porque: 'Ser admitido não é o mesmo que reservar a vaga nem estar matriculado. A ação e o pagamento acontecem no mesmo prazo curto (poucos dias) após a lista.',
        comoExecutar: [
          { titulo: 'Fase 1', texto: 'Quem se matricula na Fase 1 paga 400 € a cuenta dos preços públicos, salvo quem tem bolsa de máster; o restante é cobrado depois (O1 art. 6). Regra do acordo do DUA de 2026/27 (O1), usada como referência até sair o acordo de 2027/28. Em 2027/28 os prazos são de 19 a 23 de fevereiro, de 12 a 16 de março e de 6 a 8 de abril de 2027, um por lista (O40): o campo "Prazo" mostra sempre o próximo.' },
          { titulo: 'Reserva, matrícula formalizada e matrícula paga', texto: 'São três coisas diferentes. Reserva de vaga: você guarda a vaga numa opção que não é a 1ª preferência e continua nas listas preferidas; não é matrícula. Matrícula formalizada: na Fase 1, com o pagamento a cuenta de 400 €; o restante dos preços públicos ainda vai ser cobrado. Matrícula paga: todos os pagamentos exigidos até agora feitos. O consulado pede prova da admissão E do pagamento da matrícula (O41): a reserva não serve, e os 400 € a cuenta podem não bastar sozinhos. Peça a carta da Missão 4.9 e confirme com o consulado.' },
          { titulo: 'Fases 2 e 3', texto: 'A matrícula segue os preços públicos e os prazos de pagamento da universidade. Nas listas de resultas não existe reserva: só matrícula (O2 arts. 4.b e 14.7).' },
        ],
        objetivos: [{ id: 'instrucao', texto: 'Ler a instrução vigente para a minha situação (matrícula ou reserva)' }, { id: 'valor', texto: 'Conferir o valor e o meio de pagamento exigidos no mesmo prazo (Fase 1: 400 € a cuenta)' }, { id: 'prazo', texto: 'Registrar o prazo da ação (campo "Prazo")' }],
        dependencias: ['4.1'], requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Resultado: admitido(a)' }, urgenteSe: { campo: 'adjudicacao', valores: ADMITIDO },
        prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 20, fontes: ['O1', 'O2'], tag: 'verificado', prazo: { tipo: 'usuario', rotulo: 'Prazo para matricular/reservar' }, criterio: 'Ação, pagamento e prazo identificados.', processo: true,
      },
      {
        id: '4.3', titulo: 'Realizar a ação dentro do prazo', resumo: 'Matricular (com o pagamento exigido) ou reservar.', objetivo: 'Garantir a vaga.',
        porque: 'Quem não se matricula nem reserva no prazo perde o direito no processo daquela fase e a vaga passa ao seguinte da lista (O1 art. 6; O2 art. 14.7).',
        comoExecutar: [
          { titulo: 'Reserva', texto: 'A reserva mantém você nas listas de maior preferência, mas precisa ser ratificada a cada nova adjudicação (Missão 3.10).' },
          { titulo: 'Matrícula na UGR', texto: 'Depois da admissão pelo DUA, a UGR envia ao e-mail informado na pré-inscrição as instruções da Automatrícula. Os passos são: 1) gravar a matrícula na Automatrícula; 2) pagar a carta de pago; 3) depois, entregar a documentação (Missão 7.3) (O37). Em outra universidade, siga as instruções que ela enviar.' },
        ],
        objetivos: [{ id: 'acao', texto: 'Realizar a ação (e o pagamento exigido) no canal oficial' }, { id: 'comprovante', texto: 'Guardar o comprovante da ação' }, { id: 'situacao', texto: 'Situação da matrícula', tipo: 'situacao', campo: 'matricula', concluiQuandoNao: ['nao-iniciada'] }],
        dependencias: ['4.2'], requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Resultado: admitido(a)' }, urgenteSe: { campo: 'adjudicacao', valores: ADMITIDO },
        prazo: { tipo: 'usuario', rotulo: 'Prazo para matricular/reservar' },
        prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 30, documentos: ['aceitacao-vaga'], fontes: ['O1', 'O2', 'O37'], tag: 'verificado', marco: 'vaga-conquistada', criterio: 'Matrícula feita (com o pagamento exigido) ou vaga reservada, dentro do prazo.', processo: true,
      },
      {
        id: '4.4', titulo: 'Conferir as taxas restantes da matrícula', resumo: 'Preço total, parcelas e o que já foi pago.', objetivo: 'Saber quanto falta pagar, como e até quando.',
        porque: 'Na Fase 1 os 400 € são só a cuenta: o restante é cobrado depois. Regra do acordo do DUA de 2026/27 (O1), usada como referência até sair o acordo de 2027/28. A plataforma não insere valores sem fonte: use os da universidade e registre no planejamento financeiro.',
        comoExecutar: [{ titulo: 'Plano de pagamento', texto: 'Parcelamento, bolsa ainda pendente ou apoio da família: registre como e quando vai pagar o restante. Você não precisa quitar tudo para seguir para o visto: precisa da matrícula formalizada e da carta da universidade (Missão 4.9).' }],
        objetivos: [{ id: 'valores', texto: 'Conferir o valor restante, as parcelas e as formas de pagamento' }, { id: 'financeiro', texto: 'Registrar o valor da matrícula no planejamento financeiro' }, { id: 'plano', texto: 'Meu plano de pagamento do restante (parcelas, datas, bolsa pendente)', tipo: 'texto', campo: 'planoPagamento' }],
        dependencias: ['4.3'], prioridade: 'media', tempoEstimado: '20 min', duracaoMin: 20, fontes: ['O4'], tag: 'verificado', criterio: 'Taxas conferidas e registradas.',
        acoes: [{ tipo: 'interna', rota: '/financiamento', rotulo: 'Atualizar custos' }],
      },
      {
        id: '4.9', titulo: 'Pedir a carta de admissão para o consulado', resumo: 'Em espanhol, com curso, datas e o que já foi pago.', objetivo: 'Ter o documento da universidade que o consulado aceita como prova de admissão e de matrícula.',
        porque: 'O consulado exige prova da admissão e do pagamento da matrícula (O41). A universidade pode demorar a emitir a carta: peça logo depois da matrícula, sem esperar quitar todas as taxas.',
        comoExecutar: [
          { titulo: 'O que a carta precisa dizer', texto: 'Em espanhol: seu nome e passaporte, o nome oficial do máster, que é presencial e a tempo completo (se for), as datas de início e fim do curso, e os pagamentos já feitos (por exemplo, os 400 € a cuenta da Fase 1) com o que falta pagar. Tempo completo, pela regra oficial, é estar matriculado(a) em pelo menos 90% dos créditos do curso (RD 1155/2024, art. 52.2; O43).' },
          { titulo: 'Consulado em São Paulo (SP, PR, MS)', texto: 'Peça que a carta traga também o importe (valor) do curso, o calendário, os horários e que há no mínimo 20 horas presenciais por semana. No pedido do visto, leve o título (diploma) apostilado e um seguro válido desde o voo de ida até o regresso (O39, detalhes conferidos por João em 09/12/2026; a página em espanhol do consulado não os lista, confirme com o consulado antes da cita).' },
          { titulo: 'Modelo de pedido, em espanhol', texto: '"Asunto: Certificado de admisión y matrícula para el visado de estudios. Estimados/as: Soy [su nombre], pasaporte [número], admitido/a en el Máster Universitario en [nombre] para el curso [2027/2028]. Para solicitar el visado de estudios en el Consulado de España en [ciudad], necesito un certificado de admisión y matrícula en el que conste el nombre del máster, la modalidad presencial y a tiempo completo, las fechas de inicio y fin, el calendario y horario, el importe del curso y los pagos ya realizados. Adjunto el justificante de pago. Muchas gracias. Atentamente, [su nombre]."' },
          { titulo: 'Reserva não serve', texto: 'Se você só reservou a vaga (está nas listas preferidas), ainda não há matrícula: a carta vem depois da matrícula formalizada.' },
        ],
        objetivos: [{ id: 'pedido', texto: 'Data em que pedi a carta à universidade', tipo: 'data', campo: 'dataPedidoCartaAdmissao' }, { id: 'pagamento', texto: 'Enviar junto o comprovante do pagamento já feito' }],
        dependencias: ['4.4'], requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Resultado: admitido(a)' },
        prioridade: 'alta', tempoEstimado: '20 min (resposta: dias ou semanas)', duracaoMin: 20, documentos: ['admissao'], fontes: ['O41', 'O43', 'O39', 'O1'], tag: 'verificado', aguardavel: true,
        criterio: 'Carta pedida à universidade com o comprovante de pagamento.',
      },
      {
        id: '4.5', titulo: 'Pagar as taxas restantes', resumo: 'Pagamento no prazo, pelo meio indicado pela universidade.', objetivo: 'Pagamento efetuado e comprovado.',
        porque: 'A matrícula pode depender do pagamento no prazo. Esta missão segue o seu plano de pagamento (Missão 4.4) e não trava o visto: pode terminar depois do pedido, se a universidade parcelar.',
        objetivos: [{ id: 'pagar', texto: 'Efetuar o pagamento' }, { id: 'comprovante', texto: 'Guardar o comprovante com você' }],
        prazo: { tipo: 'usuario', rotulo: 'Próxima parcela da matrícula' },
        dependencias: ['4.4'], prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 20, documentos: ['comprovante-pagamento'], fontes: ['O4'], tag: 'verificado', criterio: 'Pagamento efetuado e comprovante guardado.',
      },
      {
        id: '4.6', titulo: 'Obter os comprovantes acadêmicos', resumo: 'Carta de admissão e comprovante de matrícula.', objetivo: 'Comprovantes acadêmicos em mãos.',
        porque: 'O consulado exige comprovação de admissão/matrícula.',
        comoExecutar: [
          { titulo: 'Matrícula provisória', texto: 'A matrícula é provisória até a universidade conferir a documentação. Se faltar um requisito, admissão e matrícula são anuladas (O1 arts. 4 e 11; O2 arts. 9 e 16).' },
          { titulo: 'Originais: depois de chegar', texto: 'Na UGR, a entrega dos originais é presencial no Servicio de Másteres, com cita prévia (CIGES), depois da Automatrícula, entre outubro e novembro (O37). Ela não precisa acontecer antes do visto: fica na Missão 7.3. Leve o diploma original já apostilado (Missão 2.2). Quem não puder ir pessoalmente pode usar um registro oficial (Lei 39/2015, art. 16.4); confirme com a UGR antes.' },
          { titulo: 'Comprovante para o visto', texto: 'O consulado pede a prova da admissão E do pagamento da matrícula (O41). A carta pedida na Missão 4.9 junta as duas coisas. Reserva de vaga não serve. Não é preciso ter quitado todas as taxas: com parcelamento, leve a carta, o comprovante do que já pagou e o plano de pagamento.' },
        ],
        objetivos: [{ id: 'carta', texto: 'Receber a carta ou certificado da Missão 4.9' }, { id: 'conferir', texto: 'Conferir nome, passaporte, curso, datas e pagamentos' }, { id: 'situacao', texto: 'Matrícula formalizada (pagamento a cuenta na Fase 1, ou matrícula paga)', tipo: 'situacao', campo: 'matricula', concluiQuandoNao: ['nao-iniciada', 'reservada'] }],
        dependencias: ['4.9'], prioridade: 'alta', tempoEstimado: '15 min', duracaoMin: 15, documentos: ['admissao'], fontes: ['O41', 'O7', 'O37'], tag: 'verificado', aguardavel: true,
        marco: 'matricula-concluida', criterio: 'Matrícula formalizada e comprovantes para o consulado obtidos.',
      },
      {
        id: '4.7', titulo: 'Organizar a documentação para o visto', resumo: 'Admissão e matrícula prontas para o dossiê consular.', objetivo: 'Documentos acadêmicos do visto prontos.',
        porque: 'Eles serão anexados ao pedido de visto na Rodada 5.',
        objetivos: [{ id: 'separar', texto: 'Separar carta de admissão e comprovante de matrícula' }, { id: 'copias', texto: 'Fazer cópias e versões digitais (guarde com você; elas entram no checklist consular da Missão 5.3)' }],
        dependencias: ['4.6'], prioridade: 'media', tempoEstimado: '20 min', duracaoMin: 20, documentos: ['admissao'], fontes: ['O7'], tag: 'verificado', criterio: 'Documentação acadêmica do visto organizada.',
      },
      {
        id: '4.8', titulo: 'Resultado sem vaga: próximos passos', resumo: 'O que fazer quando a lista não trouxe a sua vaga.', objetivo: 'Usar os prazos de revisão e recurso e manter outras portas abertas.',
        porque: 'O resultado de uma lista não é o fim: há prazo curto para pedir revisão, recurso contra a resolução e novas fases do DUA. Os prazos são curtos e não se reabrem.',
        comoExecutar: [
          { titulo: 'Veja o motivo', texto: 'No portal do DUA (lajunta.es/portaldua), confira a sua situação em cada mestrado: lista de espera, excluído(a) ou documentação pendente. O motivo define o próximo passo.' },
          { titulo: 'Documentação pendente', texto: 'Se o portal pedir para corrigir ou completar documentos, você tem 10 dias para enviá-los pelo portal (O2 art. 9). A admissão provisória só vira matrícula se a documentação for validada antes da adjudicação seguinte (O2 art. 14.7).' },
          { titulo: 'Pedir revisão da lista', texto: 'Discorda do resultado? Peça a revisão (reclamação) no portal do DUA dentro do prazo de cada lista. O prazo é curto e muda por lista: em 2026/27 foram 4 dias úteis na Fase 1 (ex.: de 19 a 24 de fevereiro) e, em geral, 3 dias nas Fases 2 e 3. Vale sempre a data publicada. Lista com prazo vencido não é revista (O2 art. 17).' },
          { titulo: 'Recurso', texto: 'As listas valem como resolução do Reitor e encerram a via administrativa. Cabe recurso de reposição em 1 mês ou recurso contencioso-administrativo no Tribunal Superior de Justiça da Andaluzia em 2 meses, contados do dia seguinte à publicação (O2 art. 4). Para recorrer, procure orientação jurídica.' },
          { titulo: 'Próximas fases', texto: 'Quem ficou em lista de espera na Fase 1 e confirmou que quer continuar concorre em pé de igualdade na Fase 2 (O1 art. 9; O2 art. 3). Nas Fases 2 e 3 também dá para apresentar solicitação no prazo de cada fase, inclusive para outros mestrados com vaga. Nas resultas, quem não confirma a lista de espera perde todos os direitos (O2 art. 4.b).' },
          { titulo: 'Excluído(a)', texto: 'Você perde o direito naquela fase, por exemplo, se não faz a matrícula ou a reserva no prazo, não confirma a lista de espera ou tem a documentação recusada (O2 arts. 4.b, 14.7 e 16). Confira o motivo no portal e, se discordar, use a revisão ou o recurso.' },
        ],
        objetivos: [{ id: 'motivo', texto: 'Conferir no portal do DUA a situação e o motivo em cada mestrado' }, { id: 'prazo', texto: 'Decidir, dentro do prazo, se vou pedir revisão, corrigir documentos ou recorrer' }, { id: 'plano', texto: 'Definir o plano B: próxima fase, outros mestrados ou o próximo ano' }],
        regra: { tipo: 'situacao', campo: 'adjudicacao', valores: ['nao-admitido','exige-acao','excluido'] }, urgenteSe: { campo: 'adjudicacao', valores: ['nao-admitido','exige-acao','excluido'] },
        prioridade: 'alta', tempoEstimado: '1 h', duracaoMin: 60, fontes: ['O8', 'O2', 'O1'], tag: 'verificado', soDua: true, criterio: 'Próximo passo definido dentro dos prazos.',
      },
    ],
  },
  {
    numero: 5,
    titulo: 'Conquistando meu visto',
    etapa: 'Preparação e solicitação do visto',
    banner: '/img/rounds/visto.svg',
    icone: 'passport',
    resumo: 'Visto espanhol de estudos: consulado, dossiê, recursos, seguro e pedido.',
    conclusao: 'Visto obtido ou processo concluído com registro do resultado.',
    missoes: [
      {
        id: '5.1', rota: 'consulado', titulo: 'Identificar o consulado responsável', resumo: 'Pela sua residência no Brasil.', objetivo: 'Saber qual consulado atende você.',
        porque: 'Cada consulado tem jurisdição e lista próprias. Nem todos os estudantes são atendidos por Salvador.',
        comoExecutar: [{ titulo: 'Jurisdição', texto: 'A plataforma sugere o consulado pelo seu estado quando há dado confirmado; caso contrário, confira no site oficial.' }, { titulo: 'Caminho do pedido', texto: 'Se ainda não decidiu entre o consulado e o pedido feito já na Espanha, veja a Missão 5.10.' }],
        objetivos: [{ id: 'estado', texto: 'Estado de residência informado no perfil', tipo: 'auto', regra: 'temEstado' }, { id: 'confirmar', texto: 'Confirmar no site oficial qual consulado atende meu estado' }],
        regra: { tipo: 'perfil', campo: 'paisResidencia', igual: 'Brasil', senao: 'atencao', motivo: 'Jornada calibrada para quem reside no Brasil. Confirme o consulado do seu país de residência.' },
        prioridade: 'media', tempoEstimado: '20 min', duracaoMin: 20, fontes: ['O7', 'O11'], tag: 'verificado', criterio: 'Consulado responsável confirmado.', ferramenta: 'consulado',
      },
      {
        id: '5.2', rota: 'consulado', titulo: 'Enviar um e-mail ao consulado', resumo: 'Recomendação: confirme documentos, agendamento, taxas e traduções.', objetivo: 'Esclarecer as regras que se aplicam ao seu caso.',
        porque: 'Prática usada pelo idealizador. Útil para dúvidas, não é obrigação quando as instruções oficiais já estabelecem outro procedimento.',
        comoExecutar: [{ titulo: 'O que perguntar', texto: 'Documentos necessários, como solicitar e agendar, taxas, documentos financeiros aceitos (inclusive apoio familiar), traduções/apostilamentos e regras para o seu caso.' }],
        objetivos: [{ id: 'rascunho', texto: 'Revisar o rascunho do e-mail' }, { id: 'enviado', texto: 'Data em que enviei (no meu e-mail)', tipo: 'data', campo: 'emailConsuladoEnviado' }, { id: 'resposta', texto: 'Registrar a resposta recebida (resumo)', tipo: 'texto', campo: 'respostaConsulado' }],
        dependencias: ['5.1'], opcional: true, prioridade: 'media', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O11', 'M'], tag: 'pratica', aguardavel: true,
        criterio: 'E-mail enviado e resposta registrada (se você optar por esta recomendação).', ferramenta: 'email-consulado',
      },
      {
        id: '5.3', rota: 'consulado', titulo: 'Criar meu checklist consular', resumo: 'Documentos conforme o seu perfil e a lista oficial do consulado.', objetivo: 'Saber exatamente o que levar.',
        porque: 'Usar a lista de outro consulado ou de outro ano é causa comum de pedidos incompletos.',
        comoExecutar: [
          { titulo: 'Lista oficial (igual nos 5 consulados do Brasil)', texto: 'Conferida em 15/12/2026 nas páginas de Salvador, São Paulo, Rio de Janeiro, Porto Alegre e Brasília (O41): formulário de visto nacional; foto recente; passaporte com validade mínima de 1 ano, 2 páginas em branco e emitido há no máximo 10 anos; prova da admissão e do pagamento da matrícula; meios econômicos (100% do IPREM); seguro de saúde de seguradora autorizada a operar na Espanha; antecedentes criminais se a estadia passar de 180 dias; atestado médico; prova de residência na demarcação do consulado; taxa do visto. Documentos estrangeiros precisam estar legalizados ou apostilados e traduzidos para o espanhol.' },
          { titulo: 'Detalhes de cada consulado', texto: 'Alguns consulados publicam exigências a mais (São Paulo, por exemplo: seguro sem carência nem copagamento, extratos carimbados pelo banco, O39). Abra a página do seu consulado antes da cita.' },
        ],
        objetivos: [{ id: 'lista', texto: 'Baixar a lista oficial do meu consulado' }, { id: 'marcar', texto: 'Marcar no checklist quais documentos se aplicam' }],
        dependencias: ['5.1'], prioridade: 'alta', tempoEstimado: '40 min', duracaoMin: 40, documentos: ['formulario', 'admissao', 'meios', 'seguro', 'antecedentes', 'atestado', 'traducoes'], fontes: ['O41', 'O7', 'O6'], tag: 'verificado',
        criterio: 'Checklist consular montado.', acoes: [{ tipo: 'interna', rota: '/documentos', rotulo: 'Abrir área de documentos' }],
      },
      {
        id: '5.4', titulo: 'Comprovar recursos financeiros', resumo: 'Integrado ao módulo de financiamento.', objetivo: 'Recursos e comprovantes compatíveis com a exigência do visto.',
        porque: 'A comprovação de meios econômicos é requisito do visto de estudos. Os comprovantes aceitos dependem do consulado.',
        comoExecutar: [
          { titulo: 'Quanto', texto: 'A regra é 100% do IPREM por mês de estadia: €600/mês em 2026, €7.200 por um ano. O dinheiro reservado para a matrícula ainda não paga não conta (o planejamento financeiro já desconta).' },
          { titulo: 'Consulado em São Paulo (SP, PR, MS)', texto: 'Pede declaração de Imposto de Renda, holerites dos últimos 3 meses e extratos bancários dos últimos 3 meses assinados e carimbados pelo banco. Carta ou declaração do banco não é aceita (O39, conferido em 09/12/2026). Outro consulado: confira a lista dele.' },
        ],
        objetivos: [{ id: 'cobre', texto: 'Recursos confirmados cobrem a exigência estimada do visto', tipo: 'auto', regra: 'recursosCobremVisto' }, { id: 'aceitos', texto: 'Confirmar com o consulado quais comprovantes são aceitos', espelho: { missao: '9.9', objetivo: 'confirmar' } }, { id: 'reunir', texto: 'Reunir os comprovantes (extratos recentes)', espelho: { missao: '9.8', objetivo: 'proprios' } }],
        dependencias: ['5.3'], prioridade: 'alta', tempoEstimado: '1–2 semanas', duracaoMin: 60, documentos: ['meios'], fontes: ['O6', 'O7', 'O41', 'O39'], tag: 'verificado', validadeDocs: ['meios'],
        criterio: 'Comprovação financeira pronta.', ferramenta: 'financeiro', acoes: [{ tipo: 'interna', rota: '/financiamento', rotulo: 'Abrir financiamento' }],
      },
      {
        id: '5.5', titulo: 'Contratar seguro saúde', resumo: 'Com as coberturas exigidas para o visto.', objetivo: 'Apólice válida que atenda ao consulado.',
        porque: 'Seguro sem as coberturas exigidas pode levar à negativa. A regra vale para todos os consulados, não só para São Paulo.',
        comoExecutar: [{ titulo: 'O que vale para todos os consulados', texto: 'Regra geral do Ministerio de Inclusión (O44, conferido em 15/12/2026): seguradora autorizada a operar na Espanha (inscrita na Direção-Geral de Seguros espanhola), cobertura completa semelhante à do Sistema Nacional de Saúde, sem copagamento, sem carência e sem reembolso (o seguro paga direto, você não adianta o dinheiro), com limite mínimo de 30.000 € se a apólice tiver limite, válido por toda a estadia (O7; O41). Seguro-viagem comum e apólices por reembolso não atendem: confira antes de pagar.' }, { titulo: 'Consulado em São Paulo (SP, PR, MS)', texto: 'A apólice precisa ser sem carência, sem copagamento (coparticipação) e sem limite de cobertura. Seguro-viagem não é aceito (O39, conferido em 09/12/2026). Mostre essas condições à seguradora antes de contratar.' }],
        objetivos: [{ id: 'coberturas', texto: 'Pesquisar: conferir que a apólice é completa, sem copagamento, sem carência, sem reembolso e válida por toda a estadia' }, { id: 'cotar', texto: 'Pesquisar: cotar seguradoras (pode adiantar)' }, { id: 'contratar', texto: 'Contratar e guardar a apólice (depois da admissão)', gate: 'admissao' }],
        riscoAntecipar: 'Contratar o seguro antes da admissão: se você não for admitido(a), ou mudar de mestrado ou de datas, pode perder o valor pago. Muitas apólices não devolvem o dinheiro depois de emitidas.',
        dependencias: ['5.3'], prioridade: 'media', tempoEstimado: '2 h', duracaoMin: 60, documentos: ['seguro'], fontes: ['O44', 'O6', 'O7', 'O39'], tag: 'verificado', criterio: 'Seguro contratado.',
      },
      {
        id: '5.6', titulo: 'Preparar documentação complementar', resumo: 'Atestado médico, antecedentes, apostilamento e traduções, conforme o caso.', objetivo: 'Complementares no formato exigido.',
        porque: 'Antecedentes criminais: exigidos para adultos quando a estadia passa de seis meses (a lista do consulado fala em mais de 180 dias), emitidos pelos países onde você morou nos últimos cinco anos. Atestado médico: exigido em todo pedido feito pelo consulado, sem limite de duração; só não é pedido quando a autorização é solicitada já na Espanha (Missão 5.10). O consulado pede os documentos estrangeiros apostilados e traduzidos para o espanhol (Ministerio de Inclusión; lista do consulado).',
        comoExecutar: [
          { titulo: 'Pesquisar agora, emitir depois', texto: 'Antecedentes e atestado médico costumam ser aceitos só se forem recentes. Pesquise agora como pedir, quanto custa e quanto tempo leva; emita, apostile e traduza depois da admissão, perto da cita no consulado.' },
          { titulo: 'Apostila e tradução', texto: GUIA_TRADUCAO },
        ],
        objetivos: [{ id: 'limites', texto: 'Pesquisar: confirmar no meu consulado o limite de duração para antecedentes e o prazo de validade aceito' }, { id: 'antecedentes', texto: 'Emitir os antecedentes criminais, se a estadia passar desse limite (depois da admissão)', gate: 'admissao' }, { id: 'atestado', texto: 'Emitir o atestado médico com o texto pedido pelo consulado (depois da admissão)', gate: 'admissao' }, { id: 'apostila', texto: 'Apostilar o original e depois traduzir (depois da admissão)', gate: 'admissao' }],
        riscoAntecipar: 'Emitir e apostilar antes da admissão: antecedentes e atestado têm validade curta e podem vencer antes da cita no consulado. Aí você paga duas vezes (emissão, apostila e tradução).',
        dependencias: ['5.3'], prioridade: 'media', tempoEstimado: '1–3 semanas', duracaoMin: 60, documentos: ['antecedentes', 'atestado', 'traducoes'], fontes: ['O6', 'O7', 'O41', 'O18', 'O24'], tag: 'verificado', validadeDocs: ['antecedentes', 'atestado'],
        aguardavel: true, criterio: 'Aplicabilidade confirmada no consulado e documentos preparados quando exigidos.',
      },
      {
        id: '5.7', rota: 'consulado', titulo: 'Solicitar o visto', resumo: 'Agendamento, documentação, comparecimento e taxas.', objetivo: 'Pedido de visto apresentado.',
        porque: 'A regra geral exige apresentar o pedido com pelo menos dois meses de antecedência do início dos estudos; exceções precisam ser confirmadas oficialmente. O prazo de análise também pode aumentar se pedirem documentos ou entrevista.',
        comoExecutar: [{ titulo: 'Prazo calculado', texto: 'O campo "Prazo" mostra o limite: início das aulas menos 2 meses (O6; O41). Pedido depois disso só com causa justificada, que o consulado avalia.' }, { titulo: 'Caminho alternativo', texto: 'Existe um caminho oficial para pedir a autorização já estando na Espanha, sem passar pelo consulado. Ele tem prazos próprios e riscos: veja a Missão 5.10 antes de decidir.' }],
        objetivos: [{ id: 'formulario', texto: 'Preencher o formulário' }, { id: 'agendar', texto: 'Agendar (se o consulado exigir)' }, { id: 'cita', texto: 'Data da cita no consulado', tipo: 'data', campo: 'dataCitaConsular', opcional: true }, { id: 'taxa', texto: 'Pagar a taxa aplicável' }, { id: 'data', texto: 'Data do pedido', tipo: 'data', campo: 'dataPedidoVisto' }],
        // F.10 (viabilidade financeira) virou alerta forte: bolsa pendente ou apoio familiar não travam o pedido.
        dependencias: ['4.7', '5.4', '5.5', '5.6'], alertaFinanceiro: '9.10', alertaVisto: true, requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Admissão registrada' },
        prazo: { tipo: 'relativo', base: 'inicioAulas', meses: -2, fonte: 'O6', rotulo: 'Pedir o visto (até 2 meses antes do início das aulas)' },
        prioridade: 'alta', tempoEstimado: 'Meio dia', duracaoMin: 120, documentos: ['formulario', 'foto-visto', 'passaporte', 'comprovante-residencia-br', 'admissao', 'comprovante-matricula', 'comprovante-pagamento', 'meios', 'seguro', 'antecedentes', 'atestado', 'taxa-visto', 'agendamento-consular'], fontes: ['O6', 'O7', 'O41'], tag: 'verificado', criterio: 'Pedido apresentado no consulado.',
      },
      {
        id: '5.8', rota: 'consulado', titulo: 'Acompanhar meu visto', resumo: 'Registre cada mudança de situação.', objetivo: 'Saber em que pé está o pedido.',
        porque: 'Exigências adicionais costumam ter prazo; registre para não perder. Regra oficial em duas fases: o órgão competente resolve a autorização de estância em até 7 dias depois de o consulado a pedir (sem resposta, entende-se desfavorável) e, se for favorável, o consulado emite o visto em até 1 mês (RD 1155/2024, art. 36.3 e 36.4). No total pode passar de 1 mês desde o pedido: não compre passagem não reembolsável contando com 1 mês.',
        comoExecutar: [{ titulo: 'Prazos calculados', texto: 'Com a data do pedido (Missão 5.7), o campo "Prazo" mostra uma data de referência: pedido mais 7 dias (autorização) mais 1 mês (visto). É uma referência, não uma data garantida: os 7 dias contam de quando o consulado envia o pedido ao órgão competente. Passada essa data sem notícia, pergunte ao consulado; se vier negativa, veja a Missão 5.11. Se pedirem documentos a mais, registre aqui o prazo que deram.' }, { titulo: 'Passagem aérea', texto: 'Compre a passagem só com o visto aprovado, ou escolha tarifa com remarcação ou reembolso. Contar com decisão em 1 mês fechado é arriscado.' }],
        objetivos: [{ id: 'situacao', texto: 'Situação do visto', tipo: 'situacao', campo: 'visto', concluiQuandoNao: ['preparacao', 'apresentada', 'em-analise', 'doc-adicional'] }, { id: 'prazoDoc', texto: 'Prazo que o consulado deu para a documentação adicional (se pedirem)', tipo: 'data', campo: 'prazoDocAdicional', opcional: true }],
        dependencias: ['5.7'], aguardandoSe: { campo: 'visto', valores: ['apresentada', 'em-analise'] },
        atencaoSe: { campo: 'visto', valores: ['doc-adicional'], texto: 'O consulado pediu documentação adicional. Registre o prazo que deram (campo nesta missão) e entregue antes dele.' },
        prazo: [
          { tipo: 'campo', campo: 'prazoDocAdicional', se: { campo: 'visto', valores: ['doc-adicional'] }, rotulo: 'Entregar a documentação adicional ao consulado' },
          { tipo: 'relativo', base: 'dataPedidoVisto', meses: 1, dias: 7, fonte: 'O43', regra: 'Referência: autorização em até 7 dias e visto em até 1 mês depois dela (RD 1155/2024, art. 36.3 e 36.4). Sem notícia até esta data, pergunte ao consulado (O43).', rotulo: 'Referência para a decisão do visto (pedido + 7 dias + 1 mês)' },
        ],
        prioridade: 'alta', tempoEstimado: 'Semanas (análise)', duracaoMin: 15, fontes: ['O7', 'O43'], tag: 'verificado', aguardavel: true, criterio: 'Decisão do visto registrada.',
      },
      {
        id: '5.9', rota: 'consulado', titulo: 'Conferir o visto aprovado', resumo: 'Dados e datas do documento emitido.', objetivo: 'Visto conferido antes de viajar.',
        porque: 'Um erro identificado cedo é bem mais fácil de corrigir. Regra oficial: o visto concedido precisa ser retirado em até 1 mês da notificação; se não for, entende-se que você renunciou a ele e o pedido é arquivado (RD 1155/2024, art. 28.4). Algumas páginas informativas ainda falam em 2 meses: conte com 1 mês, que é o que está no regulamento.',
        objetivos: [{ id: 'notificacao', texto: 'Data em que fui notificado(a) da concessão', tipo: 'data', campo: 'dataNotificacaoVisto' }, { id: 'dados', texto: 'Conferir nome e número do passaporte' }, { id: 'datas', texto: 'Conferir tipo e datas de validade' }],
        requer: { campo: 'visto', valores: ['aprovado'], rotulo: 'Visto aprovado' }, urgenteSe: { campo: 'visto', valores: ['aprovado'] },
        prazo: { tipo: 'relativo', base: 'dataNotificacaoVisto', meses: 1, fonte: 'O43', regra: 'Não retirado no prazo, entende-se que você renunciou ao visto e o pedido é arquivado (RD 1155/2024, art. 28.4; O43).', rotulo: 'Retirar o visto (até 1 mês da notificação)' },
        prioridade: 'alta', tempoEstimado: '15 min', duracaoMin: 15, fontes: ['O7', 'O43'], tag: 'pratica', marco: 'visto-aprovado', criterio: 'Visto conferido.',
      },
      {
        id: '5.10', titulo: 'Escolher onde vou pedir a autorização de estudos', resumo: 'No consulado, antes de viajar, ou já na Espanha.', objetivo: 'Definir o caminho do pedido: a jornada mostra só as etapas dele.',
        porque: 'A regra oficial tem dois caminhos para a autorização de estudos superiores: pedir o visto no consulado antes de viajar, ou pedir a autorização já estando na Espanha em situação regular. Os requisitos de fundo são os mesmos (admissão com matrícula paga, meios econômicos, seguro saúde e antecedentes criminais); mudam o lugar, os prazos e o atestado médico (Ministerio de Inclusión).',
        comoExecutar: [
          { titulo: 'No consulado (padrão)', texto: 'Você pede o visto de estudos no consulado que atende o seu estado, pelo menos dois meses antes do início das aulas, e viaja com o visto aprovado (Missões 5.1 a 5.9). A autorização sai em até 7 dias e o visto em até 1 mês depois dela, por isso o total pode passar de 1 mês; o visto concedido é retirado em até 1 mês da notificação (RD 1155/2024, arts. 36 e 28.4). O atestado médico é exigido.' },
          { titulo: 'Já na Espanha', texto: 'Você entra como turista e pede a autorização na Oficina de Extranjería {deProvincia} (a província onde vai estudar) ou pela sede eletrônica (Mercurio), com pelo menos dois meses de antecedência do fim da sua estadia legal: para quem entra como turista (até 90 dias), nos primeiros 30 dias. A resposta sai em até dois meses; sem resposta, o pedido é considerado negado. O atestado médico não é exigido (Missões 7.10 a 7.12).' },
          { titulo: 'Riscos do pedido na Espanha', texto: 'Se você perder o prazo ou o pedido for negado, terá de sair da Espanha ao fim da estadia de turista. Na fronteira, como turista, podem pedir passagem de volta, reserva de hospedagem e dinheiro para a viagem. Enquanto o pedido é analisado, a sua situação legal fica prorrogada até a resolução (RD 1155/2024, art. 54.3). Sair do espaço Schengen nesse período é outra questão: confirme na Oficina de Extranjería antes de viajar para fora da Espanha.' },
        ],
        objetivos: [{ id: 'regras', texto: 'Ler a orientação oficial dos dois caminhos' }, { id: 'rota', texto: 'Onde vou pedir a autorização (pede confirmação com as datas calculadas)', tipo: 'escolha', campo: 'rotaVisto', opcoes: [['consulado', 'No consulado da Espanha no Brasil (visto, antes de viajar)'], ['espanha', 'Já na Espanha (Oficina de Extranjería, entrando como turista)']] }],
        prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O6', 'O7', 'O38', 'O43'], tag: 'verificado', alertaVisto: true, criterio: 'Caminho do pedido escolhido com base na regra oficial.',
      },
      {
        id: '5.11', rota: 'consulado', titulo: 'Visto negado: próximos passos', resumo: 'Leia os motivos e decida entre recurso e novo pedido.', objetivo: 'Escolher o caminho certo dentro dos prazos de recurso.',
        porque: 'A negativa sempre vem por escrito, com os motivos. Eles mostram o que corrigir, e os prazos de recurso começam a contar no dia seguinte à notificação.',
        comoExecutar: [
          { titulo: 'Leia os motivos', texto: 'A decisão que nega o visto é notificada por escrito e explica os motivos (O7). Compare cada motivo com os documentos que você entregou.' },
          { titulo: 'Recurso ao consulado', texto: 'Recurso de reposição no próprio consulado, em até 1 mês a partir do dia seguinte à notificação da negativa (O7).' },
          { titulo: 'Recurso judicial', texto: 'Recurso contencioso-administrativo no Tribunal Superior de Justiça de Madri, em até 2 meses a partir do dia seguinte à notificação da negativa ou da resposta ao recurso de reposição (O7). Procure orientação jurídica.' },
          { titulo: 'Novo pedido', texto: 'As páginas oficiais consultadas não tratam de um novo pedido depois da negativa. Antes de refazer o dossiê, pergunte ao consulado (e-mail da Missão 5.2) se é possível e se ainda dá tempo para o início das aulas.' },
          { titulo: 'Enquanto isso', texto: 'Não compre passagens nem pague moradia antes de definir o próximo passo. Se o início das aulas puder ser afetado, avise a universidade.' },
        ],
        objetivos: [{ id: 'motivos', texto: 'Ler a notificação e listar os motivos da negativa' }, { id: 'decidir', texto: 'Decidir, dentro dos prazos, entre recurso ao consulado, recurso judicial ou novo pedido' }, { id: 'universidade', texto: 'Avisar a universidade, se o início das aulas puder ser afetado' }],
        regra: { tipo: 'situacao', campo: 'visto', valores: ['indeferido'] }, urgenteSe: { campo: 'visto', valores: ['indeferido'] },
        prioridade: 'alta', tempoEstimado: '1–2 h', duracaoMin: 90, fontes: ['O7'], tag: 'verificado', criterio: 'Próximo passo definido dentro do prazo de recurso.',
      },
    ],
  },
  {
    numero: 6,
    titulo: 'Preparando minha mudança',
    etapa: 'Organização da viagem e moradia',
    banner: '/img/rounds/mudanca.svg',
    icone: 'luggage',
    resumo: 'Moradia ("Meu novo lar"), passagens e documentos de viagem.',
    conclusao: 'Moradia escolhida, viagem planejada e chegada organizada.',
    missoes: [
      {
        id: '6.1', titulo: 'Encontrar moradia', resumo: 'Pesquise e compare no "Meu novo lar", pode começar enquanto o visto é analisado.', objetivo: 'Ter opções comparáveis e checadas contra fraude.',
        porque: 'Pesquisar cedo dá tempo de comparar e evitar golpes. Cadastrar um anúncio não o torna seguro.',
        objetivos: [{ id: 'opcoes', texto: 'Salvar ao menos 2 opções de moradia', tipo: 'auto', regra: 'temMoradias' }, { id: 'comparar', texto: 'Comparar as opções salvas', tipo: 'auto', regra: 'comparouMoradias' }],
        dependencias: ['1.3'], prioridade: 'media', tempoEstimado: '2–4 h', duracaoMin: 90, fontes: ['M'], tag: 'pratica', criterio: 'Opções pesquisadas e checadas.', ferramenta: 'novo-lar',
        acoes: [{ tipo: 'interna', rota: '/novo-lar', rotulo: 'Abrir Meu novo lar' }],
      },
      {
        id: '6.2', titulo: 'Escolher minha moradia', resumo: 'O custo entra automaticamente no planejamento financeiro.', objetivo: 'Moradia escolhida com contrato verificado.',
        porque: 'Só pague depois de verificar anunciante, contrato e condições.',
        comoExecutar: [{ titulo: 'Escolher ≠ pagar', texto: 'Escolher a opção preferida pode ser feito antes. Pagar caução, reserva ou aluguel só depois do visto aprovado (no pedido feito já na Espanha: depois da admissão e da matrícula). Se o anúncio exigir pagamento antes disso, o risco é seu: a missão pede confirmação.' }],
        objetivos: [{ id: 'escolhida', texto: 'Registrar a opção escolhida (pode adiantar)', tipo: 'auto', regra: 'moradiaEscolhida' }, { id: 'contrato', texto: 'Conferir contrato, valor total e caução antes de pagar (pode adiantar)', tipo: 'auto', regra: 'contratoConferido' }, { id: 'pagar', texto: 'Pagar caução ou reserva e guardar o recibo com você (depois do visto aprovado)', gate: 'visto' }],
        riscoAntecipar: 'Pagar caução ou aluguel antes do visto aprovado: se o visto for negado ou atrasar, a caução e a reserva costumam não ser devolvidas.',
        dependencias: ['6.1', '4.3'], urgenteSe: { campo: 'visto', valores: ['aprovado'] },
        prioridade: 'media', tempoEstimado: '1–2 semanas', duracaoMin: 60, fontes: ['M'], tag: 'pratica', criterio: 'Moradia escolhida e contrato verificado.', ferramenta: 'novo-lar',
      },
      {
        id: '6.3', titulo: 'Comprar passagens', resumo: 'Compare rotas com o custo total, no momento certo.', objetivo: 'Passagem comprada com risco financeiro controlado.',
        porque: 'Comprar antes do visto aprovado é risco. Compare o custo total, incluindo bagagem e trecho terrestre.',
        objetivos: [{ id: 'cotacoes', texto: 'Pesquisar: registrar cotações de ao menos 2 rotas', tipo: 'auto', regra: 'temCotacoes' }, { id: 'escolher', texto: 'Pesquisar: escolher a rota', tipo: 'auto', regra: 'rotaEscolhida' }, { id: 'comprar', texto: 'Comprar e registrar a passagem (depois do visto aprovado)', tipo: 'auto', regra: 'passagemComprada', gate: 'visto' }],
        riscoAntecipar: 'Comprar a passagem antes do visto aprovado: se o visto for negado ou atrasar, tarifa não reembolsável vira prejuízo, e remarcar costuma custar caro.',
        dependencias: ['1.3'], urgenteSe: { campo: 'visto', valores: ['aprovado'] },
        atencaoSe: { campo: 'visto', valores: ['indeferido'], texto: 'Seu visto foi indeferido: não compre passagens antes de definir os próximos passos com o consulado.' },
        prioridade: 'media', tempoEstimado: '1–2 h', duracaoMin: 60, fontes: ['M'], tag: 'pratica', criterio: 'Passagem comprada (de preferência após o visto aprovado ou com tarifa flexível).', ferramenta: 'viagem',
        acoes: [{ tipo: 'interna', rota: '/viagem', rotulo: 'Planejar viagem' }],
      },
      {
        id: '6.4', titulo: 'Preparar documentos de viagem', resumo: 'Documentos essenciais e arquivos digitais.', objetivo: 'Pasta de viagem completa.',
        porque: 'Na chegada podem pedir comprovantes de matrícula, meios e moradia.',
        comoExecutar: [{ titulo: 'Pedido feito na Espanha (Missão 5.10)', texto: 'Você entra como turista, sem visto: leve passagem de volta, comprovante de hospedagem e de meios, que a fronteira pode pedir, e os documentos do pedido de autorização (antecedentes já apostilados e traduzidos).' }],
        objetivos: [{ id: 'originais', texto: 'Passaporte (com visto, se pediu pelo consulado), admissão, seguro, meios, moradia e diploma original apostilado na bagagem de mão' }, { id: 'digitais', texto: 'Cópias digitais acessíveis offline' }],
        dependencias: ['5.9'], prioridade: 'media', tempoEstimado: '1 h', duracaoMin: 60, fontes: ['M'], tag: 'pratica', criterio: 'Pasta de viagem completa.',
      },
      {
        id: '6.5', titulo: 'Organizar minha chegada', resumo: 'Aeroportos, conexões, transporte e endereço inicial.', objetivo: 'Chegada planejada do aeroporto até a moradia.',
        porque: 'Chegar cansado sem saber o caminho é a receita de gastos e estresse desnecessários.',
        objetivos: [{ id: 'chegada', texto: 'Registrar aeroportos, conexões e transporte', tipo: 'auto', regra: 'chegadaRegistrada' }, { id: 'data', texto: 'Data prevista de chegada', tipo: 'data', campo: 'dataChegadaPrevista' }],
        dependencias: ['6.3'], prioridade: 'media', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['M'], tag: 'pratica', criterio: 'Chegada planejada.', ferramenta: 'viagem',
      },
      {
        id: '6.6', titulo: 'Verificar minha situação na Receita Federal', resumo: 'Saída definitiva do Brasil, se você ficar mais de 12 meses fora.', objetivo: 'Saber se precisa comunicar a saída definitiva e entregar a declaração de saída.',
        porque: 'Pela Receita Federal, quem sai do Brasil em caráter definitivo, ou fica fora em caráter temporário por mais de 12 meses seguidos, passa a ser não residente para o imposto de renda. Nesse caso é obrigatório enviar a Comunicação de Saída Definitiva do País (até o último dia de fevereiro do ano seguinte) e entregar a Declaração de Saída Definitiva do País, no prazo da declaração anual. A comunicação não substitui a declaração.',
        comoExecutar: [
          { titulo: 'Quando conta', texto: 'Em saída temporária, você passa a ser não residente no dia seguinte ao fim de 12 meses seguidos fora do Brasil. Um mestrado de um ano com volta logo depois pode não chegar a esse limite; um de dois anos, ou ficar na Espanha depois do curso, costuma chegar.' },
          { titulo: 'Dúvidas', texto: 'A situação fiscal depende do seu caso (renda, bens e vínculos no Brasil). Confira as orientações oficiais da Receita e, se precisar, consulte um contador.' },
        ],
        objetivos: [{ id: 'regra', texto: 'Ler a orientação oficial da Receita sobre residente e não residente' }, { id: 'situacao', texto: 'Confirmar se vou ficar mais de 12 meses seguidos fora do Brasil' }, { id: 'prazos', texto: 'Se for o caso, anotar os prazos da comunicação e da declaração de saída' }],
        dependencias: ['4.3'], condicional: true, condicaoTexto: 'Somente se você sair do Brasil em definitivo ou ficar mais de 12 meses seguidos fora.', prioridade: 'baixa', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O33', 'O34'], tag: 'verificado', criterio: 'Situação fiscal na saída do Brasil verificada.',
      },
    ],
  },
  {
    numero: 7,
    titulo: 'Cheguei à Espanha',
    etapa: 'Chegada e adaptação à Espanha',
    banner: '/img/rounds/chegada.svg',
    icone: 'pin',
    resumo: 'Os primeiros dias no destino, com guia da cidade.',
    conclusao: 'Primeiros procedimentos realizados.',
    missoes: [
      { id: '7.1', titulo: 'Chegar à moradia', resumo: 'Registre a data de entrada: ela inicia prazos legais.', objetivo: 'Entrada registrada.', porque: 'Prazos como o da TIE contam a partir da entrada na Espanha.',
        objetivos: [{ id: 'data', texto: 'Data de entrada na Espanha', tipo: 'data', campo: 'dataEntrada' }, { id: 'embarque', texto: 'Guardar o cartão de embarque' }],
        dependencias: ['5.9'], prioridade: 'alta', tempoEstimado: '-', duracaoMin: 15, fontes: ['O6'], tag: 'verificado', marco: 'chegou', criterio: 'Data de entrada registrada.', ferramenta: 'guia-cidade' },
      { id: '7.2', titulo: 'Conferir documentos e condições da habitação', resumo: 'Contrato, estado do imóvel e inventário.', objetivo: 'Moradia conferida no primeiro dia.', porque: 'Registrar o estado do imóvel protege sua caução.',
        objetivos: [{ id: 'contrato', texto: 'Conferir o contrato com o que foi combinado' }, { id: 'fotos', texto: 'Fotografar o estado do imóvel' }], dependencias: ['7.1'], prioridade: 'media', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['M'], tag: 'pratica', criterio: 'Moradia conferida.' },
      { id: '7.3', titulo: 'Localizar a universidade', resumo: 'Faculdade, secretaria e serviço internacional.', objetivo: 'Saber chegar e com quem falar.', porque: 'Alguns trâmites só são liberados após a apresentação.',
        comoExecutar: [{ titulo: 'Entregar os originais', texto: 'A matrícula só deixa de ser provisória depois que a universidade confere os documentos (O2 art. 16). Na UGR: agende a cita no CIGES e entregue no Servicio de Másteres, entre outubro e novembro, o diploma original com Apostila da Haia e cópia, a certificação de nível equivalente e de acesso à pós-graduação, e o documento de identidade. Documento em português não precisa de tradução juramentada na UGR (O37). Em outra universidade andaluza, o lugar, o prazo e a lista podem ser diferentes: siga as instruções da sua universidade.' }],
        objetivos: [{ id: 'local', texto: 'Localizar a faculdade e a secretaria' }, { id: 'apresentar', texto: 'Apresentar-me na secretaria/serviço internacional' }, { id: 'originais', texto: 'Entregar os originais (diploma apostilado e cópia) para a universidade conferir a matrícula' }], dependencias: ['7.1'], prioridade: 'alta', tempoEstimado: '2 h', duracaoMin: 90, fontes: ['O37', 'O2', 'M'], tag: 'pratica', criterio: 'Apresentação feita e originais entregues.', ferramenta: 'guia-cidade' },
      { id: '7.4', titulo: 'Ativar os acessos acadêmicos', resumo: 'E-mail institucional, plataformas e cartão universitário.', objetivo: 'Acessos acadêmicos ativos.', porque: 'Comunicações do mestrado chegam pelos canais institucionais.',
        objetivos: [{ id: 'email', texto: 'Ativar o e-mail institucional' }, { id: 'cartao', texto: 'Obter o cartão universitário' }], dependencias: ['7.3'], prioridade: 'media', tempoEstimado: '1 h', duracaoMin: 60, fontes: ['M'], tag: 'pratica', criterio: 'Acessos ativos.' },
      { id: '7.5', titulo: 'Conferir horários, disciplinas e início das aulas', resumo: 'Calendário acadêmico do mestrado.', objetivo: 'Calendário acadêmico organizado.', porque: 'Evita perder a primeira semana de aulas ou prazos internos.',
        objetivos: [{ id: 'horarios', texto: 'Conferir horários e disciplinas' }, { id: 'agenda', texto: 'Registrar compromissos na Agenda' }], dependencias: ['7.4'], prioridade: 'media', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['M'], tag: 'pratica', criterio: 'Calendário acadêmico conferido.' },
      { id: '7.6', titulo: 'Organizar telefone e conectividade', resumo: 'Número local e internet.', objetivo: 'Comunicação local resolvida.', porque: 'Muitos trâmites pedem número de telefone local.',
        objetivos: [{ id: 'chip', texto: 'Ativar um chip local' }], dependencias: ['7.1'], prioridade: 'media', tempoEstimado: '1 h', duracaoMin: 60, fontes: ['M'], tag: 'pratica', criterio: 'Chip ativo.', ferramenta: 'guia-cidade' },
      { id: '7.7', titulo: 'Organizar meios de pagamento e banco', resumo: 'Conta e cartões para o dia a dia.', objetivo: 'Finanças locais organizadas.', porque: 'Pagar aluguel e serviços com conta local costuma ser mais simples.',
        objetivos: [{ id: 'banco', texto: 'Abrir conta bancária (se necessário)' }, { id: 'cartao', texto: 'Definir meios de pagamento' }], dependencias: ['7.1'], prioridade: 'baixa', tempoEstimado: '1 dia', duracaoMin: 90, fontes: ['M'], tag: 'pratica', criterio: 'Meios de pagamento definidos.' },
      { id: '7.8', titulo: 'Conhecer as opções de transporte', resumo: 'Passes e tarifas de estudante.', objetivo: 'Deslocamento diário resolvido.', porque: 'Passes de estudante costumam reduzir o custo mensal.',
        objetivos: [{ id: 'cartao', texto: 'Obter o cartão/passe de transporte' }], dependencias: ['7.1'], prioridade: 'baixa', tempoEstimado: '1 h', duracaoMin: 45, fontes: ['M'], tag: 'pratica', criterio: 'Transporte resolvido.', ferramenta: 'guia-cidade' },
      { id: '7.9', titulo: 'Verificar procedimentos locais de registro', resumo: 'Empadronamiento e outros registros aplicáveis.', objetivo: 'Registros locais em dia.', porque: 'É uma obrigação legal: toda pessoa que vive na Espanha deve se inscrever no Padrón do município onde reside habitualmente (Lei 7/1985, art. 15). O empadronamiento também é pedido em vários trâmites locais e costuma ser pedido na cita da TIE (Rodada 8). A forma de pedir (cita prévia, documentos) é definida por cada ayuntamiento: confira na sede eletrônica da sua cidade.',
        comoExecutar: [{ titulo: 'Sem moradia definitiva', texto: 'Não é preciso esperar a moradia definitiva. Quem está num alojamento temporário pode se empadronar no endereço onde vive, com o documento que o ayuntamiento aceitar (por exemplo, contrato temporário ou autorização de quem mora no imóvel). Os documentos aceitos variam: confira na sede eletrônica do ayuntamiento antes de ir. Quando mudar, atualize o endereço no Padrón.' }],
        objetivos: [{ id: 'agendar', texto: 'Agendar o empadronamiento no ayuntamiento (endereço temporário ou definitivo)' }, { id: 'comprovante', texto: 'Guardar o certificado de empadronamiento (leve à cita da TIE)' }], dependencias: ['7.1'], documentos: ['empadronamiento'], prioridade: 'media', tempoEstimado: '1–2 semanas (agenda)', duracaoMin: 60, fontes: ['O32', 'M'], tag: 'verificado', aguardavel: true, criterio: 'Registro local feito.' },
      { id: '7.10', rota: 'espanha', titulo: 'Preparar o pedido de autorização de estudos', resumo: 'Documentos do pedido feito já na Espanha.', objetivo: 'Dossiê do pedido completo antes do prazo.',
        porque: 'O pedido precisa ser apresentado com pelo menos dois meses de antecedência do fim da sua estadia legal. Para quem entrou como turista (até 90 dias), isso significa nos primeiros 30 dias depois da entrada: o prazo abaixo é uma estimativa conservadora contada da data de entrada (Missão 7.1). Confira a sua situação (Ministerio de Inclusión).',
        comoExecutar: [
          { titulo: 'Documentos', texto: 'Formulário EX-00; passaporte com pelo menos um ano de validade (cópias e original); admissão e pagamento da matrícula; meios econômicos para a estadia e para o retorno; seguro saúde de seguradora autorizada na Espanha; antecedentes criminais (estadia acima de seis meses), com apostila e tradução juramentada; comprovante da taxa. O atestado médico não é exigido (Ministerio de Inclusión).' },
          { titulo: 'Estadia regular', texto: 'Guarde o carimbo de entrada no passaporte e o cartão de embarque: eles mostram a data de entrada.' },
        ],
        objetivos: [{ id: 'ex00', texto: 'Preencher o formulário EX-00' }, { id: 'documentos', texto: 'Reunir os documentos, com apostila e tradução quando exigidas' }, { id: 'taxa', texto: 'Pagar a taxa e guardar o comprovante' }],
        dependencias: ['7.1'], requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Admissão registrada' }, prioridade: 'alta', tempoEstimado: '1–2 semanas', duracaoMin: 90, documentos: ['admissao', 'meios', 'seguro', 'antecedentes'], fontes: ['O6'], tag: 'verificado',
        prazo: { tipo: 'relativo', base: 'dataEntrada', dias: 28, fonte: 'O6', rotulo: 'Pedir a autorização de estudos (estimativa para quem entrou como turista)' }, criterio: 'Dossiê do pedido pronto.' },
      { id: '7.11', rota: 'espanha', titulo: 'Apresentar o pedido de autorização de estudos', resumo: 'Na Oficina de Extranjería {deProvincia} ou pela sede eletrônica (Mercurio).', objetivo: 'Pedido apresentado dentro do prazo.',
        porque: 'O pedido é apresentado pessoalmente na Oficina de Extranjería da província onde você vai estudar ou pela sede eletrônica (Mercurio). Guarde o comprovante de apresentação: ele mostra que você pediu dentro do prazo (Ministerio de Inclusión).',
        comoExecutar: [
          { titulo: 'Presencial', texto: 'Na Oficina de Extranjería {deProvincia}, com cita previa. Procure a vaga logo depois de chegar: as vagas costumam ser disputadas.' },
          { titulo: 'Pela internet', texto: 'Pela sede eletrônica (Mercurio). Confira na sede os meios de identificação eletrônica aceitos antes de contar com este canal.' },
        ],
        objetivos: [{ id: 'apresentar', texto: 'Apresentar o pedido e guardar o comprovante' }, { id: 'data', texto: 'Data do pedido', tipo: 'data', campo: 'dataPedidoAutorizacao' }, { id: 'situacao', texto: 'Situação do pedido', tipo: 'situacao', campo: 'visto', concluiQuandoNao: ['preparacao'] }],
        dependencias: ['7.10'], requer: { campo: 'adjudicacao', valores: ADMITIDO, rotulo: 'Admissão registrada' }, prioridade: 'alta', tempoEstimado: 'Meio dia', duracaoMin: 120, fontes: ['O6', 'O20'], tag: 'verificado',
        prazo: { tipo: 'relativo', base: 'dataEntrada', dias: 28, fonte: 'O6', rotulo: 'Pedir a autorização de estudos (estimativa para quem entrou como turista)' }, criterio: 'Pedido apresentado.' },
      { id: '7.12', rota: 'espanha', titulo: 'Acompanhar a resolução do pedido', resumo: 'Resposta em até dois meses.', objetivo: 'Decisão registrada.',
        porque: 'A administração tem até dois meses, contados do dia seguinte ao pedido, para resolver; sem resposta nesse prazo, o pedido é considerado negado (silêncio negativo) (Ministerio de Inclusión).',
        comoExecutar: [
          { titulo: 'Concedida', texto: 'Guarde a resolução: ela vai junto no pedido da TIE (Rodada 8). Confira nela o prazo para pedir a TIE e registre-o no campo "Prazo" da Missão 8.2.' },
          { titulo: 'Documentos pedidos ou negada', texto: 'Responda a pedidos de documentação no prazo indicado. Se for negada, leia na resolução os recursos possíveis e os prazos, e confirme a sua situação com a Oficina de Extranjería.' },
        ],
        objetivos: [{ id: 'situacao', texto: 'Situação do pedido', tipo: 'situacao', campo: 'visto', concluiQuandoNao: ['preparacao', 'apresentada', 'em-analise', 'doc-adicional'] }, { id: 'resolucao', texto: 'Data em que fui notificado(a) da resolução', tipo: 'data', campo: 'dataResolucaoAutorizacao' }, { id: 'prazoDoc', texto: 'Prazo que a Oficina de Extranjería deu para a documentação adicional (se pedirem)', tipo: 'data', campo: 'prazoDocAdicional', opcional: true }],
        dependencias: ['7.11'], aguardandoSe: { campo: 'visto', valores: ['apresentada', 'em-analise'] },
        atencaoSe: { campo: 'visto', valores: ['doc-adicional'], texto: 'A Oficina de Extranjería pediu documentação adicional. Confira o prazo e o que foi solicitado.' },
        prioridade: 'alta', tempoEstimado: 'Até 2 meses (análise)', duracaoMin: 15, fontes: ['O6'], tag: 'verificado', aguardavel: true,
        prazo: [
          { tipo: 'campo', campo: 'prazoDocAdicional', se: { campo: 'visto', valores: ['doc-adicional'] }, rotulo: 'Entregar a documentação adicional à Oficina de Extranjería' },
          { tipo: 'relativo', base: 'dataPedidoAutorizacao', meses: 2, fonte: 'O6', rotulo: 'Prazo máximo da resolução (depois, silêncio negativo)' },
        ], criterio: 'Decisão do pedido registrada.' },
    ],
  },
  {
    numero: 8,
    titulo: 'Regularizando minha estadia',
    etapa: 'Regularização e documentação pós-chegada',
    banner: '/img/rounds/regularizacao.svg',
    icone: 'shield',
    resumo: 'TIE e obrigações administrativas, só quando aplicáveis.',
    conclusao: 'Estadia regularizada.',
    missoes: (() => {
      const tie = { tipo: 'perfil', campo: 'duracaoMeses', maiorQue: 6, senao: 'nao-aplicavel' };
      const base = { regra: tie, fontes: ['O6'], tag: 'verificado' };
      return [
        { id: '8.1', titulo: 'Verificar se existe obrigação de solicitar a TIE', resumo: 'Depende da duração da autorização.', objetivo: 'Saber se a TIE se aplica.', porque: 'Para estada por estudos superior a seis meses, a orientação oficial prevê solicitar a TIE pessoalmente, em até um mês após a entrada, na Comisaría de Policía do seu lugar de residência. A autorização dura o tempo total dos estudos (vale de um mês antes até quinze dias depois do fim do curso); se passar de um ano, é preciso apresentar a matrícula de cada novo curso para mantê-la (Ministerio de Inclusión). Se você pediu a autorização já na Espanha, a TIE vem depois da resolução: confira nela o prazo.',
          objetivos: [{ id: 'duracao', texto: 'Confirmar a duração da minha autorização' }, { id: 'orientacao', texto: 'Ler a orientação oficial' }], dependencias: ['5.9', '7.12'], prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 20, criterio: 'Obrigação confirmada.', ...base },
        { id: '8.2', titulo: 'Identificar o prazo aplicável', resumo: 'Até 1 mês após a entrada (estada > 6 meses); pedido feito na Espanha: o prazo da resolução.', objetivo: 'Prazo da TIE calculado.', porque: 'Com visto do consulado, o prazo conta da entrada na Espanha. Se você pediu a autorização já na Espanha, registre no campo "Prazo" o prazo indicado na resolução.',
          objetivos: [{ id: 'entrada', texto: 'Data de entrada registrada (Missão 7.1)', tipo: 'auto', regra: 'temEntrada' }], dependencias: ['8.1'], prioridade: 'alta', tempoEstimado: '5 min', duracaoMin: 10,
          prazo: { tipo: 'relativo', base: 'dataEntrada', meses: 1, fonte: 'O6', rotulo: 'Solicitar a TIE (até 1 mês após a entrada)', rotaEspanha: { tipo: 'usuario', rotulo: 'Solicitar a TIE (prazo indicado na resolução)' } }, criterio: 'Prazo calculado.', ...base },
        { id: '8.3', titulo: 'Consultar o procedimento de agendamento', resumo: 'Cita previa.', objetivo: 'Saber como agendar.', porque: 'As vagas costumam ser disputadas e o prazo é de 1 mês desde a entrada (O6; O41).',
          comoExecutar: [{ titulo: 'Onde', texto: 'Pessoalmente, na Oficina de Extranjeros ou na Comisaría de Policía do lugar onde você mora, com cita previa (O42; O20). Procure a cita logo depois de chegar.' }],
          objetivos: [{ id: 'procedimento', texto: 'Consultar o procedimento oficial de cita previa' }, { id: 'agendar', texto: 'Agendar o atendimento' }], dependencias: ['8.2'], prioridade: 'alta', tempoEstimado: '1 h', duracaoMin: 45,
          prazo: { tipo: 'relativo', base: 'dataEntrada', meses: 1, fonte: 'O6', rotulo: 'Solicitar a TIE (até 1 mês após a entrada)', rotaEspanha: { tipo: 'usuario', rotulo: 'Solicitar a TIE (prazo indicado na resolução)' } }, criterio: 'Atendimento agendado.', ...base },
        { id: '8.4', titulo: 'Preparar formulários e documentação', resumo: 'Formulário EX-17, taxa paga e documentos da cita.', objetivo: 'Documentação da TIE pronta.', porque: 'Documentação incompleta pode exigir nova cita, e o prazo de 1 mês continua correndo.',
          comoExecutar: [
            { titulo: 'O que a Policía Nacional lista (conferido em 15/12/2026)', texto: 'Para a "Tarjeta de estudiantes para extranjeros inicial": formulário EX-17 preenchido e o comprovante de pagamento da taxa modelo 790 código 012 (O42).' },
            { titulo: 'O que costuma ser pedido na cita (confirme a da sua província)', texto: 'Passaporte com o visto (e cópia), uma foto recente tamanho documento, a resolução da autorização se você pediu já na Espanha, e o certificado de empadronamiento (Missão 7.9). A página oficial não lista esses itens: confira a lista da sua cita na sede de cita previa (O20) antes de ir.' },
          ],
          objetivos: [{ id: 'formulario', texto: 'Preencher o formulário EX-17' }, { id: 'documentos', texto: 'Separar passaporte com visto, foto, empadronamiento e os demais documentos pedidos na cita' }], dependencias: ['8.3'], prioridade: 'alta', tempoEstimado: '1 h', duracaoMin: 60, documentos: ['passaporte', 'empadronamiento'], criterio: 'Documentação pronta.', ...base, fontes: ['O42', 'O20', 'O6'] },
        { id: '8.5', titulo: 'Pagar a taxa da TIE', resumo: 'Modelo 790 código 012: 16,08 € na primeira concessão.', objetivo: 'Taxa conferida e paga.', porque: 'Sem o comprovante da taxa o atendimento pode não seguir.',
          comoExecutar: [{ titulo: 'Valor e onde pagar', texto: 'A tabela de taxas da Policía Nacional, conferida em 15/12/2026, traz 16,08 € para a TIE da primeira concessão de autorização de estância (O42). Gere o impresso 790-012 na sede da Polícia e pague em banco (não precisa ter conta). Taxas mudam: confira o valor no dia de pagar.' }],
          objetivos: [{ id: 'conferir', texto: 'Conferir o valor na tabela oficial da Policía Nacional' }, { id: 'pagar', texto: 'Pagar e guardar o comprovante' }], dependencias: ['8.3'], prioridade: 'media', tempoEstimado: '30 min', duracaoMin: 30, criterio: 'Taxa paga.', ...base, fontes: ['O42', 'O6'] },
        { id: '8.6', titulo: 'Comparecer ao atendimento', resumo: 'Com documentos e comprovantes.', objetivo: 'Atendimento realizado.', porque: 'É o passo presencial da TIE.',
          objetivos: [{ id: 'comparecer', texto: 'Comparecer ao atendimento' }, { id: 'resguardo', texto: 'Guardar o comprovante do atendimento' }], dependencias: ['8.4', '8.5'], prioridade: 'alta', tempoEstimado: 'Meio dia', duracaoMin: 180, criterio: 'Atendimento realizado.', ...base },
        { id: '8.7', titulo: 'Acompanhar a emissão', resumo: 'Aguarde a emissão do cartão.', objetivo: 'Saber quando retirar.', porque: 'A emissão depende da administração.',
          objetivos: [{ id: 'acompanhar', texto: 'Acompanhar o aviso de emissão' }], dependencias: ['8.6'], prioridade: 'media', tempoEstimado: 'Semanas', duracaoMin: 15, aguardavel: true, criterio: 'Emissão confirmada.', ...base },
        { id: '8.8', titulo: 'Retirar o documento', resumo: 'Quando aplicável.', objetivo: 'TIE em mãos.', porque: 'A TIE é o seu documento de identidade de estrangeiro na Espanha.',
          objetivos: [{ id: 'retirar', texto: 'Retirar o cartão' }], dependencias: ['8.7'], prioridade: 'media', tempoEstimado: '2 h', duracaoMin: 120, marco: 'estadia-regularizada', criterio: 'TIE retirada.', ...base },
      ];
    })(),
  },
  {
    numero: 9,
    transversal: true,
    sigla: 'F',
    titulo: 'Como vou financiar meus estudos?',
    etapa: 'Trilha transversal · começa na Rodada 1 e segue até o visto',
    banner: '/img/rounds/financiamento.svg',
    icone: 'euro',
    resumo: 'Simulador, comprovação do visto, recursos próprios, apoio familiar, bolsas e alternativas.',
    conclusao: 'Plano financeiro viável revisado antes do pedido de visto.',
    missoes: [
      { id: '9.1', titulo: 'Calcular orçamento inicial', resumo: 'Orçamento real da mudança.', objetivo: 'Saber quanto a jornada provavelmente custará.', porque: 'O orçamento real e a exigência do visto não são o mesmo valor.',
        objetivos: [{ id: 'custos', texto: 'Calcular meus custos no planejamento financeiro', tipo: 'auto', regra: 'temCustos' }], prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 45, fontes: ['M'], tag: 'estimativa', criterio: 'Orçamento calculado.', ferramenta: 'financeiro' },
      { id: '9.2', titulo: 'Conferir a exigência financeira do visto', resumo: 'Referência: 100% do IPREM mensal × meses de estadia.', objetivo: 'Entender o mínimo a comprovar.', porque: 'A referência geral é 100% do IPREM mensal para o estudante; valor e documentos aceitos devem ser confirmados no consulado.',
        objetivos: [{ id: 'regra', texto: 'Ver a regra e o valor do ano no planejamento financeiro' }, { id: 'consulado', texto: 'Confirmar deduções e condições com o consulado' }], prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 20, fontes: ['O6', 'O7'], tag: 'verificado', criterio: 'Exigência conferida.', ferramenta: 'financeiro' },
      { id: '9.3', titulo: 'Identificar recursos disponíveis', resumo: 'Poupança, renda, apoio familiar e bolsas.', objetivo: 'Recursos registrados com status.', porque: 'Só recursos confirmados devem ser contados como disponíveis.',
        objetivos: [{ id: 'recursos', texto: 'Registrar meus recursos (mesmo que seja zero)', tipo: 'auto', regra: 'temRecursosInformados' }], prioridade: 'alta', tempoEstimado: '20 min', duracaoMin: 20, fontes: ['M'], tag: 'estimativa', criterio: 'Recursos registrados.', ferramenta: 'financeiro' },
      { id: '9.4', titulo: 'Pesquisar bolsas', resumo: 'Onde procurar: exemplos sem edital nem prazo confirmados.', objetivo: 'Encontrar bolsas compatíveis com seu perfil.', porque: 'A busca precisa começar antes da aprovação: editais têm prazos próprios. A lista da Estuvia traz exemplos de onde procurar, sem edital, prazo ou elegibilidade confirmados, e nenhum garante bolsa para o seu mestrado. A ajuda de viagem da AUIP não cobre matrícula nem manutenção de um mestrado completo.',
        objetivos: [{ id: 'buscar', texto: 'Consultar o buscador de bolsas' }, { id: 'salvar', texto: 'Salvar ao menos uma oportunidade (ou registrar que nenhuma se aplica)', tipo: 'auto', regra: 'temBolsas' }], prioridade: 'alta', tempoEstimado: '1–2 h', duracaoMin: 90, fontes: ['O12', 'O13', 'O14'], tag: 'pendente', criterio: 'Bolsas pesquisadas.', ferramenta: 'bolsas' },
      { id: '9.5', titulo: 'Verificar elegibilidade para bolsas', resumo: 'Nacionalidade, formação, programa e prazos.', objetivo: 'Saber em quais bolsas você pode concorrer.', porque: 'Nenhuma bolsa cobre automaticamente o mestrado escolhido.',
        objetivos: [{ id: 'edital', texto: 'Ler o edital oficial de cada bolsa salva' }, { id: 'elegivel', texto: 'Registrar elegibilidade e prazo de cada uma' }], dependencias: ['9.4'], prioridade: 'media', tempoEstimado: '1 h', duracaoMin: 60, fontes: ['O12', 'O13'], tag: 'pendente', condicional: true, condicaoTexto: 'Somente se houver bolsas salvas.', criterio: 'Elegibilidade conferida.', ferramenta: 'bolsas' },
      { id: '9.6', titulo: 'Preparar candidatura à bolsa', resumo: 'Documentos e formulários do edital.', objetivo: 'Candidatura à bolsa pronta e enviada.', porque: 'Editais costumam ter documentos e prazos diferentes dos do DUA.',
        objetivos: [{ id: 'docs', texto: 'Reunir os documentos do edital' }, { id: 'enviada', texto: 'Candidatura a ao menos uma bolsa enviada', tipo: 'auto', regra: 'bolsaEnviada' }], dependencias: ['9.5'], prioridade: 'media', tempoEstimado: '3–6 h', duracaoMin: 120, fontes: ['O12', 'O13'], tag: 'pendente', condicional: true, condicaoTexto: 'Somente se você for elegível a alguma bolsa.', criterio: 'Candidatura enviada.', ferramenta: 'bolsas' },
      { id: '9.7', titulo: 'Acompanhar resultado da bolsa', resumo: 'Registre a decisão: ela atualiza o seu planejamento financeiro.', objetivo: 'Resultado registrado.', porque: 'Uma bolsa concedida entra nos recursos conforme a cobertura confirmada.',
        objetivos: [{ id: 'resultado', texto: 'Resultado registrado (concedida ou negada)', tipo: 'auto', regra: 'bolsaDecidida' }], dependencias: ['9.6'], prioridade: 'media', tempoEstimado: 'Semanas', duracaoMin: 15, fontes: ['O12', 'O13'], tag: 'pendente', aguardavel: true, condicional: true, condicaoTexto: 'Somente se você se candidatou a alguma bolsa.', criterio: 'Resultado registrado.', ferramenta: 'bolsas' },
      { id: '9.8', titulo: 'Organizar documentação do financiamento', resumo: 'Extratos, declarações de apoio, carta de bolsa.', objetivo: 'Comprovantes financeiros organizados.', porque: 'Apoio familiar e outras fontes exigem documentação do apoiador e da origem dos recursos, conforme o consulado.',
        comoExecutar: [{ titulo: 'Consulado em São Paulo (SP, PR, MS)', texto: 'Declaração de Imposto de Renda, holerites dos últimos 3 meses e extratos bancários dos últimos 3 meses assinados e carimbados pelo banco; carta do banco não é aceita (O39, conferido em 09/12/2026). Referência: 100% do IPREM, €600/mês em 2026 (€7.200 por ano).' }],
        objetivos: [{ id: 'proprios', texto: 'Comprovantes dos recursos próprios', espelho: { missao: '5.4', objetivo: 'reunir' } }, { id: 'apoio', texto: 'Documentação do apoiador (se houver apoio familiar)' }, { id: 'bolsa', texto: 'Carta de concessão (se houver bolsa)' }], dependencias: ['9.3'], prioridade: 'media', tempoEstimado: '1–2 semanas', duracaoMin: 60, documentos: ['meios', 'apoio-familiar'], fontes: ['O6', 'O7', 'O39'], tag: 'pendente', criterio: 'Documentação organizada.' },
      { id: '9.9', titulo: 'Confirmar comprovantes aceitos pelo consulado', resumo: 'Formatos e fontes de recursos aceitos.', objetivo: 'Saber o que o seu consulado aceita.', porque: 'Não presuma que qualquer declaração de apoio será aceita.',
        objetivos: [{ id: 'confirmar', texto: 'Confirmar com o consulado (site oficial ou e-mail: Missão 5.2)', espelho: { missao: '5.4', objetivo: 'aceitos' } }], dependencias: ['9.8'], prioridade: 'media', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O7', 'O11'], tag: 'pendente', criterio: 'Comprovantes aceitos confirmados.' },
      { id: '9.10', titulo: 'Revisar a viabilidade financeira', resumo: 'Antes de solicitar o visto (alerta forte, não trava o pedido).', objetivo: 'Plano financeiro viável ou alternativas definidas.', porque: 'Se faltar dinheiro, é melhor descobrir antes do pedido, e escolher um caminho: bolsa, apoio, outro destino, outro período ou plano de economia. O simulador trabalha com estimativas: bolsa pendente ou apoio familiar podem ficar como estão, sem forçar os números. Esta missão não impede o pedido de visto (Missão 5.7), mas o consulado exige os meios econômicos de verdade.',
        objetivos: [{ id: 'viavel', texto: 'Recursos confirmados cobrem a exigência do visto e o orçamento', tipo: 'auto', regra: 'planoViavel' }, { id: 'revisar', texto: 'Revisar o plano com o assistente ou por conta própria' }], dependencias: ['9.1', '9.2', '9.3'], prioridade: 'alta', tempoEstimado: '30 min', duracaoMin: 30, fontes: ['O6'], tag: 'estimativa', criterio: 'Viabilidade confirmada.', ferramenta: 'financeiro' },
    ],
  },
];

export const MILESTONES = [
  { id: 'primeira-candidatura', titulo: 'Primeira candidatura enviada!', icone: 'send' },
  { id: 'vaga-conquistada', titulo: 'Vaga universitária conquistada!', icone: 'flag' },
  { id: 'matricula-concluida', titulo: 'Matrícula concluída!', icone: 'cap' },
  { id: 'visto-aprovado', titulo: 'Visto aprovado!', icone: 'passport' },
  { id: 'chegou', titulo: 'Você chegou ao seu destino!', icone: 'pin' },
  { id: 'estadia-regularizada', titulo: 'Estadia regularizada!', icone: 'shield' },
];

/** @returns {Mission[]} */
export const allMissions = () => ROUNDS.flatMap((r) => r.missoes.map((m) => ({ ...m, rodada: r.numero })));
/** @returns {Mission|null} */
export const missionById = (id) => allMissions().find((m) => m.id === id) || null;
export const roundOf = (id) => ROUNDS.find((r) => r.missoes.some((m) => m.id === id));
// Rótulo exibido: missões da trilha transversal aparecem como "F.3".
export const missionLabel = (id) => {
  const r = roundOf(id);
  return r?.sigla ? `${r.sigla}.${id.split('.')[1]}` : id;
};
