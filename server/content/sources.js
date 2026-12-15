// Fontes oficiais rastreáveis (RN-09). Toda regra exibida aponta para uma destas fontes.
// revisadoEm = data em que a fonte foi conferida pela equipe editorial.

export const SOURCES = [
  {
    id: 'M',
    orgao: 'Idealizador do projeto',
    titulo: 'Roteiro: Como se inscrever em um Mestrado na Universidad de Granada (UGR)',
    url: null,
    revisadoEm: '2026-10-24',
    tipo: 'manual-base',
  },
  {
    id: 'O1',
    orgao: 'Junta de Andalucía (BOJA)',
    titulo: 'Procedimento DUA 2026/27, fase 1, título estrangeiro',
    // Art. 4 (documentos; sem escala vale a mínima aprovatória) e art. 7 (fórmula da nota média) conferidos em 12/11/2026.
    url: 'https://www.juntadeandalucia.es/boja/2025/245/50',
    revisadoEm: '2026-11-12',
    tipo: 'oficial',
  },
  {
    id: 'O2',
    orgao: 'Junta de Andalucía (BOJA)',
    titulo: 'Procedimento geral DUA 2026/27',
    url: 'https://www.juntadeandalucia.es/boja/2026/84/46',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O3',
    orgao: 'Distrito Único Andaluz',
    titulo: 'Requisitos e fases do procedimento',
    url: 'https://www.juntadeandalucia.es/economiaconocimientoempresasyuniversidad/sguit/mo_requisitos_procedimiento.php',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O4',
    orgao: 'Universidad de Granada',
    // Catálogo geral (todas as áreas): antes apontava para a página de Engenharia e Arquitetura e aparecia
    // para alunos de qualquer área. Lido pelo coletor do Radar (fonte ugr-catalogo) em 30/11/2026.
    titulo: 'Catálogo de másteres oficiais',
    url: 'https://masteres.ugr.es/informacion/titulaciones',
    revisadoEm: '2026-11-30',
    tipo: 'oficial',
  },
  {
    id: 'O5',
    orgao: 'Distrito Único Andaluz',
    titulo: 'Portal de másteres',
    url: 'https://www.juntadeandalucia.es/economiaconocimientoempresasyuniversidad/sguit/?q=masteres',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O6',
    orgao: 'Ministerio de Inclusión, Seguridad Social y Migraciones',
    titulo: 'Estancia por estudios / TIE (Hoja informativa 1, base RD 1155/2024)',
    url: 'https://inclusion.gob.es/web/migraciones/w/estancia-por-estudios',
    // 14/11/2026: requisitos, documentos, prazos do visto (pedido 2 meses antes, resolução em 1 mês, retirada em
    // 2 meses), TIE em 1 mês, prorrogação (2 meses antes / 3 depois) e regra "custo dos estudos não conta" conferidos.
    // 15/12/2026: reconferido para os prazos calculados (5.7 a 5.9, silêncio negativo, 1 mês para a TIE) e o pedido
    // já na Espanha (2 meses antes do início dos estudos salvo causa justificada; resolução em 2 meses).
    // 15/12/2026 (correções de conteúdo do piloto): esta página (atualização de novembro de 2025) ainda diz "deberá ser
    // recogido en el plazo de dos meses" e "plazo máximo para notificar la resolución es de un mes". O regulamento em vigor
    // diz 1 mês para retirar (art. 28.4) e 7 dias + 1 mês para decidir (art. 36.3 e 36.4): a plataforma segue o BOE (O43).
    revisadoEm: '2026-12-15',
    tipo: 'oficial',
  },
  {
    id: 'O7',
    orgao: 'Consulado da Espanha em Salvador',
    titulo: 'Visto nacional de estudos',
    url: 'https://www.exteriores.gob.es/Consulados/salvadordebahia/es/ServiciosConsulares/Paginas/index.aspx?scca=Visados&scco=Brasil&scd=250&scs=Visados+Nacionales+-+Visado+de+estudios',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O8',
    orgao: 'Junta de Andalucía',
    titulo: 'Portal do Distrito Único Andaluz (Acceso a la Universidad)',
    // O link curto informado pelo idealizador (https://lajunta.es/portaldua) foi conferido em
    // 28/10/2026: responde HTTP 307 (redirecionamento TEMPORÁRIO) para esta página oficial, cujo
    // título é "Distrito Único Andaluz". Usamos o endereço de destino, não o encurtador.
    url: 'https://www.juntadeandalucia.es/economiaconocimientoempresasyuniversidad/sguit',
    linkCurto: 'https://lajunta.es/portaldua',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O9',
    orgao: 'Universidad de Granada',
    titulo: 'Diretório oficial de pessoal da UGR',
    url: 'https://directorio.ugr.es/',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O10',
    orgao: 'Universidad de Granada',
    titulo: 'Portal de másteres da UGR',
    url: 'https://masteres.ugr.es/',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O11',
    orgao: 'Consulado Geral da Espanha em Salvador da Bahia',
    titulo: 'Site oficial do consulado',
    url: 'https://www.exteriores.gob.es/Consulados/salvadordebahia',
    // Endereço, telefone e e-mail de vistos conferidos em 28/10/2026 e de novo em 17/11/2026 na página oficial
    // "Horario, localización y contacto" (exteriores.gob.es).
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O12',
    orgao: 'AUIP: Asociación Universitaria Iberoamericana de Postgrado',
    titulo: 'Programas de bolsas da AUIP (mobilidade entre universidades andaluzas e iberoamericanas)',
    url: 'https://auip.org/',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O13',
    orgao: 'Fundación Carolina',
    titulo: 'Bolsas de pós-graduação da Fundación Carolina',
    url: 'https://www.fundacioncarolina.es/',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O14',
    orgao: 'Comissão Europeia (EACEA)',
    titulo: 'Catálogo de mestrados Erasmus Mundus',
    url: 'https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  // Custo de vida: só o que tem fonte institucional. As páginas não trazem data de atualização.
  {
    id: 'O15',
    orgao: 'Universidad de Granada',
    titulo: 'Living in Granada, custos aproximados (quarto em apartamento compartilhado: €200–300/mês)',
    url: 'https://www.ugr.es/en/study/living-in-granada',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O16',
    orgao: 'Universidad de Granada: Vicerrectorado de Internacionalización',
    titulo: 'Accommodation, quarto em apartamento compartilhado: €300–350/mês; contas geralmente à parte',
    url: 'https://internacional.ugr.es/en/students/ugr-services/acommodation',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  {
    id: 'O17',
    orgao: 'INE: Instituto Nacional de Estadística',
    titulo: 'Encuesta de Presupuestos Familiares 2025 (gasto médio por pessoa: €14.066/ano; alimentos e bebidas não alcoólicas: 16,0%)',
    url: 'https://ine.es/dyngs/Prensa/EPF2025.htm',
    revisadoEm: '2026-11-17',
    tipo: 'oficial',
  },
  // ---------- Carteira de documentos (links conferidos em 27/10/2026) ----------
  { id: 'O18', orgao: 'Conselho Nacional de Justiça (CNJ)', titulo: 'Apostila da Haia, o que é e onde providenciar', url: 'https://www.cnj.jus.br/poder-judiciario/relacoes-internacionais/apostila-da-haia/', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O19', orgao: 'Policía Nacional (Espanha)', titulo: 'Sede eletrônica, trâmites de documentação de estrangeiros (TIE)', url: 'https://sede.policia.gob.es/', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O20', orgao: 'Governo da Espanha: Administración Electrónica', titulo: 'Cita previa para trâmites de estrangeiros (ICP)', url: 'https://icp.administracionelectronica.gob.es/icpplus/index.html', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O21', orgao: 'Ministerio de Asuntos Exteriores (Espanha)', titulo: 'Portal oficial, consulados e serviços consulares', url: 'https://www.exteriores.gob.es/', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O22', orgao: 'Governo Federal (gov.br): Polícia Federal', titulo: 'Emitir certidão de antecedentes criminais', url: 'https://www.gov.br/pt-br/servicos/emitir-certidao-de-antecedentes-criminais', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O23', orgao: 'Governo Federal (gov.br): Polícia Federal', titulo: 'Obter passaporte comum para brasileiro', url: 'https://www.gov.br/pt-br/servicos/obter-passaporte-comum-para-brasileiro', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O24', orgao: 'Ministerio de Asuntos Exteriores (Espanha)', titulo: 'Tradutores e intérpretes juramentados (traductores jurados)', url: 'https://www.exteriores.gob.es/es/ServiciosAlCiudadano/Paginas/Traductores-Interpretes-Jurados.aspx', revisadoEm: '2026-12-15', tipo: 'oficial' }, // 15/12/2026: tradução de tradutor jurado nomeado pelo MAEC tem "carácter oficial" perante órgãos espanhóis (Lei 2/2014, DA 16ª).
  { id: 'O25', orgao: 'Seguridad Social (Espanha)', titulo: 'Portal da Seguridad Social, número de afiliação (NUSS)', url: 'https://www.seg-social.es/', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O26', orgao: 'Receita Federal (gov.br)', titulo: 'Meu CPF', url: 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-cpf', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O27', orgao: 'Ministério da Saúde (gov.br)', titulo: 'Vacinação', url: 'https://www.gov.br/saude/pt-br/vacinacao', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O28', orgao: 'Ministerio de Inclusión, Seguridad Social y Migraciones', titulo: 'Guía para estudiantes extranjeros: meios econômicos e IPREM', url: 'https://www.inclusion.gob.es/documents/410169/6828741/Gu%C3%ADa%2BEstudiantes.pdf/b6a0c88d-c689-6ce4-9888-6f198b32f513?t=1752143214552', revisadoEm: '2026-11-09', tipo: 'oficial' },
  { id: 'O29', orgao: 'Boletín Oficial del Estado', titulo: 'Real Decreto-ley 3/2026 (revalorização de pensões): o preâmbulo cita a prorrogação da Lei 31/2022, que fixa o IPREM', url: 'https://www.boe.es/eli/es/rdl/2026/02/03/3', revisadoEm: '2026-11-09', tipo: 'oficial' },
  // A ficha de cada máster é coletada pelo Radar (fonte "dua-fichas"); esta é a entrada geral do catálogo.
  { id: 'O30', orgao: 'Junta de Andalucía: Distrito Único Andaluz', titulo: 'Ficha do máster no DUA: critérios de seleção, requisitos e titulações de acesso', url: 'https://www.juntadeandalucia.es/economiaconocimientoempresasyuniversidad/sguit/?q=masteres&d=mo_catalogo_top.php', revisadoEm: '2026-11-12', tipo: 'oficial' },
  // Conferida em 14/11/2026: substitui o procedimento antigo da ANECA; gratuito; não vale para estudos feitos na Espanha.
  { id: 'O31', orgao: 'Ministerio de Ciencia, Innovación y Universidades', titulo: 'Declaración de equivalencia de la nota media (DENM) de estudios realizados en centros extranjeros', url: 'https://www.ciencia.gob.es/Universidades/NotaMedia.html', revisadoEm: '2026-11-14', tipo: 'oficial' },
  // Conferida em 14/11/2026: art. 15 ("Toda persona que viva en España está obligada a inscribirse en el Padrón del
  // municipio en el que resida habitualmente"). O procedimento (cita, documentos) é de cada ayuntamiento.
  { id: 'O32', orgao: 'Boletín Oficial del Estado', titulo: 'Ley 7/1985, de Bases del Régimen Local, art. 15 (obrigação de inscrição no Padrón municipal)', url: 'https://www.boe.es/buscar/act.php?id=BOE-A-1985-5392#a15', revisadoEm: '2026-11-14', tipo: 'oficial' },
  // 16/11/2026: obrigação (saída definitiva ou mais de 12 meses fora), prazo da comunicação e relação com a DSDP conferidos.
  { id: 'O33', orgao: 'Receita Federal (gov.br)', titulo: 'Comunicação e Declaração de Saída Definitiva do País', url: 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/dsdp', revisadoEm: '2026-11-16', tipo: 'oficial' },
  { id: 'O34', orgao: 'Receita Federal (gov.br)', titulo: 'Residente e não residente', url: 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/preenchimento/dsdp/nao-residente', revisadoEm: '2026-11-16', tipo: 'oficial' },
  // Conferida em 17/11/2026: art. 57 (trabalho automático e compatível com os estudos superiores, até 30 h semanais,
  // limitado à comunidade autônoma da autorização; estágios curriculares cobertos).
  { id: 'O35', orgao: 'Boletín Oficial del Estado', titulo: 'Real Decreto 1155/2024 (Reglamento de Extranjería), art. 57: trabalho de quem tem autorização de estudos', url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2024-24099', revisadoEm: '2026-11-17', tipo: 'oficial' },
  { id: 'O37', orgao: 'Universidad de Granada: Escuela Internacional de Posgrado', titulo: 'Formalización de la matrícula de máster (Automatrícula, carta de pago e documentação de títulos estrangeiros)', url: 'https://escuelaposgrado.ugr.es/masteres-oficiales/futuros-estudiantes/matricula/formalizacion-matricula', revisadoEm: '2026-11-23', tipo: 'oficial' },
  { id: 'O36', orgao: 'Universidad Pablo de Olavide: Relaciones Internacionales', titulo: 'Alojamiento, quarto em apartamento compartilhado em Sevilla: €300–400/mês', url: 'https://www.upo.es/intl/alojamiento', revisadoEm: '2026-11-19', tipo: 'oficial' },
  // Conferida em 09/12/2026 (lista de correções do piloto): art. 54.3 permite pedir a estância por estudos superiores
  // já na Espanha, em situação regular (ex.: turista), pelo menos 2 meses antes do fim da estadia legal. Em vigor desde 20/05/2025.
  { id: 'O38', orgao: 'Boletín Oficial del Estado', titulo: 'Real Decreto 1155/2024 (Reglamento de Extranjería), art. 54.3: pedido da estância por estudos já na Espanha', url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2024-24099', revisadoEm: '2026-12-09', tipo: 'oficial' },
  // Detalhes do Consulado em São Paulo (seguro, meios, passaporte, RG/RNE) da lista de correções do piloto, conferidos
  // por João em 09/12/2026. 15/12/2026: a página própria do visto de estudos de São Paulo é scd=263 (entrega na Rua Canadá
  // 424). Ela lista os requisitos gerais (O41) e diz "resolverá el visado ... en el plazo máximo de un mes" depois da
  // autorização favorável; os detalhes extras (20 horas presenciais, importe, seguro desde o voo) não aparecem nela.
  { id: 'O39', orgao: 'Consulado Geral da Espanha em São Paulo', titulo: 'Visto nacional de estudos: requisitos do Consulado em São Paulo', url: 'https://www.exteriores.gob.es/Consulados/saopaulo/es/ServiciosConsulares/Paginas/index.aspx?scca=Visados&scco=Brasil&scd=263&scs=Visados+Nacionales+-+Visado+de+estudios', revisadoEm: '2026-12-15', tipo: 'oficial' },
  // Conferida em 15/12/2026: curso 2027/2028, Fase 1 com datas (13 a 29/01/2027; título pago até 29/01; avaliação até 15/02;
  // listas em 19/02, 12/03 e 06/04 com prazos de 19 a 23/02, 12 a 16/03 e 6 a 8/04). Fases 2 e 3: "Pendiente de publicación".
  { id: 'O40', orgao: 'Junta de Andalucía: Distrito Único Andaluz', titulo: 'Calendário de pré-inscrição em másteres, curso 2027/28 (Fase 1 publicada; Fases 2 e 3 pendentes)', url: 'https://www.juntadeandalucia.es/economiaconocimientoempresasyuniversidad/sguit/mo_calendario.php', revisadoEm: '2026-12-15', tipo: 'oficial' },
  // Conferida em 15/12/2026 nas páginas do visto de estudos de Salvador, São Paulo, Rio de Janeiro, Porto Alegre e da Seção
  // Consular de Brasília: o texto da lista documental é idêntico nas cinco (prova de admissão E de pagamento da matrícula,
  // 100% do IPREM, seguro de entidade autorizada na Espanha, antecedentes acima de 180 dias, atestado médico, passaporte com
  // validade mínima de 1 ano, 2 páginas em branco e emitido há no máximo 10 anos, prova de residência na demarcação,
  // documentos estrangeiros legalizados ou apostilados e traduzidos, pedido 2 meses antes, resolução em até 1 mês, TIE em 1 mês).
  { id: 'O41', orgao: 'Ministerio de Asuntos Exteriores: consulados da Espanha no Brasil', titulo: 'Visado nacional de estudios: lista documental (igual nos 5 consulados do Brasil)', url: 'https://www.exteriores.gob.es/Consulados/portoalegre/es/ServiciosConsulares/Paginas/index.aspx?scca=Visados&scco=Brasil&scd=227&scs=Visados+Nacionales+-+Visado+de+estudios', revisadoEm: '2026-12-15', tipo: 'oficial' },
  // Conferida em 15/12/2026: "Tarjeta de estudiantes para extranjeros inicial o renovación": formulário EX-17 + justificante da
  // taxa 790 código 012, apresentados na Oficina de Extranjeros ou na Comisaría do lugar de domicílio. Página de taxas:
  // TIE da primeira concessão de autorização de estância = 16,08 €.
  // Conferida em 15/12/2026 no texto consolidado (última atualização publicada em 22/09/2026):
  // art. 28.4: "Notificada la concesión del visado, la persona solicitante deberá recogerlo en el plazo máximo de un mes
  // desde la notificación"; não recolhido, renúncia e arquivo. Art. 36.3: autorização de estância em até 7 dias desde a
  // comunicação do consulado (silêncio desfavorável). Art. 36.4: visto emitido em até 1 mês se a autorização for favorável.
  // Art. 52.2: tempo completo = matrícula em pelo menos 90% dos créditos. Art. 54.3: o pedido feito na Espanha prorroga a
  // situação legal até a resolução.
  { id: 'O43', orgao: 'Boletín Oficial del Estado', titulo: 'Real Decreto 1155/2024 (Reglamento de Extranjería): arts. 28.4 (retirar o visto em 1 mês), 36.3 e 36.4 (decisão em 7 dias + 1 mês), 52.2 (tempo completo, 90% dos créditos) e 54.3', url: 'https://www.boe.es/buscar/act.php?id=BOE-A-2024-24099', revisadoEm: '2026-12-15', tipo: 'oficial' },
  // Conferida em 15/12/2026 (PDF "Criterios interpretativos: autorizaciones de estancia por estudios...", atualização de
  // 07/08/2025): seguradora inscrita na DGSFP (autorizada a operar na Espanha), seguro "de tipo completo" com prestações
  // semelhantes às do Sistema Nacional de Saúde, "exento de copagos, reembolsos y periodos de carencia"; se houver limite
  // de cobertura, não inferior a 30.000 €; contrato vigente durante todo o período de autorização.
  { id: 'O44', orgao: 'Ministerio de Inclusión: Secretaría de Estado de Migraciones', titulo: 'Critérios interpretativos da estância por estudos (seguro de saúde: completo, sem copagamento, sem carência, sem reembolso, mínimo de 30.000 € se houver limite)', url: 'https://inclusion.gob.es/documents/d/migraciones/criterios-interpretativos', revisadoEm: '2026-12-15', tipo: 'oficial' },
  { id: 'O42', orgao: 'Policía Nacional (Espanha)', titulo: 'TIE de estudante (EX-17) e taxa 790-012 (primeira concessão: 16,08 €)', url: 'https://sede.policia.gob.es/portalCiudadano/_es/tramites_extranjeria_tramite_tarjetaestudiantesextranjeros_inicial_renovacion.php', urlTaxas: 'https://sede.policia.gob.es/portalCiudadano/_es/tramites_extranjeria_tasas.php', revisadoEm: '2026-12-15', tipo: 'oficial' },
];

export const sourceById = (id) => SOURCES.find((s) => s.id === id) || null;

// Etiquetas obrigatórias de conteúdo (seção 2.3 do documento de visão).
export const TAGS = {
  verificado: { label: 'Fonte oficial verificada', tone: 'ok' },
  pratica: { label: 'Orientação prática', tone: 'info' },
  estimativa: { label: 'Estimativa', tone: 'warn' },
  pendente: { label: 'Pendente de confirmação', tone: 'pending' },
};
