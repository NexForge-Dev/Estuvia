// Motor da jornada: regras de negócio puras (sem Express, sem DOM).
// Entrada: definições (content/rounds.js) + dados do estudante. Saída: estado calculado.
// O progresso nunca é armazenado como número: é recalculado a partir dos fatos
// (objetivos marcados, missões concluídas, dados declarados e decisões externas registradas).

import { ROUNDS, MILESTONES, SITUACAO, ADMITIDO, missionById, missionLabel, JOURNEY_TEMPLATE } from './content/rounds.js';
import { applicationProcess } from './application-process.js';
import { programById, universityById } from './content/catalog.js';
import { DOCUMENTS, DOC_STATUS_LABEL } from './content/documents.js';
import { sourceById } from './content/sources.js';
import { consulateForState, consulateResult, CONSULATE_LIST_URL } from './content/places.js';
import { computeFinance } from './finance-engine.js';
import { ROUND_UNLOCK, PARALLEL_TRACKS, trackOf, EVIDENCE, PRIOR_STAGES, situacaoRank, complexityOf, riskOf, REQUIREMENTS } from './content/progression.js';
import { todayMadrid, daysBetween, parseAcademicYear } from './radar/dates.js';
import { mergeOfficialCalendar, deadlinesFromCalendar, confirmationRounds, PRIMEIRA_LISTA_REFERENCIA, DUA_OFFICIAL } from './content/dua-calendar.js';
import { profileGrade, usesGrade, fmtNota } from '../public/js/data/grade.js';
import { matchDegree } from '../public/js/data/degree.js';
import { isCalendarDate } from './routes/validators.js';

export const STATUS = {
  bloqueada: 'Bloqueada',
  disponivel: 'Disponível',
  'em-andamento': 'Em andamento',
  aguardando: 'Aguardando terceiros',
  atencao: 'Atenção necessária',
  concluida: 'Concluída',
  'nao-aplicavel': 'Não aplicável',
  ignorada: 'Ignorada (opcional)',
};
// Códigos estáveis (contrato com integrações e auditoria).
export const STATUS_CODE = {
  bloqueada: 'LOCKED', disponivel: 'AVAILABLE', 'em-andamento': 'IN_PROGRESS', aguardando: 'WAITING_EXTERNAL',
  atencao: 'NEEDS_ATTENTION', concluida: 'COMPLETED', 'nao-aplicavel': 'NOT_APPLICABLE', ignorada: 'SKIPPED',
};
const RESOLVED = new Set(['concluida', 'nao-aplicavel', 'ignorada']);

export const PRIORITY_LABEL = { critica: 'Crítica', alta: 'Alta', media: 'Normal', baixa: 'Baixa' };
const LANG_LEVELS = ['nenhum', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'nativo'];
const ATTENTION_DAYS = 14;
const CRITICAL_DAYS = 7;
const DAY = 24 * 3600 * 1000;
const addCalendarMonths = (iso, months) => {
  const [year, month, day] = iso.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1, 12));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0, 12)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
};
export const DEFAULT_SITUACAO = { adjudicacao: 'nao-enviada', matricula: 'nao-iniciada', visto: 'preparacao' };

// ---------- Contexto ----------
// Um estudante pode ter várias jornadas (ex.: Brasil → UGR e Brasil → Sevilla).
// Pessoa (perfil, documentos, finanças, moradia, viagem) é compartilhada; destino, progresso,
// situação externa e contatos acadêmicos pertencem a cada jornada.

export function ensureJourney(jr) {
  jr.missions ??= {};
  jr.dados ??= {};
  jr.situacao = { ...DEFAULT_SITUACAO, ...(jr.situacao || {}) };
  jr.contatos ??= [];
  jr.desbloqueios ??= [];
  return jr;
}

// Calendário oficial do procedimento (Radar), registrado em tempo de execução: { windows, events } confirmados.
const calendarProviders = [];
export const registerProcessCalendar = (fn) => { if (!calendarProviders.includes(fn)) calendarProviders.push(fn); };
const cursoOf = (jr) => parseAcademicYear(jr?.anoAcademico)?.rotulo || null;
// Calendário do Radar + fases oficiais já conferidas no conteúdo (content/dua-calendar.js, com fonte e data).
export const calendarFor = (jr, program) => {
  let cal = null;
  for (const fn of calendarProviders) { try { const c = fn(jr, program); if (c && (c.windows.length || c.events.length)) { cal = c; break; } } catch { /* fonte indisponível */ } }
  return mergeOfficialCalendar(cursoOf(jr), cal || { windows: [], events: [] });
};

/** Processo oficial de candidatura do mestrado desta jornada (null sem mestrado definido). */
export function processFor(user, jr, program = programById(jr?.programaId)) {
  if (!program) return null;
  return applicationProcess(program, { calendario: calendarFor(jr, program), profile: user.profile || {}, requisitos: user.requisitos || {}, faseDeclarada: jr?.dados?.faseDua || null, cicloJornada: jr?.anoAcademico || null });
}

export function buildContext(user, jr, now = new Date()) {
  ensureJourney(jr);
  const profile = user.profile || {};
  const program = programById(jr.programaId);
  return {
    now,
    user,
    profile,
    journey: jr,
    program,
    university: program ? universityById(program.universidadeId) : universityById(jr.universidadeId),
    choices: user.choices || [],
    documents: user.documents || {},
    dados: jr.dados,
    missions: jr.missions,
    situacao: jr.situacao,
    // Caminho do pedido de autorização de estudos (Missão 5.10): consulado (padrão) ou já na Espanha.
    rota: jr.dados?.rotaVisto === 'espanha' ? 'espanha' : 'consulado',
    duracaoMeses: Number(jr.duracaoMeses) || program?.duracaoMeses || null,
    get finance() { return (this._fin ??= computeFinance(user, jr, now)); },
    get processo() { if (this._proc === undefined) this._proc = processFor(user, jr, program); return this._proc; },
  };
}

// ---------- Objetivos automáticos (dados verificáveis da própria plataforma) ----------

const docsDone = (ctx, ids) => ids.every((id) => ['pronto', 'enviado', 'nao-se-aplica'].includes(ctx.documents[id]));

const AUTO_RULES = {
  perfilOrigem: (ctx) => Boolean(ctx.profile.nacionalidade && ctx.profile.paisResidencia),
  perfilFormacao: (ctx) => Boolean(ctx.profile.formacao),
  perfilIdioma: (ctx) => Boolean(ctx.profile.espanhol),
  temEstado: (ctx) => Boolean(ctx.profile.estado) || (ctx.profile.paisResidencia && ctx.profile.paisResidencia !== 'Brasil'),
  temProgramaPrincipal: (ctx) => Boolean(ctx.program),
  temAnoAcademico: (ctx) => Boolean(ctx.journey.anoAcademico),
  temOpcoes: (ctx) => ctx.choices.length > 0,
  // Limite oficial da solicitação no DUA (O1 art. 3; O2 art. 14.1).
  opcoesNoLimite: (ctx) => ctx.choices.length > 0 && ctx.choices.length <= 6,
  certificadoAtende: (ctx) => {
    const req = ctx.program?.idioma;
    const cert = ctx.profile.certificadoEspanhol;
    if (!cert || cert === 'nenhum') return false;
    // Ficha sem nível confirmado: não há com o que comparar. O certificado declarado conta, e o alerta da
    // missão continua pedindo a confirmação com a coordenação. Sem isso a 2.5 nunca concluía.
    if (!req?.nivel) return true;
    return LANG_LEVELS.indexOf(ctx.profile.certificadoNivel) >= LANG_LEVELS.indexOf(req.nivel);
  },
  docsCandidaturaProntos: (ctx) => docsDone(ctx, ['passaporte', 'diploma', 'historico']),
  temCustos: (ctx) => ctx.finance.planoIniciado,
  temRecursosInformados: (ctx) => ctx.finance.informouRecursos,
  recursosCobremVisto: (ctx) => ctx.finance.informouRecursos && ctx.finance.deficitVisto === 0,
  planoViavel: (ctx) => ctx.finance.viavel,
  temBolsas: (ctx) => (ctx.user.scholarshipApps || []).length > 0 || Boolean(ctx.user.finance?.nenhumaBolsaAplicavel),
  bolsaEnviada: (ctx) => (ctx.user.scholarshipApps || []).some((a) => ['enviada', 'concedida', 'negada'].includes(a.status)),
  bolsaDecidida: (ctx) => (ctx.user.scholarshipApps || []).some((a) => ['concedida', 'negada'].includes(a.status)),
  temContatoAcademico: (ctx) => ctx.journey.contatos.length > 0,
  contatoEnviado: (ctx) => ctx.journey.contatos.some((c) => c.enviadoEm),
  temMoradias: (ctx) => (ctx.user.housing || []).length >= 2,
  moradiaEscolhida: (ctx) => (ctx.user.housing || []).some((x) => x.status === 'escolhida'),
  comparouMoradias: (ctx) => Boolean(ctx.user.housingSearch?.comparadoEm),
  contratoConferido: (ctx) => (ctx.user.housing || []).some((x) => x.status === 'escolhida' && ['contrato', 'pagamento', 'caucao'].every((k) => x.checklist?.[k])),
  temCotacoes: (ctx) => (ctx.user.travel?.opcoes || []).length >= 2,
  rotaEscolhida: (ctx) => (ctx.user.travel?.opcoes || []).some((o) => o.escolhida),
  passagemComprada: (ctx) => (ctx.user.travel?.opcoes || []).some((o) => o.comprada),
  chegadaRegistrada: (ctx) => Boolean(ctx.user.travel?.chegada?.aeroporto),
  temEntrada: (ctx) => Boolean(ctx.dados.dataEntrada),
};

// Dica que diz o que falta, quando o motivo é calculável (a 9.10 ficava pendente sem explicar).
function autoHint(regra, ctx, feito) {
  if (regra !== 'planoViavel' || feito) return AUTO_HINTS[regra];
  const f = ctx.finance;
  const faltas = [];
  if (!f.planoIniciado) faltas.push('calcular os custos no simulador');
  if (!f.informouRecursos) faltas.push('registrar quanto você já tem');
  const semValor = f.itens.filter((i) => i.valorEur === null).map((i) => i.label);
  if (semValor.length) faltas.push(`dar valor a ${semValor.length === 1 ? 'este custo' : `estes ${semValor.length} custos`}: ${semValor.join(', ')}`);
  if (f.informouRecursos && f.deficitVisto > 0) faltas.push(`cobrir ≈ € ${Math.round(f.deficitVisto).toLocaleString('pt-BR')} da exigência do visto`);
  if (f.informouRecursos && f.deficitOrcamento > 0) faltas.push(`cobrir ≈ € ${Math.round(f.deficitOrcamento).toLocaleString('pt-BR')} do orçamento`);
  return faltas.length ? `Para concluir, falta: ${faltas.join('; ')}.` : AUTO_HINTS[regra];
}

const AUTO_HINTS = {
  perfilOrigem: 'Preenchido a partir do seu perfil.',
  perfilFormacao: 'Preenchido a partir do seu perfil.',
  perfilIdioma: 'Preenchido a partir do seu perfil.',
  temEstado: 'Preenchido a partir do seu perfil.',
  temProgramaPrincipal: 'Marcado quando a jornada tem um mestrado definido.',
  temAnoAcademico: 'Marcado quando a jornada tem o ano acadêmico definido.',
  temOpcoes: 'Marcado quando há programas em "Minhas opções".',
  opcoesNoLimite: 'Marcado quando "Minhas opções" tem de 1 a 6 mestrados: a solicitação no DUA aceita no máximo 6.',
  certificadoAtende: 'Marcado quando o certificado declarado no perfil atinge o nível exigido (declaração sua, não validação oficial). Se a ficha não informa o nível, vale o certificado declarado: confirme com a coordenação.',
  docsCandidaturaProntos: 'Marcado quando passaporte, diploma e histórico estão "Pronto", "Enviado" ou "Não se aplica" na área de documentos.',
  temCustos: 'Marcado quando você começa o planejamento financeiro ("Calcular meus custos") ou informa algum custo.',
  temRecursosInformados: 'Marcado quando você registra seus recursos no simulador.',
  recursosCobremVisto: 'Calculado pelo simulador: recursos confirmados × exigência estimada do visto.',
  planoViavel: 'Calculado pelo simulador: recursos confirmados cobrem a exigência do visto e o orçamento, com todos os custos preenchidos.',
  temBolsas: 'Marcado quando você salva uma bolsa no buscador (ou registra que nenhuma se aplica).',
  bolsaEnviada: 'Marcado quando uma candidatura a bolsa está como "enviada".',
  bolsaDecidida: 'Marcado quando você registra o resultado de uma bolsa.',
  temContatoAcademico: 'Marcado quando você registra um contato encontrado em fonte oficial.',
  contatoEnviado: 'Marcado quando você registra que enviou a mensagem.',
  temMoradias: 'Marcado quando há 2 ou mais opções no "Meu novo lar".',
  moradiaEscolhida: 'Marcado quando uma opção do "Meu novo lar" está como escolhida.',
  comparouMoradias: 'Marcado quando você compara opções em "Comparar opções" no Meu novo lar.',
  contratoConferido: 'Marcado quando, na moradia escolhida, você confirma contrato, valor total e caução em "Conferir antes de pagar".',
  temCotacoes: 'Marcado quando há 2 ou mais rotas cotadas no planejamento de viagem.',
  rotaEscolhida: 'Marcado quando você escolhe uma rota.',
  passagemComprada: 'Marcado quando você registra em "Minha viagem" que a passagem foi comprada.',
  chegadaRegistrada: 'Marcado quando você registra o aeroporto de chegada.',
  temEntrada: 'Marcado quando a data de entrada é registrada na Missão 7.1.',
};

// Onde o estudante resolve um objetivo automático (o guia mostra um único botão para lá).
const AUTO_ROUTE = {
  perfilOrigem: ['/perfil', 'Completar meu perfil'], perfilFormacao: ['/perfil', 'Completar meu perfil'], perfilIdioma: ['/perfil', 'Informar meu espanhol'], temEstado: ['/perfil', 'Informar meu estado'],
  temProgramaPrincipal: ['/mestrados', 'Escolher meu mestrado'], temOpcoes: ['/mestrados', 'Adicionar às minhas opções'], opcoesNoLimite: ['/mestrados', 'Revisar minhas opções'], certificadoAtende: ['/perfil', 'Informar meu certificado'],
  docsCandidaturaProntos: ['/documentos', 'Atualizar meus documentos'], temCustos: ['/financiamento', 'Calcular meus custos'],
  temRecursosInformados: ['/financiamento#recursos', 'Registrar meus recursos'], recursosCobremVisto: ['/financiamento#recursos', 'Ver meus recursos'], planoViavel: ['/financiamento', 'Revisar meu plano'],
  temBolsas: ['/financiamento#bolsas', 'Procurar bolsas'], bolsaEnviada: ['/financiamento#bolsas', 'Atualizar minha bolsa'], bolsaDecidida: ['/financiamento#bolsas', 'Registrar o resultado'],
  temMoradias: ['/novo-lar', 'Adicionar moradias'], moradiaEscolhida: ['/novo-lar', 'Escolher minha moradia'], comparouMoradias: ['/novo-lar', 'Comparar opções'], contratoConferido: ['/novo-lar', 'Conferir antes de pagar'],
  temCotacoes: ['/viagem', 'Comparar rotas'], rotaEscolhida: ['/viagem', 'Escolher minha rota'], passagemComprada: ['/viagem', 'Registrar a compra'], chegadaRegistrada: ['/viagem', 'Registrar minha chegada'],
};

function objectiveDone(obj, ctx, mp) {
  if (obj.tipo === 'auto') return Boolean(AUTO_RULES[obj.regra]?.(ctx));
  if (obj.tipo === 'data' || obj.tipo === 'texto' || obj.tipo === 'escolha') return Boolean(ctx.dados[obj.campo]);
  if (obj.tipo === 'situacao') return !obj.concluiQuandoNao.includes(ctx.situacao[obj.campo]);
  if (obj.dispensadoSe) return true;
  // Mesmo fato visto de duas missões (ex.: F.9 "comprovantes aceitos" e 5.4 "confirmar com o consulado"): marcar num lado vale no outro.
  if (obj.espelho) {
    const outra = ctx.missions[obj.espelho.missao];
    if (obj.espelho.objetivo ? outra?.objetivos?.[obj.espelho.objetivo] : outra?.concluidaEm) return true;
  }
  return Boolean(mp.objetivos?.[obj.id]);
}

// ---------- Travas de compromisso (pesquisar ≠ contratar, pagar ou emitir) ----------
// Pesquisar e cotar pode ser adiantado; contratar seguro, emitir antecedentes e atestado, comprar passagem e pagar
// moradia só depois da admissão (ou do visto aprovado). Quem quiser arriscar registra uma confirmação de risco na missão.
export const GATES = {
  admissao: {
    ok: (ctx) => ADMITIDO.includes(ctx.situacao.adjudicacao),
    texto: 'Só depois da admissão registrada. Antes disso, você pode pagar por algo que não vai usar, e documentos com validade curta (antecedentes, atestado) podem vencer antes do pedido do visto.',
  },
  visto: {
    // Pedido feito já na Espanha (5.10): entra como turista, sem visto. A passagem e a moradia dependem da admissão e da matrícula.
    ok: (ctx) => ctx.rota === 'espanha'
      ? ADMITIDO.includes(ctx.situacao.adjudicacao) && ['vaga-confirmada', 'matriculado'].includes(ctx.situacao.matricula)
      : ctx.situacao.visto === 'aprovado',
    texto: 'Só depois do visto aprovado (no pedido feito já na Espanha: depois da admissão e da matrícula). Se o visto for negado ou atrasar, passagem e caução não reembolsáveis viram prejuízo.',
  },
};
export const gateOpen = (gate, ctx, mp) => !gate || GATES[gate].ok(ctx) || Boolean(mp?.riscoAceito);

// Objetivos da missão para ESTE estudante. A 3.10 vira uma confirmação por adjudicação, gerada do calendário oficial.
export function objectivesFor(mission, ctx) {
  if (mission.id !== '3.10') return mission.objetivos;
  const rounds = waitlistRounds(ctx);
  if (!rounds.length) return mission.objetivos;
  const hoje = todayMadrid(ctx.now);
  const fechado = ctx.situacao.matricula === 'matriculado';
  return rounds.map((r) => ({
    id: r.id, tipo: 'check', recorrente: true, janela: { inicio: r.inicio, fim: r.fim }, ultima: r.ultima,
    texto: `${r.titulo}. ${r.semReserva ? 'Sem reserva nesta lista: matrícula e, se quiser as opções preferidas, confirmar a lista de espera.' : 'Matricular, reservar a vaga e/ou confirmar que continua na lista de espera.'}`,
    // Ciclo fechado pela matrícula: as listas seguintes não pedem mais confirmação nesta missão.
    dispensadoSe: fechado && r.inicio > hoje,
    naoPublicada: r.inicio > hoje,
  }));
}

// Adjudicações da fase da jornada (declarada na 3.2; sem declaração, a Fase 1 se o calendário dela existir).
export function waitlistRounds(ctx) {
  if (!ctx.program || ctx.processo?.flags?.naoDua) return [];
  const cal = ctx._cal ??= calendarFor(ctx.journey, ctx.program);
  const fase = Number(ctx.dados.faseDua) || 1;
  return confirmationRounds(cal, fase);
}

const matches = (cond, ctx) => cond && cond.valores.includes(ctx.situacao[cond.campo]);

// ---------- Aplicabilidade (RequirementRule) ----------

function applicability(mission, ctx, mp) {
  if (mission.condicional && mp.naoAplicavel) {
    return { aplicavel: false, motivo: 'Você conferiu e marcou que esta missão não se aplica ao seu caso.' };
  }
  // Passo do DUA em mestrado com procedimento próprio (Erasmus Mundus, Arqus): seguir o canal do programa (Missão 3.11).
  if (mission.soDua && ctx.program && ctx.processo?.flags?.naoDua) {
    return { aplicavel: false, motivo: 'O seu mestrado não usa o Distrito Único Andaluz: a candidatura segue o procedimento próprio do programa (Missão 3.11).' };
  }
  // Etapa de um só caminho do pedido de autorização (Missão 5.10).
  if (mission.rota && mission.rota !== ctx.rota) {
    return { aplicavel: false, motivo: mission.rota === 'consulado'
      ? 'Você escolheu pedir a autorização de estudos já na Espanha (Missão 5.10): esta etapa do consulado não se aplica.'
      : 'Esta etapa é do pedido feito já na Espanha. Você vai pedir pelo consulado (Missão 5.10).' };
  }
  const rule = mission.regra;
  if (!rule) return { aplicavel: true };

  if (rule.tipo === 'requisito-programa' && rule.requisito === 'idioma') {
    if (!ctx.program) return { aplicavel: true, atencao: 'Defina o mestrado desta jornada para saber se esta missão é obrigatória.' };
    const req = ctx.program.idioma || { status: 'verificar' };
    // Ficha sem exigência confirmada (sem nível, ou sem dizer como comprovar): quem decide é a coordenação.
    // Quem confirmou que não precisa de certificado registra isso e a missão sai do caminho; sem essa
    // saída a Rodada 3 nunca abria para esses mestrados.
    const dispensavel = req.status === 'verificar' || Boolean(rule.exigeCertificado && req.status === 'requerido' && !req.certificado);
    if (dispensavel && mp.naoAplicavel) return { aplicavel: false, dispensavel, motivo: 'Você confirmou com a coordenação que o seu mestrado não exige certificado de espanhol. Se isso mudar, volte a considerar esta missão.' };
    if (req.status === 'nao-requerido') return { aplicavel: false, motivo: req.fonte === 'O30' ? 'A ficha oficial do seu mestrado no DUA, onde a universidade publica os requisitos específicos de acesso (O2 art. 2), não lista exigência de idioma. Se a página do máster disser algo diferente, confirme com a coordenação.' : 'Seu mestrado não exige certificado de idioma.' };
    if (req.status === 'verificar') return { aplicavel: true, dispensavel, atencao: 'A exigência de idioma do seu mestrado não está confirmada na ficha. Confirme com a coordenação.' };
    // A ficha diz o nível mas não diz como comprovar: não concluímos que o certificado é dispensado.
    if (rule.exigeCertificado && !req.certificado) return { aplicavel: true, dispensavel, atencao: `A ficha oficial do seu mestrado exige espanhol ${req.nivel}, mas não diz como comprovar o nível. Pergunte à coordenação se aceitam outra comprovação além de um certificado (DELE ou SIELE) antes de decidir pela prova.` };
    return { aplicavel: true, info: `Seu mestrado exige espanhol ${req.nivel || ''}${req.certificado ? ' com certificado' : ''}.` };
  }

  // Regra oficial que vale só para alguns mestrados (content/application-procedures.js → PROGRAM_SPECIFIC).
  if (rule.tipo === 'processo') {
    if (!ctx.program) return { aplicavel: true, atencao: 'Defina o mestrado desta jornada para saber se esta missão se aplica.' };
    const regra = ctx.processo?.regrasEspecificas.find((x) => x.flag === rule.flag);
    if (regra) return { aplicavel: true, info: `Regra oficial do seu mestrado: ${regra.texto} (${regra.fonte} ${regra.artigo})` };
    if (ctx.processo?.flags?.[rule.flag]) return { aplicavel: true, info: ctx.processo.canal?.texto || null };
    return { aplicavel: false, motivo: rule.flag === 'naoDua' ? 'O seu mestrado usa o Distrito Único Andaluz (Missões 3.1 a 3.10).' : 'Nenhuma regra oficial cadastrada exige esta etapa para o seu mestrado.' };
  }

  if (rule.tipo === 'situacao') {
    return ctx.situacao[rule.campo] && rule.valores.includes(ctx.situacao[rule.campo])
      ? { aplicavel: true }
      : { aplicavel: false, motivo: 'Esta missão só se aplica em uma situação específica da sua candidatura.' };
  }

  if (rule.tipo === 'perfil') {
    const value = rule.campo === 'duracaoMeses' ? ctx.duracaoMeses : ctx.profile[rule.campo];
    if (value === undefined || value === null || value === '') {
      return { aplicavel: true, atencao: 'Complete seu perfil para confirmar se esta missão se aplica a você.' };
    }
    const ok = rule.igual !== undefined ? value === rule.igual : rule.maiorQue !== undefined ? Number(value) > rule.maiorQue : true;
    if (ok) return { aplicavel: true };
    if (rule.senao === 'nao-aplicavel') return { aplicavel: false, motivo: rule.campo === 'duracaoMeses' ? 'Sua estadia é de até 6 meses: a TIE não se aplica pela regra cadastrada.' : 'Pelo seu perfil, esta missão não se aplica.' };
    return { aplicavel: true, atencao: rule.motivo || 'Verifique se esta missão se aplica ao seu perfil.' };
  }
  return { aplicavel: true };
}

// ---------- Prazos (Deadline) ----------
// Só existem prazos com regra oficial cadastrada ou declarados pelo estudante. Nunca inventamos datas.

// Base de um prazo relativo: dado da jornada (data de entrada, data do pedido...) ou o início das aulas.
function relativeBase(p, ctx) {
  if (p.base === 'inicioAulas') return ctx.journey.inicioAulas ? { data: ctx.journey.inicioAulas, origem: ctx.journey.inicioAulasAproximado ? 'previsto' : 'calculado' } : null;
  const real = ctx.dados[p.base];
  if (real) return { data: real, origem: p.base === 'dataEntrada' ? 'oficial' : 'calculado' };
  const previsto = p.base === 'dataEntrada' ? ctx.dados.dataChegadaPrevista : null;
  return previsto ? { data: previsto, origem: 'previsto' } : null;
}

function deadlineFor(mission, ctx, mp) {
  // Vários prazos possíveis (ex.: 5.8: decisão do consulado e documentação adicional): vale o próximo; todos vencidos, o último.
  if (Array.isArray(mission.prazo)) {
    const hoje = todayMadrid(ctx.now);
    const all = mission.prazo.map((p) => deadlineFor({ ...mission, prazo: p }, ctx, mp)).filter(Boolean).sort((a, b) => a.data.localeCompare(b.data));
    return all.find((d) => d.data >= hoje) || all.at(-1) || null;
  }
  // No pedido feito na Espanha, o prazo da TIE vem da resolução (declarado pelo estudante), não da entrada.
  const p = (ctx.rota === 'espanha' && mission.prazo?.rotaEspanha) || mission.prazo;
  if (!p) return null;
  if (p.se && !matches(p.se, ctx)) return null;
  if (p.rota && p.rota !== ctx.rota) return null;
  // Data informada pelo estudante num campo da jornada (ex.: prazo dado pelo consulado para documentos adicionais).
  if (p.tipo === 'campo') return ctx.dados[p.campo] ? { data: ctx.dados[p.campo], rotulo: p.rotulo, origem: 'declarado' } : null;
  if (p.tipo === 'usuario') {
    const off = officialFor(ctx, mission.id);
    if (off) return { data: off.data, rotulo: off.titulo || p.rotulo, origem: 'oficial', fonteUrl: off.fonteUrl };
    if (!mp.prazo) return null;
    return { data: mp.prazo, rotulo: p.rotulo, origem: 'declarado' };
  }
  if (p.tipo === 'relativo') {
    const b = relativeBase(p, ctx);
    if (!b) return null;
    // meses e dias podem vir juntos (ex.: decisão do visto = 7 dias da autorização + 1 mês do consulado).
    const porMes = p.meses ? addCalendarMonths(b.data, p.meses) : b.data;
    const date = p.dias ? new Date(new Date(`${porMes}T12:00:00Z`).getTime() + p.dias * DAY).toISOString().slice(0, 10) : porMes;
    return { data: date, rotulo: p.rotulo, origem: b.origem, fonte: p.fonte, regra: p.regra || null };
  }
  return null;
}

// Prazos oficiais confirmados por fontes externas (ex.: Radar) — registrados em tempo de execução.
const officialProviders = [];
export const registerOfficialDeadlines = (fn) => { if (!officialProviders.includes(fn)) officialProviders.push(fn); };
export function journeyOfficialDeadlines(ctx) {
  if (ctx._official) return ctx._official;
  let list = officialProviders.flatMap((fn) => { try { return fn(ctx.user, ctx.now) || []; } catch { return []; } }).filter((d) => d.journeyId === ctx.journey.id);
  // Sem prazos do Radar para esta jornada (programa fora do Radar, Radar sem o ano): usa o calendário oficial do conteúdo.
  if (!list.length && ctx.program) list = deadlinesFromCalendar(ctx.journey, calendarFor(ctx.journey, ctx.program), todayMadrid(ctx.now), sourceById('O40')?.url);
  // Sem mestrado escolhido: a janela oficial da Fase 1 (O40) vale para quem pode entrar no DUA e tem de aparecer no
  // painel, na Agenda e na prévia da 3.2 mesmo assim. Sem ano na jornada, usa o curso publicado cuja Fase 1 ainda não fechou.
  if (!list.length && !ctx.program) {
    const hoje = todayMadrid(ctx.now);
    const curso = cursoOf(ctx.journey) || Object.keys(DUA_OFFICIAL).find((c) => DUA_OFFICIAL[c].windows.some((w) => w.encerramento >= hoje)) || null;
    if (curso && DUA_OFFICIAL[curso]) list = deadlinesFromCalendar(ctx.journey, mergeOfficialCalendar(curso), hoje, sourceById('O40')?.url).map((d) => ({ ...d, semMestrado: true }));
  }
  // Mestrado fora do DUA (procedimento próprio): o calendário do DUA não vale para ele.
  if (ctx.program && ctx.processo?.flags?.naoDua) list = [];
  return (ctx._official = list);
}
function officialFor(ctx, missionId) {
  journeyOfficialDeadlines(ctx);
  // Vários prazos para a mesma missão (ex.: uma confirmação por lista): vale o próximo; todos vencidos, o último.
  const lista = ctx._official.filter((d) => d.missaoId === missionId);
  const hoje = todayMadrid(ctx.now);
  return lista.find((d) => d.data >= hoje) || lista.at(-1) || null;
}

// Dias de calendário até o prazo, contados em Madri (os prazos oficiais são do horário espanhol):
// 0 = o prazo é hoje, negativo = já venceu. Igual ao Radar.
const daysUntil = (iso, now) => daysBetween(todayMadrid(now), iso);
const fmtDate = (iso) => iso.split('-').reverse().join('/');

// ---------- Validade dos documentos perecíveis (antecedentes, atestado, extratos) ----------
// Validade digitada na Carteira vale; sem ela, a data de emissão + 90 dias, que é a REFERÊNCIA que a Carteira já usa para
// documentos que dependem de emissão recente (não é regra oficial: o prazo aceito é o do consulado). Documento vencido
// antes da cita reabre a missão que o preparou, enquanto o pedido (5.7 ou 7.11) não foi feito.
export const RECENCIA_REFERENCIA_DIAS = 90;
const addDays = (iso, n) => new Date(new Date(`${iso}T12:00:00Z`).getTime() + n * DAY).toISOString().slice(0, 10);
export function docExpiry(ctx, docId) {
  const rec = ctx.user.docRecords?.[docId] || {};
  if (rec.validade) return { data: rec.validade, origem: 'validade' };
  if (rec.emitidoEm) return { data: addDays(rec.emitidoEm, RECENCIA_REFERENCIA_DIAS), origem: 'referencia' };
  return null;
}
function validityAlerts(mission, ctx, cache) {
  if (!mission.validadeDocs) return { vencidos: [], alertas: [] };
  const pedido = missionById(ctx.rota === 'espanha' ? '7.11' : '5.7');
  if (ctx.missions[pedido.id]?.concluidaEm) return { vencidos: [], alertas: [] };
  const hoje = todayMadrid(ctx.now);
  const cita = ctx.dados.dataCitaConsular && ctx.dados.dataCitaConsular > hoje ? ctx.dados.dataCitaConsular : null;
  const ref = cita || hoje;
  const vencidos = [];
  const alertas = [];
  for (const id of mission.validadeDocs) {
    const exp = docExpiry(ctx, id);
    if (!exp) continue;
    const nome = DOCUMENTS.find((d) => d.id === id)?.nome || id;
    const regra = exp.origem === 'referencia' ? ` (referência de ${RECENCIA_REFERENCIA_DIAS} dias a partir da emissão; confirme no consulado o prazo aceito)` : '';
    if (exp.data < ref) {
      vencidos.push(id);
      alertas.push({ tipo: 'validade', texto: `${nome}: ${exp.data < hoje ? 'passou da validade útil' : 'vai passar da validade útil antes da sua cita'} em ${fmtDate(exp.data)}${regra}. Emita de novo e atualize a data na Carteira de documentos.` });
    } else if (daysBetween(ref, exp.data) <= 30) {
      alertas.push({ tipo: 'validade', texto: `${nome}: a validade útil termina em ${fmtDate(exp.data)}${regra}. Planeje a cita antes disso.` });
    }
  }
  return { vencidos, alertas };
}

// ---------- Risco do prazo do visto × fase do DUA ----------
// Regra oficial (O6; O41; O43): pedir o visto com pelo menos 2 meses de antecedência do início dos estudos; a autorização
// sai em até 7 dias e o consulado emite o visto em até 1 mês depois dela (RD 1155/2024, art. 36.3 e 36.4); o visto
// concedido é retirado em até 1 mês da notificação (art. 28.4). Compara o limite do pedido com a data da
// 1ª lista da fase escolhida: sem admissão não há como pedir o visto.
// Texto único dos prazos do visto pedido no consulado (O43, conferido em 15/12/2026 no BOE).
export const VISTO_PRAZOS_TEXTO = 'Depois do pedido, a autorização de estância é resolvida em até 7 dias e, se for favorável, o consulado emite o visto em até 1 mês: no total pode passar de 1 mês, por isso não compre passagem não reembolsável contando com 1 mês. Visto concedido: retire em até 1 mês da notificação, senão entende-se que você renunciou a ele (RD 1155/2024, arts. 36 e 28.4; O43).';
export function visaRisk(ctx) {
  const fase = Number(ctx.dados.faseDua) || null;
  if (!fase || !ctx.program || ctx.processo?.flags?.naoDua) return null;
  const inicio = ctx.journey.inicioAulas;
  if (!inicio) {
    return fase === 1 ? null : { nivel: 'alto', fase, texto: `As Fases 2 e 3 terminam perto do início das aulas e o visto precisa ser pedido pelo menos 2 meses antes delas. Informe o início das aulas na jornada para a Estuvia calcular se há tempo.` };
  }
  const limite = addCalendarMonths(inicio, -2);
  const cal = ctx._cal ??= calendarFor(ctx.journey, ctx.program);
  const lista = cal.events.filter((e) => Number(e.fase) === fase && e.tipo === 'adjudicacao').sort((a, b) => a.ordem - b.ordem)[0];
  let primeira = lista?.inicio || lista?.fim || null;
  let oficial = Boolean(primeira);
  if (!primeira && PRIMEIRA_LISTA_REFERENCIA[fase]) {
    // Fase ainda não publicada: estima pela data do ciclo de referência, deslocada para o ano da jornada. Sempre rotulada.
    const ano = parseAcademicYear(ctx.journey.anoAcademico)?.inicio || null;
    const ref = PRIMEIRA_LISTA_REFERENCIA[fase];
    primeira = ano ? `${ano + Number(ref.slice(0, 4)) - 2026}${ref.slice(4)}` : null;
    oficial = false;
  }
  if (!primeira) return null;
  const origem = oficial ? `calendário oficial (${fmtDate(primeira)})` : `estimativa pela data do ciclo ${PRIMEIRA_LISTA_REFERENCIA.ciclo} (${fmtDate(primeira)}), porque as datas desta fase ainda não foram publicadas`;
  const datas = { inicioAulas: inicio, limitePedido: limite, primeiraLista: primeira, primeiraListaOficial: oficial };
  const caminho = ctx.rota === 'espanha' ? 'O pedido feito já na Espanha também deve ser apresentado pelo menos 2 meses antes do início dos estudos, salvo causa justificada (O6).' : VISTO_PRAZOS_TEXTO;
  if (primeira > limite) {
    return { nivel: 'inviavel', fase, ...datas, texto: `Risco de inviabilidade: na Fase ${fase}, a 1ª lista sai em ${fmtDate(primeira)} (${origem}), depois do limite para pedir o visto, ${fmtDate(limite)} (2 meses antes das aulas em ${fmtDate(inicio)}). Sem admissão não há pedido de visto. ${caminho} Fale com o consulado e com a universidade antes de contar com esta fase, ou considere a Fase 1.` };
  }
  if (daysBetween(primeira, limite) < 30) {
    return { nivel: 'alto', fase, ...datas, texto: `Risco alto: na Fase ${fase}, entre a 1ª lista (${fmtDate(primeira)}, ${origem}) e o limite para pedir o visto (${fmtDate(limite)}, 2 meses antes das aulas em ${fmtDate(inicio)}) há só ${daysBetween(primeira, limite)} dia(s) para matrícula, carta de admissão, comprovantes e cita no consulado. ${caminho}` };
  }
  return null;
}

// ---------- Idioma não confirmado: risco com prazo, nunca dispensa silenciosa ----------
export function languageRisk(ctx) {
  const req = ctx.program?.idioma;
  if (!ctx.program || !req || req.status === 'nao-requerido') return null;
  const temCert = AUTO_RULES.certificadoAtende(ctx);
  const incerto = req.status === 'verificar' || (req.status === 'requerido' && !req.certificado);
  if (temCert || (!incerto && req.status !== 'requerido')) return null;
  const fase = Number(ctx.dados.faseDua) || 1;
  const cal = ctx._cal ??= calendarFor(ctx.journey, ctx.program);
  const fim = cal.windows.find((w) => Number(w.fase) === fase)?.encerramento || null;
  const resultado = ctx.dados.dataResultadoIdioma || null;
  const base = req.status === 'requerido' && req.certificado
    ? `O seu mestrado exige espanhol ${req.nivel || ''} com certificado e você ainda não declarou um certificado nesse nível.`
    : `A ficha do seu mestrado não confirma como comprovar o espanhol${req.nivel ? ` (${req.nivel})` : ''}. Se a coordenação exigir DELE ou SIELE, sem certificado a candidatura pode não valer.`;
  let texto = `${base} Registre a data do exame e a do resultado na Missão 2.5.`;
  let nivel = 'medio';
  if (fim && resultado && resultado > fim) { nivel = 'alto'; texto = `${base} O resultado do exame (${fmtDate(resultado)}) sai depois do fim da candidatura da Fase ${fase} (${fmtDate(fim)}): nesta fase a candidatura pode ser inviável.`; }
  else if (fim && !resultado) texto += ` A candidatura da Fase ${fase} termina em ${fmtDate(fim)}.`;
  return { nivel, texto, fimCandidatura: fim, dataResultado: resultado };
}

// ---------- Desbloqueio de rodadas (RoundUnlockRule) ----------
// Avaliado no servidor a partir de fatos persistidos. Uma rodada já registrada como desbloqueada
// (UnlockEvent em jr.desbloqueios) continua aberta mesmo que um pré-requisito seja reaberto.

export function roundUnlock(n, ctx, cache = new Map()) {
  ctx._rounds ??= new Map();
  if (ctx._rounds.has(n)) return ctx._rounds.get(n);
  /** @type {{ rodada?: number, sempre?: boolean, texto?: string, requisitos?: any[], alternativas?: any[], acao?: any }} */
  const rule = ROUND_UNLOCK.find((r) => r.rodada === n) || { sempre: true };
  const evalCond = (c) => {
    if (c.missao) {
      const s = missionState(missionById(c.missao), ctx, cache);
      return { ok: RESOLVED.has(s.status), id: c.missao, label: s.label, titulo: s.titulo };
    }
    if (c.situacao) return { ok: c.situacao.valores.includes(ctx.situacao[c.situacao.campo]), titulo: c.rotulo || 'Decisão externa registrada' };
    if (c.dado) return { ok: Boolean(ctx.dados[c.dado]), titulo: c.rotulo || c.dado, acao: rule.acao || null };
    return { ok: false, titulo: '?' };
  };
  const reqs = (rule.requisitos || []).map(evalCond);
  const registrado = (ctx.journey.desbloqueios || []).some((e) => e.entidade === `rodada:${n}`);
  let motivo = null;
  if (rule.sempre) motivo = 'inicio';
  else if (registrado) motivo = 'registrado';
  else if (reqs.every((r) => r.ok)) motivo = 'pre-requisitos';
  else if ((rule.alternativas || []).some((c) => evalCond(c).ok)) motivo = 'situacao-externa';
  const res = {
    desbloqueada: Boolean(motivo),
    motivo,
    texto: rule.texto,
    faltam: motivo ? [] : reqs.filter((r) => !r.ok).map(({ ok, ...r }) => r),
    acao: motivo ? null : rule.acao || null,
  };
  ctx._rounds.set(n, res);
  return res;
}

// ---------- Estado de uma missão ----------

export function missionState(mission, ctx, cache = new Map()) {
  if (cache.has(mission.id)) return cache.get(mission.id);
  const mp = ctx.missions[mission.id] || {};
  const app = applicability(mission, ctx, mp);
  const defs = objectivesFor(mission, ctx);
  const objetivos = defs.map((o) => ({ id: o.id, feito: objectiveDone(o, ctx, mp), opcional: Boolean(o.opcional), bloqueado: o.gate && !gateOpen(o.gate, ctx, mp) ? GATES[o.gate].texto : null }));
  // Objetivos opcionais (ex.: datas do exame de idioma) aparecem, mas não contam para concluir.
  const exigidos = objetivos.filter((o) => !o.opcional);
  const feitos = exigidos.filter((o) => o.feito).length;
  const total = exigidos.length;
  const alertas = [];
  if (app.atencao) alertas.push({ tipo: 'requisito', texto: app.atencao });
  // Fase do DUA × prazo do visto, idioma sem certificado e plano financeiro aberto: alertas fortes, não bloqueios.
  if (mission.alertaVisto && app.aplicavel) { const r = visaRisk(ctx); if (r) alertas.push({ tipo: 'visto-prazo', nivel: r.nivel, texto: r.texto }); }
  if (mission.alertaIdioma && app.aplicavel) { const r = languageRisk(ctx); if (r) alertas.push({ tipo: 'idioma', nivel: r.nivel, texto: r.texto }); }
  if (mission.alertaFinanceiro && app.aplicavel && !RESOLVED.has(missionState(missionById(mission.alertaFinanceiro), ctx, cache).status)) {
    alertas.push({ tipo: 'financeiro', texto: 'A revisão da viabilidade financeira (F.10) ainda não está concluída. Ela não impede o pedido, mas o consulado exige os meios econômicos: confira os comprovantes antes da cita. Bolsa pendente ou apoio familiar podem ser registrados como estão, sem forçar o simulador.' });
  }
  for (const o of defs.filter((x) => x.recorrente)) {
    const feito = objetivos.find((x) => x.id === o.id)?.feito;
    const hoje = todayMadrid(ctx.now);
    if (!feito && o.janela.fim < hoje) alertas.push({ tipo: 'janela-perdida', texto: `Você não registrou a ação da lista com prazo até ${fmtDate(o.janela.fim)}. Se não agiu no DUA dentro do prazo, perdeu o direito nesta fase (O1 art. 6; O2 art. 14.7): confira a sua situação no portal.` });
  }
  if (objetivos.some((o) => o.bloqueado && o.feito)) alertas.push({ tipo: 'risco', texto: 'Você registrou um passo de compromisso (contratar, emitir, comprar ou pagar) antes da condição recomendada. Confira o risco descrito na missão.' });
  const validade = validityAlerts(mission, ctx, cache);
  alertas.push(...validade.alertas);
  if (matches(mission.atencaoSe, ctx)) alertas.push({ tipo: 'externo', texto: mission.atencaoSe.texto });
  // Alertas do processo oficial deste mestrado (canal não confirmado, fase sem oferta, ficha não coletada).
  for (const k of mission.alertasProcesso || []) {
    const t = ctx.processo?.alertas?.[k];
    if (t && app.aplicavel) alertas.push({ tipo: 'processo', chave: k, texto: t });
  }

  const prazo = deadlineFor(mission, ctx, mp);
  if (prazo) prazo.diasRestantes = daysUntil(prazo.data, ctx.now);

  const deps = (mission.dependencias || []).map((id) => missionState(missionById(id), ctx, cache));
  const bloqueadaPor = deps.filter((d) => !RESOLVED.has(d.status)).map((d) => ({ id: d.id, label: d.label, titulo: d.titulo }));
  // Missões da progressão principal esperam o desbloqueio da rodada; trilhas paralelas, só as próprias dependências.
  const trilha = trackOf(mission.id, mission.rodada);
  const rodada = mission.rodada ? roundUnlock(mission.rodada, ctx, cache) : { desbloqueada: true };
  if (!rodada.desbloqueada && !trilha) bloqueadaPor.unshift({ id: null, label: null, titulo: `Desbloquear a Rodada ${mission.rodada}`, rodada: mission.rodada });
  // Decisão externa (ex.: admissão) — não é falha do estudante, por isso vem separada.
  const externo = mission.requer && !matches(mission.requer, ctx) ? mission.requer.rotulo : null;
  if (externo) bloqueadaPor.push({ id: null, label: null, titulo: externo, externo: true });

  // Documento perecível vencido antes do pedido: a missão volta a pedir ação (a conclusão fica guardada).
  const reabertaPorValidade = Boolean(mp.concluidaEm && validade.vencidos.length);
  // Missão concluída cuja dependência foi reaberta: continua concluída, mas sinaliza a incoerência.
  const incoerencia = mp.concluidaEm && !reabertaPorValidade ? deps.filter((d) => ['disponivel', 'em-andamento', 'atencao', 'aguardando'].includes(d.status)).map((d) => ({ id: d.id, label: d.label, titulo: d.titulo })) : [];
  if (incoerencia.length) alertas.push({ tipo: 'incoerencia', texto: `Concluída, mas ${incoerencia.map((d) => `a Missão ${d.label}`).join(' e ')} foi reaberta. Confira se esta missão continua valendo.` });

  let status;
  if (!app.aplicavel) status = 'nao-aplicavel';
  else if (reabertaPorValidade) status = 'atencao';
  else if (mp.concluidaEm) status = 'concluida';
  else if (mission.opcional && mp.ignorada) status = 'ignorada';
  else if (bloqueadaPor.length) status = 'bloqueada';
  else {
    if (prazo && prazo.diasRestantes < 0) alertas.push({ tipo: 'prazo', texto: `Prazo vencido em ${fmtDate(prazo.data)}. Confira a situação na fonte oficial.` });
    else if (prazo && prazo.diasRestantes <= ATTENTION_DAYS) alertas.push({ tipo: 'prazo', texto: `Faltam ${prazo.diasRestantes} dia(s) para o prazo (${fmtDate(prazo.data)}).` });
    if (mp.aguardando || matches(mission.aguardandoSe, ctx)) status = 'aguardando';
    else if (alertas.length) status = 'atencao';
    else if (feitos > 0 || mp.execucao === 'fazendo') status = 'em-andamento';
    else status = 'disponivel';
  }

  const aberta = !RESOLVED.has(status);
  const critica = aberta && status !== 'bloqueada' && (matches(mission.urgenteSe, ctx) || (prazo && prazo.diasRestantes <= CRITICAL_DAYS));
  const prioridade = critica ? 'critica' : mission.prioridade;

  const state = {
    id: mission.id,
    label: missionLabel(mission.id),
    rodada: mission.rodada,
    titulo: mission.titulo,
    status,
    statusLabel: reabertaPorValidade ? 'Documento vencido: refazer' : status === 'concluida' && incoerencia.length ? 'Concluída, revisar' : status === 'concluida' && mp.requisitoAtendido ? 'Requisito já atendido' : status === 'concluida' && mp.automatica ? 'Concluída com seus dados' : status === 'concluida' && mp.declarada ? 'Feita antes da Estuvia' : STATUS[status],
    codigo: STATUS_CODE[status],
    // Origem da conclusão: feita na plataforma, declarada como anterior ou requisito que o estudante já atendia.
    conclusao: status !== 'concluida' ? null : mp.requisitoAtendido ? 'requisito-atendido' : mp.declarada ? 'declarada' : mp.automatica ? 'automatica' : 'plataforma',
    complexidade: complexityOf(mission.id),
    risco: riskOf(mission.id).nivel,
    trilha: trilha ? { id: trilha, titulo: PARALLEL_TRACKS[trilha].titulo } : null,
    declarada: Boolean(mp.declarada),
    prioridade,
    prioridadeLabel: PRIORITY_LABEL[prioridade],
    opcional: Boolean(mission.opcional),
    objetivosFeitos: feitos,
    objetivosTotal: total,
    progresso: RESOLVED.has(status) ? 1 : total ? feitos / total : 0,
    bloqueadaPor,
    bloqueioExterno: Boolean(externo),
    alertas,
    info: app.info || null,
    // Pode sair do caminho depois de o estudante confirmar com a coordenação (2.5 sem exigência confirmada).
    dispensavel: Boolean(app.dispensavel),
    motivoNaoAplicavel: app.aplicavel ? null : app.motivo,
    prazo,
    concluidaEm: mp.concluidaEm || null,
    aguardando: status === 'aguardando',
    aguardandoAuto: !mp.aguardando && matches(mission.aguardandoSe, ctx),
    podeConcluir: !reabertaPorValidade && ['disponivel', 'em-andamento', 'atencao', 'aguardando'].includes(status) && feitos === total,
    reabertaPorValidade,
    incoerencia,
    riscoAceito: mp.riscoAceito || null,
    _objetivos: objetivos,
  };
  cache.set(mission.id, state);
  return state;
}

// Missão opcional não iniciada não conta como pendência.
const counts = (m) => m.status !== 'nao-aplicavel' && m.status !== 'ignorada' && !(m.opcional && m.status !== 'concluida' && m.objetivosFeitos === 0);

// A rodada da escolha do mestrado mostra a foto da universidade de destino (a ilustração genérica fica nas demais).
const roundBanner = (r, ctx) => (r.banner === "/img/rounds/academico.svg" ? ctx.university?.capa || "/img/cities/andaluzia.svg" : r.banner);

// ---------- Jornada completa ----------

export function computeJourney(user, jr, now = new Date()) {
  const ctx = buildContext(user, jr, now);
  const cache = new Map();

  const rounds = ROUNDS.map((r) => {
    const lock = roundUnlock(r.numero, ctx, cache);
    const missions = r.missoes.map((m) => {
      const s = missionState({ ...m, rodada: r.numero }, ctx, cache);
      const { _objetivos, ...pub } = s;
      return { ...pub, resumo: m.resumo, tempoEstimado: m.tempoEstimado, duracaoMin: m.duracaoMin || 60, temPrazo: Boolean(m.prazo), marco: m.marco || null };
    });
    const applicable = missions.filter(counts);
    const done = applicable.filter((m) => m.status === 'concluida').length;
    // Missão não concluída vale no máximo 85% do seu peso: a rodada só chega a 100% com conclusões reais.
    const progresso = applicable.length ? applicable.reduce((sum, m) => sum + (m.status === 'concluida' ? 1 : m.progresso * 0.85), 0) / applicable.length : 1;
    let status;
    if (!lock.desbloqueada) status = 'bloqueada';
    else if (applicable.length && done === applicable.length) status = 'concluida';
    else if (!applicable.length) status = 'nao-aplicavel';
    else if (applicable.some((m) => ['em-andamento', 'aguardando', 'atencao', 'concluida'].includes(m.status))) status = 'em-andamento';
    else if (applicable.some((m) => m.status === 'disponivel')) status = 'disponivel';
    else status = 'bloqueada';
    return {
      numero: r.numero, sigla: r.sigla || null, transversal: Boolean(r.transversal),
      titulo: r.titulo, etapa: r.etapa, banner: roundBanner(r, ctx), resumo: r.resumo, conclusao: r.conclusao, icone: r.icone,
      status, progresso, concluidas: done, total: applicable.length,
      atencao: applicable.filter((m) => m.status === 'atencao').length,
      aguardando: applicable.filter((m) => m.status === 'aguardando').length,
      criticas: applicable.filter((m) => m.prioridade === 'critica').length,
      desbloqueada: lock.desbloqueada,
      desbloqueio: { motivo: lock.motivo, texto: lock.texto, faltam: lock.faltam, acao: lock.acao },
      paralelasAbertas: missions.filter((m) => m.trilha && !['bloqueada', 'nao-aplicavel'].includes(m.status) && !RESOLVED.has(m.status)).length,
      missoes: missions,
    };
  });

  const all = rounds.flatMap((r) => r.missoes);
  const applicable = all.filter(counts);
  /** @type {Record<string, number>} */
  const count = Object.fromEntries(Object.keys(STATUS).map((k) => [k, applicable.filter((m) => m.status === k).length]));
  count['nao-aplicavel'] = all.filter((m) => m.status === 'nao-aplicavel').length;
  const progresso = applicable.length ? applicable.reduce((s, m) => s + (m.status === 'concluida' ? 1 : m.progresso * 0.85), 0) / applicable.length : 0;

  const main = rounds.filter((r) => !r.transversal);
  const rodadaAtual =
    main.find((r) => r.status === 'em-andamento') || main.find((r) => r.status === 'disponivel') || main.find((r) => !['concluida', 'nao-aplicavel'].includes(r.status)) || main[main.length - 1];

  const prazos = all
    .filter((m) => m.prazo && !['concluida', 'nao-aplicavel'].includes(m.status))
    .map((m) => ({ missao: m.id, label: m.label, titulo: m.titulo, ...m.prazo }));
  if (jr.inicioAulas) {
    prazos.push({ missao: null, titulo: 'Início das aulas', rotulo: jr.inicioAulasAproximado ? 'Início das aulas (mês previsto)' : 'Início das aulas', aproximado: Boolean(jr.inicioAulasAproximado), data: jr.inicioAulas, origem: 'declarado', diasRestantes: daysUntil(jr.inicioAulas, now) });
  }
  prazos.sort((a, b) => a.data.localeCompare(b.data));

  const marcos = MILESTONES.map((ms) => {
    const m = all.find((x) => x.marco === ms.id);
    return { ...ms, missao: m?.id, label: m?.label, conquistado: m?.status === 'concluida', em: m?.concluidaEm || null };
  });

  const fin = ctx.finance;
  const status = applicable.length && count.concluida === applicable.length ? 'concluida' : all.some((m) => m.status === 'concluida' || m.objetivosFeitos > 0) ? 'em-andamento' : 'nao-iniciada';

  return {
    id: jr.id,
    criadaEm: jr.criadaEm,
    status,
    template: JOURNEY_TEMPLATE,
    onboardingConcluido: Boolean(ctx.profile.onboardingConcluido),
    situacao: jr.situacao,
    progressoAnterior: jr.progressoAnterior || null,
    chegada: jr.dados.dataEntrada || null,
    destino: {
      origem: ctx.profile.paisResidencia || 'Brasil',
      universidade: ctx.university ? { id: ctx.university.id, nome: ctx.university.nome, sigla: ctx.university.sigla, capa: ctx.university.capa, logo: ctx.university.logo } : null,
      programa: ctx.program ? { id: ctx.program.id, nome: ctx.program.nome, url: ctx.program.url } : null,
      cidade: ctx.university?.cidade || null,
      pais: ctx.university?.pais || 'Espanha',
      anoAcademico: jr.anoAcademico || null,
      inicioAulas: jr.inicioAulas || null,
      inicioAulasAproximado: Boolean(jr.inicioAulasAproximado),
      duracaoMeses: ctx.duracaoMeses,
    },
    progresso,
    contagem: /** @type {Record<string, number>} */ ({ ...count, total: all.length, aplicaveis: applicable.length, pendentes: applicable.length - count.concluida }),
    rodadaAtual: rodadaAtual.numero,
    proximaMissao: recommend(all),
    prazos,
    marcos,
    // Riscos que valem para a jornada inteira (mostrados no topo, não só dentro da missão).
    alertaVisto: visaRisk(ctx),
    alertaIdioma: languageRisk(ctx),
    // Aviso permanente: o que está só declarado pelo estudante (admissão, matrícula, visto e missões "feitas antes").
    declaracoes: { fatos: declaredFacts(jr), missoesDeclaradas: all.filter((m) => m.conclusao === 'declarada').length },
    financas: { planejado: fin.orcamento, exigenciaVisto: fin.exigenciaVisto, disponivel: fin.confirmados, diferenca: fin.confirmados - Math.max(fin.orcamento, fin.exigenciaVisto), deficit: fin.deficit, viavel: fin.viavel, informouRecursos: fin.informouRecursos, moeda: 'EUR', tipo: 'estimativa' },
    rodadas: rounds,
  };
}

// Próxima missão: crítica → prazo mais próximo → atenção → em andamento → disponível; depois prioridade e ordem.
function recommend(all) {
  const candidates = all.filter((m) => ['atencao', 'em-andamento', 'disponivel'].includes(m.status) && !(m.opcional && m.objetivosFeitos === 0));
  // Prazo oficial perto (até 30 dias) passa na frente de tudo; o mais próximo primeiro.
  const URGENTE = 30;
  const dias = (m) => { const d = m.prazo?.diasRestantes; return typeof d === 'number' && d <= URGENTE ? d : Infinity; };
  candidates.sort((a, b) => {
    const da = dias(a);
    const db = dias(b);
    if (da !== db) return da - db;
    // Sem urgência, segue a ordem do caminho: uma missão de rodada adiantada (ex.: 4.1 crítica, ou 5.1 com o
    // estado já no perfil) não passa na frente da rodada em que o estudante está, senão a tela mostra
    // "Rodada 1" e manda fazer a 4.1. Dentro da rodada: crítica primeiro, depois a numeração.
    if (a.rodada !== b.rodada) return a.rodada - b.rodada;
    if ((a.prioridade === 'critica') !== (b.prioridade === 'critica')) return a.prioridade === 'critica' ? -1 : 1;
    const pa = a.prazo?.diasRestantes ?? Infinity;
    const pb = b.prazo?.diasRestantes ?? Infinity;
    if (pa !== pb) return pa - pb;
    if ((a.status === 'atencao') !== (b.status === 'atencao')) return a.status === 'atencao' ? -1 : 1;
    return String(a.label).localeCompare(String(b.label), undefined, { numeric: true });
  });
  const m = candidates[0];
  return m ? { id: m.id, label: m.label, titulo: m.titulo, resumo: m.resumo, rodada: m.rodada, status: m.status, statusLabel: m.statusLabel, prioridade: m.prioridade, progresso: m.progresso } : null;
}

// ---------- Elegibilidade preliminar (Missão 1.4) — sem afirmar elegibilidade ----------

export function eligibility(ctx) {
  const p = ctx.profile;
  const prog = ctx.program;
  if (!prog) return [];
  const items = [];
  items.push(p.formacao
    ? { requisito: 'Titulação de acesso', status: 'declarado', texto: `Você declarou: ${p.formacao}. A universidade verifica a equivalência de nível e o direito de acesso à pós-graduação no país que emitiu o título.`, fonte: 'O1' }
    : { requisito: 'Titulação de acesso', status: 'falta-informar', texto: 'Informe sua graduação no perfil.', fonte: 'O1' });
  if (prog.titulacoes) items.push(degreeItem(p, prog.titulacoes));
  const proc = ctx.processo !== undefined ? ctx.processo : applicationProcess(prog, { profile: p, requisitos: ctx.user?.requisitos || {} });
  if (proc) {
    if (proc.canal.status !== 'confirmado') items.push({ requisito: 'Canal de candidatura', status: 'nao-confirmado', texto: proc.canal.texto, fonte: 'O5' });
    const f1 = proc.fases[0];
    if (f1.perfil.status === 'nao') items.push({ requisito: 'Fase 1 (estrangeiros)', status: 'falta-comprovar', texto: f1.perfil.texto, fonte: 'O1' });
    else if (f1.oferta === 'nao-confirmado') items.push({ requisito: 'Fase 1 (estrangeiros)', status: 'nao-confirmado', texto: f1.ofertaTexto, fonte: 'O1' });
    for (const r of proc.regrasEspecificas) items.push({ requisito: 'Regra oficial deste mestrado', status: 'falta-comprovar', texto: `${r.texto}${r.aviso ? ` ${r.aviso}` : ''}`, fonte: r.fonte });
    if (proc.alertas.homologacao) items.push({ requisito: 'Título homologado (ficha do DUA)', status: 'falta-comprovar', texto: proc.alertas.homologacao, fonte: 'O30' });
    if (proc.alertas.etapa) items.push({ requisito: 'Etapa própria de seleção (ficha do DUA)', status: 'falta-comprovar', texto: proc.alertas.etapa, fonte: 'O30' });
    const obrig = proc.requisitosEspecificos.filter((x) => x.obrigatorio);
    if (obrig.length) items.push({ requisito: 'Requisitos de cumprimento obrigatório (ficha do DUA)', status: 'falta-comprovar', texto: obrig.map((x) => `${x.codigo}: “${x.texto}”`).join(' · '), fonte: 'O30' });
  }
  const req = prog.idioma || { status: 'verificar' };
  const lvl = LANG_LEVELS.indexOf(p.espanhol || 'nenhum');
  if (req.status === 'nao-requerido') items.push({ requisito: 'Idioma', status: 'nao-exigido', texto: 'A ficha oficial do DUA não lista exigência de idioma para este máster (é onde os requisitos específicos são publicados, O2 art. 2).', fonte: req.fonte });
  else if (req.status === 'verificar') {
    // A ficha pode exigir espanhol num requisito obrigatório sem dar o nível (ex.: código 099,
    // "CONOCIMIENTO ... DE ESPAÑOL"): aí é exigido, só o nível que não foi informado.
    const fichaEsp = (prog.requisitosFicha || []).find((x) => x.obrigatorio && /ESPA[NÑ]OL|CASTELLANO/i.test(x.texto || '') && /CONOCIMIENTO|ACREDITAR|NIVEL|IDIOMA/i.test(x.texto || ''));
    if (fichaEsp) items.push({ requisito: 'Idioma', status: 'falta-comprovar', texto: `A ficha exige espanhol (requisito obrigatório ${fichaEsp.codigo}), sem informar o nível. Confirme com a coordenação qual certificado é aceito.`, fonte: 'O30' });
    else items.push({ requisito: 'Idioma', status: 'nao-confirmado', texto: 'Exigência não confirmada na ficha. Pergunte à coordenação.', fonte: req.fonte });
  }
  else {
    const need = LANG_LEVELS.indexOf(req.nivel);
    const certOk = p.certificadoEspanhol && p.certificadoEspanhol !== 'nenhum' && LANG_LEVELS.indexOf(p.certificadoNivel) >= need;
    if (req.certificado) {
      items.push(certOk
        ? { requisito: 'Idioma', status: 'declarado', texto: `Você declarou certificado ${p.certificadoEspanhol} ${p.certificadoNivel} (exigido: ${req.nivel} com certificado). Só a universidade valida o documento.`, fonte: req.fonte }
        : { requisito: 'Idioma', status: 'falta-comprovar', texto: `Exigido: ${req.nivel} com certificado. Você ainda não declarou certificado nesse nível.`, fonte: req.fonte });
    } else {
      items.push(p.espanhol === 'nao-sei'
        ? { requisito: 'Idioma', status: 'falta-informar', texto: `Exigido: ${req.nivel}. Você ainda não sabe seu nível: um teste de nivelamento ajuda a planejar o preparo.`, fonte: req.fonte }
        : lvl >= need
        ? { requisito: 'Idioma', status: 'declarado', texto: `Exigido: ${req.nivel}. Seu nível declarado: ${p.espanhol}. Confirme como o programa comprova o nível.`, fonte: req.fonte }
        : { requisito: 'Idioma', status: 'falta-comprovar', texto: `Exigido: ${req.nivel}. Seu nível declarado (${p.espanhol || 'nenhum'}) está abaixo.`, fonte: req.fonte });
    }
  }
  // Outros idiomas exigidos pela ficha do DUA (ex.: inglês B1). O perfil só registra o espanhol.
  for (const o of prog.outrosIdiomas || []) {
    const nome = o.idioma.replace(/^./, (c) => c.toUpperCase());
    items.push({ requisito: `Idioma: ${o.idioma}`, status: 'falta-comprovar', texto: `Exigido: ${nome} ${o.nivel || '(nível não informado na ficha)'}${o.obrigatorio ? ', obrigatório' : ''}. Separe um certificado ou documento que comprove o nível.`, fonte: o.fonte });
  }
  if (prog.criterios?.length) {
    const crit = prog.somenteNotaExpediente ? 'só pela nota média do histórico' : prog.criterios.map((c) => `${c.descricao} ${c.peso ?? '?'}%`).join(' · ');
    items.push({ requisito: 'Como a seleção é feita', status: 'informativo', texto: `Pela ficha do DUA: ${crit}. A plataforma não calcula sua pontuação: a avaliação é da comissão do máster.`, fonte: 'O30' });
    const pesoNota = prog.somenteNotaExpediente ? 100 : prog.criterios.filter((c) => usesGrade(c.descricao)).reduce((t, c) => t + (c.peso || 0), 0);
    if (pesoNota > 0) items.push(gradeItem(p, pesoNota));
  } else {
    items.push({ requisito: 'Critérios de seleção e documentos específicos', status: 'nao-confirmado', texto: 'Consulte a ficha oficial: a plataforma não avalia critérios de seleção.', fonte: 'O3' });
  }
  return items;
}

// ---------- Comparação lado a lado das opções salvas (Missão 3.4) ----------
// Reaproveita a elegibilidade da Missão 1.4 para cada opção. Nada aqui ordena as opções: a ordem é do estudante.
const ATENCAO = new Set(['falta-comprovar', 'falta-informar', 'fora-da-lista', 'pref-baixa']);
export function compareChoices(user) {
  const profile = user.profile || {};
  return (user.choices || []).map((id, i) => {
    const prog = programById(id);
    if (!prog) return { id, posicao: i + 1, indisponivel: true };
    const uni = universityById(prog.universidadeId);
    const items = eligibility({ profile, program: prog, user });
    const proc = applicationProcess(prog, { profile, requisitos: user.requisitos || {} });
    const pick = (re) => { const it = items.find((x) => re.test(x.requisito)); return it ? { status: it.status, texto: it.texto } : null; };
    const pesoNota = prog.criterios?.length ? (prog.somenteNotaExpediente ? 100 : prog.criterios.filter((c) => usesGrade(c.descricao)).reduce((t, c) => t + (c.peso || 0), 0)) : null;
    return {
      id,
      posicao: i + 1,
      nome: prog.nome,
      universidade: uni ? { id: uni.id, sigla: uni.sigla, nome: uni.nome, cidade: uni.cidade } : null,
      url: prog.url || null,
      fichaDuaUrl: prog.fichaDuaUrl || null,
      inicioCurso: prog.inicioCurso || null,
      duracaoMeses: prog.duracaoMeses || null,
      modalidade: prog.modalidade || null,
      temFichaDua: Boolean(prog.criterios),
      criterios: prog.criterios || null,
      somenteNotaExpediente: prog.somenteNotaExpediente ?? null,
      pesoNota,
      idioma: pick(/^Idioma$/),
      outrosIdiomas: items.filter((x) => /^Idioma: /.test(x.requisito)).map((x) => ({ requisito: x.requisito.replace(/^Idioma: /, ''), status: x.status, texto: x.texto })),
      graduacao: pick(/^Graduação aceita/),
      nota: pick(/^Nota média/),
      pontosDeAtencao: items.filter((x) => ATENCAO.has(x.status)).length,
      canal: proc ? proc.canal.status : null,
    };
  });
}

// Curso da graduação × titulações de acesso da ficha do DUA. Sugere a correspondência pelo nome do curso;
// a comissão do máster é quem confere se o diploma corresponde à titulação espanhola.
const PREF_TXT = { alta: 'preferência alta', media: 'preferência média', baixa: 'preferência baixa' };
const titleCase = (s) => String(s).toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(En|De|Del|Y|E|La|Las|Los|O)\b/g, (w) => w.toLowerCase());
const nomesTxt = (nomes) => nomes.slice(0, 3).map(titleCase).join('; ') + (nomes.length > 3 ? ` e mais ${nomes.length - 3}` : '');
function degreeItem(p, ficha) {
  const requisito = 'Graduação aceita pelo máster';
  const curso = (p.graduacao || '').trim();
  const prioridade = 'A ficha do DUA ordena as graduações por preferência: quem vem de uma graduação de preferência mais alta é ordenado antes na lista de admissão.';
  if (!curso) return { requisito, status: 'falta-informar', texto: `Informe o curso da sua graduação no perfil para compararmos com a lista de graduações da ficha do DUA. ${prioridade}`, fonte: 'O30' };
  if (!ficha.titulacoes?.length && !ficha.condicionadas?.length && !ficha.restoComAcesso?.length) return { requisito, status: 'nao-confirmado', texto: 'A ficha do DUA deste máster não trouxe a lista de graduações aceitas. Confira na ficha oficial.', fonte: 'O30' };
  const m = matchDegree(curso, ficha);
  const confere = 'Com diploma estrangeiro, você indica a titulação espanhola equivalente e a comissão do máster confere.';
  const parecida = m.exata ? '' : ' (nome parecido, não idêntico: confira se é o mesmo curso)';
  const equiv = ficha.equivalentes?.length ? ` A ficha também aceita "${titleCase(ficha.equivalentes[0].nome)}" (${PREF_TXT[ficha.equivalentes[0].preferencia] || 'sem preferência informada'}).` : '';
  if (m.tipo === 'lista') {
    const status = m.preferencia === 'baixa' ? 'pref-baixa' : `pref-${m.preferencia}`;
    return { requisito, status, preferencia: m.preferencia, texto: `Sua graduação (${curso}) corresponde a ${nomesTxt(m.nomes)}${parecida}, com ${PREF_TXT[m.preferencia]} na ficha do DUA. ${m.preferencia === 'baixa' ? 'Você tem acesso, mas candidatos de graduações com preferência mais alta são ordenados antes. ' : ''}${confere}`, fonte: 'O30' };
  }
  if (m.tipo === 'condicionada') {
    return { requisito, status: 'falta-comprovar', texto: `Sua graduação (${curso}) corresponde a ${nomesTxt(m.nomes)}${parecida}, que a ficha do DUA aceita com admissão condicionada${m.requisitos.length ? ` ao requisito ${m.requisitos.join(', ')}` : ''}. Leia a condição na ficha. ${confere}`, fonte: 'O30' };
  }
  if (m.tipo === 'resto') {
    return { requisito, status: 'pref-baixa', texto: `Sua graduação (${curso}) aparece entre as outras graduações com acesso da ficha do DUA, sem preferência: candidatos das graduações listadas com preferência são ordenados antes. ${confere}`, fonte: 'O30' };
  }
  return { requisito, status: 'fora-da-lista', texto: `Não encontramos "${curso}" na lista de graduações da ficha do DUA.${equiv} A busca é pelo nome do curso: compare com a lista completa no Radar e, se não houver correspondência, pergunte à coordenação do máster antes de se candidatar (Missão 3.8). ${prioridade}`, fonte: 'O30' };
}

// Nota média na escala espanhola (fórmula do DUA, O1 art. 7). Só aparece quando a ficha usa a nota na seleção.
function gradeItem(p, peso) {
  const g = profileGrade(p);
  const pesoTxt = peso >= 100 ? 'A seleção deste máster é só pela nota média' : `A nota média vale ${peso}% da seleção deste máster`;
  const semEscala = `Sem o histórico com a média ou sem o certificado da escala, o DUA considera ${fmtNota(g.semEscala, 2)}.`;
  if (g.status === 'calculada') {
    const { nota, min, max } = g.entrada;
    return { requisito: 'Nota média na escala espanhola', status: 'declarado', texto: `${pesoTxt}. A sua média ${fmtNota(nota)} (aprovação com ${fmtNota(min)}, máximo ${fmtNota(max)}) equivale a ${fmtNota(g.valor, 2)} pela fórmula do DUA. ${semEscala}`, fonte: 'O1' };
  }
  return { requisito: 'Nota média na escala espanhola', status: 'falta-informar', texto: `${pesoTxt}. Calcule a sua média na escala espanhola (Missão 2.3 ou Meu perfil). ${semEscala}`, fonte: 'O1' };
}

// ---------- Tipo da missão → composição de cards na tela "Conteúdo da Missão" ----------
export function missionType(def) {
  if (def.tipoMissao) return def.tipoMissao;
  if (def.rodada === 8) return 'tie';
  if (['9.4', '9.5', '9.6', '9.7'].includes(def.id)) return 'bolsas';
  if (def.rodada === 9 || ['1.5', '5.4', '4.4', '4.5'].includes(def.id)) return 'financeiro';
  if (['6.1', '6.2'].includes(def.id)) return 'moradia';
  if (['6.3', '6.5'].includes(def.id)) return 'viagem';
  if (def.rodada === 3 || def.rodada === 4) return 'candidatura';
  if (def.rodada === 2 || ['5.3', '5.6', '6.4'].includes(def.id)) return 'documental';
  return 'geral';
}

const ERROS_POR_TIPO = {
  candidatura: ['Usar prazos de um ciclo anterior.', 'Enviar com anexos faltando ou ilegíveis.', 'Achar que "admitido" já significa "matriculado".'],
  documental: ['Nome diferente entre documentos.', 'Traduzir ou apostilar o que não é exigido (ou esquecer o que é).', 'Deixar para pedir documentos em cima do prazo.'],
  financeiro: ['Confundir o orçamento real com a exigência de comprovação do visto.', 'Contar recursos "previstos" como se já estivessem disponíveis.', 'Presumir que qualquer declaração de apoio familiar será aceita.'],
  bolsas: ['Supor que a bolsa cobre o seu mestrado sem ler o edital.', 'Perder o prazo do edital (diferente do prazo do DUA).', 'Enviar documentos fora do formato pedido.'],
  moradia: ['Pagar caução sem contrato ou sem verificar o anunciante.', 'Comparar só o aluguel e esquecer despesas adicionais.', 'Fechar antes de ter segurança sobre a data de viagem.'],
  viagem: ['Comprar passagem não reembolsável antes do visto.', 'Esquecer o custo do trecho terrestre e da bagagem.'],
  tie: ['Perder o prazo de um mês após a entrada.', 'Ir ao atendimento sem o comprovante da taxa.', 'Tratar a TIE como obrigatória numa estadia de até 6 meses.'],
  geral: ['Marcar como feito sem ter concluído no canal oficial.', 'Não guardar comprovantes.'],
};

// Textos com {deProvincia}: "de Granada", "de Sevilla"... pela universidade desta jornada (não presumir Granada
// para as 10 universidades). Sem universidade definida, fica genérico.
export const localize = (t, ctx) => (typeof t === 'string' ? t.replace(/\{deProvincia\}/g, ctx.university?.cidade ? `de ${ctx.university.cidade}` : 'da província onde você vai estudar') : t);

// ---------- Detalhe de uma missão (para a tela de execução) ----------

export function missionDetail(user, jr, id, now = new Date()) {
  const def = missionById(id);
  if (!def) return null;
  const ctx = buildContext(user, jr, now);
  const state = missionState(def, ctx);
  const mp = ctx.missions[id] || {};
  const { _objetivos, ...pub } = state;
  const round = ROUNDS.find((r) => r.numero === def.rodada);
  const source = (sid) => {
    const s = sourceById(sid);
    return s ? { id: s.id, titulo: s.titulo, orgao: s.orgao, url: s.url, revisadoEm: s.revisadoEm, pendente: Boolean(s.pendente) } : null;
  };
  const extra = {};
  if (def.ferramenta === 'elegibilidade') extra.elegibilidade = eligibility(ctx);
  if (def.ferramenta === 'consulado' || def.ferramenta === 'email-consulado') {
    const c = consulateForState(ctx.profile.estado);
    extra.consulado = { sugerido: c, estado: ctx.profile.estado || null, listaUrl: CONSULATE_LIST_URL, resultado: consulateResult(ctx.profile.estado, { pais: ctx.profile.paisResidencia || 'Brasil' }) };
  }
  if (def.ferramenta === 'contato-academico') extra.contatos = jr.contatos;
  if (def.processo) extra.processo = ctx.processo;
  // Fluxo do processo: o que vem antes, o que depende desta missão e o que pode correr em paralelo.
  const cache = new Map();
  const st = (id) => missionState(missionById(id), ctx, cache);
  const all = ROUNDS.flatMap((r) => r.missoes);
  extra.dependentes = all.filter((x) => (x.dependencias || []).includes(id)).map((x) => { const s = st(x.id); return { id: x.id, label: s.label, titulo: x.titulo, status: s.status, statusLabel: s.statusLabel }; });
  const related = new Set([id, ...(def.dependencias || []), ...extra.dependentes.map((d) => d.id)]);
  extra.paralelas = all.filter((x) => !related.has(x.id) && (x.rodada ?? ROUNDS.find((r) => r.missoes.includes(x)).numero) === def.rodada)
    .map((x) => { const s = st(x.id); return { id: x.id, label: s.label, titulo: x.titulo, status: s.status, statusLabel: s.statusLabel }; })
    .filter((x) => ['disponivel', 'em-andamento', 'atencao', 'aguardando'].includes(x.status)).slice(0, 4);
  extra.antes = (def.dependencias || []).map((d) => { const s = st(d); return { id: d, label: s.label, titulo: s.titulo, status: s.status, statusLabel: s.statusLabel }; });
  const tipo = missionType(def);
  extra.tipo = tipo;
  extra.errosComuns = def.errosComuns || ERROS_POR_TIPO[tipo] || ERROS_POR_TIPO.geral;
  extra.resultado = def.resultado || def.criterio;
  extra.dificuldade = def.dificuldade || (def.prioridade === 'alta' && (def.duracaoMin || 60) >= 60 ? 'Média' : (def.duracaoMin || 60) >= 120 ? 'Alta' : 'Baixa');
  const revisoes = (def.fontes || []).map((sid) => sourceById(sid)?.revisadoEm).filter(Boolean).sort();
  extra.ultimaVerificacao = revisoes[0] || null;
  extra.execucao = mp.execucao || null;
  extra.evidencia = EVIDENCE[id] ? { ...EVIDENCE[id], valor: mp.evidencia || '' } : null;
  extra.riscoInfo = riskOf(id);
  extra.tutorial = def.tutorial || null; // só tutoriais verificados (nenhum cadastrado ainda)
  const canalPrograma = (def.acoes || []).some((a) => a.tipo === 'canal-programa') && ctx.processo?.canal?.url ? { rotulo: 'Abrir o canal oficial do programa', url: ctx.processo.canal.url, orgao: ctx.processo.canal.evidencia?.fonte || null } : null;
  const oficial = (def.acoes || []).find((a) => a.tipo === 'oficial');
  extra.linkOficial = canalPrograma || (oficial ? { rotulo: oficial.rotulo, url: sourceById(oficial.fonte)?.url, orgao: sourceById(oficial.fonte)?.orgao || null } : def.acoes?.some((a) => a.tipo === 'programa') && ctx.program ? { rotulo: 'Abrir ficha oficial do mestrado', url: ctx.program.url } : null);
  if (!extra.linkOficial) {
    const s = (def.fontes || []).map(sourceById).find((x) => x?.url && x.tipo === 'oficial');
    if (s) extra.linkOficial = { rotulo: 'Abrir site oficial', url: s.url, orgao: s.orgao };
  }
  if (def.ferramenta === 'financeiro') {
    const f = ctx.finance;
    extra.financeiro = { exigenciaVisto: f.exigenciaVisto, orcamento: f.orcamento, confirmados: f.confirmados, deficit: f.deficit, viavel: f.viavel, iprem: f.iprem, meses: f.meses };
  }
  return {
    ...pub,
    definicao: {
      riscoAntecipar: def.riscoAntecipar || null,
      id: def.id,
      label: missionLabel(def.id),
      rodada: def.rodada,
      rodadaTitulo: round?.titulo,
      rodadaSigla: round?.sigla || null,
      rodadaBanner: round ? roundBanner(round, ctx) : undefined,
      titulo: def.titulo,
      resumo: localize(def.resumo, ctx),
      objetivo: def.objetivo,
      porque: localize(def.porque, ctx),
      comoExecutar: (def.comoExecutar || []).map((p) => ({ ...p, titulo: localize(p.titulo, ctx), texto: localize(p.texto, ctx) })),
      criterio: def.criterio,
      prioridadeBase: def.prioridade,
      tempoEstimado: def.tempoEstimado,
      tag: def.tag,
      aguardavel: Boolean(def.aguardavel),
      condicional: Boolean(def.condicional),
      condicaoTexto: def.condicaoTexto || null,
      opcional: Boolean(def.opcional),
      ferramenta: def.ferramenta || null,
      prazo: def.prazo ? { tipo: def.prazo.tipo, rotulo: def.prazo.rotulo } : null,
      marco: def.marco ? MILESTONES.find((m) => m.id === def.marco) : null,
      dependencias: (def.dependencias || []).map((d) => ({ id: d, label: missionLabel(d), titulo: missionById(d)?.titulo })),
      requer: def.requer ? { ...def.requer } : null,
    },
    objetivos: objectivesFor(def, ctx).map((o, i) => ({
      id: o.id,
      texto: o.texto,
      tipo: o.tipo || 'check',
      feito: _objetivos[i].feito,
      opcional: Boolean(o.opcional),
      // Passo de compromisso ainda travado (contratar, emitir, comprar, pagar): o texto diz por quê.
      bloqueado: _objetivos[i].bloqueado,
      janela: o.janela || null,
      naoPublicada: Boolean(o.naoPublicada),
      exigeEvidencia: o.tipo === 'situacao' ? EVIDENCIA_SITUACAO[o.campo] || null : null,
      valor: o.tipo === 'situacao' ? ctx.situacao[o.campo] : o.campo ? ctx.dados[o.campo] || '' : null,
      opcoes: o.tipo === 'situacao' ? SITUACAO[o.campo] : o.tipo === 'escolha' ? o.opcoes : null,
      acao: o.tipo === 'auto' && AUTO_ROUTE[o.regra] ? { rota: AUTO_ROUTE[o.regra][0], rotulo: AUTO_ROUTE[o.regra][1] } : null,
      dica: o.tipo === 'auto' ? autoHint(o.regra, ctx, _objetivos[i].feito) : o.tipo === 'situacao' ? 'Decisão externa registrada por você: a plataforma não consulta o sistema oficial.' : o.tipo === 'escolha' && o.campo === 'faseDua' ? 'A Fase 1 é só para nacionalidade estrangeira. Em qualquer fase, com título estrangeiro, o título precisa estar concluído até a data-limite da fase. Na Fase 1, confirme no portal que o seu mestrado tem vagas.' : o.tipo === 'escolha' && o.campo === 'rotaVisto' ? 'A escolha mostra só as etapas do caminho escolhido (consulado: Missões 5.1 a 5.9; na Espanha: Missões 7.10 a 7.12) e ajusta os documentos. Você pode mudar depois.' : null,
    })),
    documentos: (def.documentos || []).map((docId) => {
      const d = DOCUMENTS.find((x) => x.id === docId);
      return d ? { ...d, status: user.documents?.[docId] || 'pendente', statusLabel: DOC_STATUS_LABEL[user.documents?.[docId] || 'pendente'] } : null;
    }).filter(Boolean),
    fontes: (def.fontes || []).map(source).filter(Boolean),
    acoes: (def.acoes || []).map((a) => {
      if (a.tipo === 'oficial') return { ...a, url: sourceById(a.fonte)?.url };
      if (a.tipo === 'programa') return ctx.program ? { ...a, tipo: 'oficial', url: ctx.program.url } : { tipo: 'interna', rota: '/mestrados', rotulo: 'Defina seu mestrado primeiro' };
      if (a.tipo === 'canal-programa') return ctx.processo?.canal?.url ? { ...a, tipo: 'oficial', url: ctx.processo.canal.url } : { tipo: 'interna', rota: '/mestrados', rotulo: 'Canal do programa não publicado: confirme com a universidade' };
      return a;
    }),
    prazoDeclarado: mp.prazo || null,
    nota: mp.nota || '',
    anotacoes: mp.anotacoes || [],
    // Documentos da Carteira ligados a esta missão (rounds.js + catálogo): a central mostra o card de documentos.
    docsCarteira: DOCUMENTS.filter((d) => !d.agregado && (d.prepara === id || (d.missoesExtra || []).includes(id) || (def.documentos || []).includes(d.id))).length,
    naoAplicavelMarcado: Boolean(mp.naoAplicavel),
    ignoradaMarcada: Boolean(mp.ignorada),
    ...extra,
  };
}

// ---------- Mutações (validadas aqui, persistidas pela rota) ----------

export class JourneyError extends Error {
  // extra: dados para a interface (ex.: 428 com { confirmacao: { tipo, texto, rotulo } } pede confirmação ou evidência).
  constructor(status, message, extra = null) { super(message); this.status = status; this.extra = extra; }
}

// ---------- Transições críticas: admissão, matrícula paga e visto aprovado ----------
// Abrem rodadas inteiras (matrícula, visto, mudança). A plataforma não consulta os sistemas oficiais, então a API exige
// confirmação explícita e uma REFERÊNCIA escrita pelo estudante (nunca o arquivo: o upload está desligado no piloto).
export const EVIDENCIA_SITUACAO = {
  adjudicacao: { valores: ADMITIDO, rotulo: 'Referência da admissão: lista do DUA (data), número da solicitação ou e-mail da universidade' },
  matricula: { valores: ['vaga-confirmada', 'matriculado'], rotulo: 'Referência da matrícula paga: número da carta de pago ou recibo, valor e data' },
  visto: { valores: ['aprovado'], rotulo: 'Referência do visto aprovado: data da notificação, consulado e número da etiqueta do visto' },
};
const MIN_EVIDENCIA = 6;
/** @param {string} campo @param {string} valor @param {{ confirmo?: boolean, evidencia?: string }} [prova] */
export function requireEvidence(campo, valor, { confirmo, evidencia } = {}) {
  const regra = EVIDENCIA_SITUACAO[campo];
  if (!regra?.valores.includes(valor)) return null;
  const ref = String(evidencia || '').trim().slice(0, 200);
  if (confirmo !== true || ref.length < MIN_EVIDENCIA) {
    const rot = SITUACAO[campo].find(([v]) => v === valor)?.[1] || valor;
    throw new JourneyError(428, `Para registrar "${rot}", confirme e escreva a referência (${regra.rotulo}).`, {
      confirmacao: { tipo: 'evidencia', campo, valor, rotulo: regra.rotulo, texto: `"${rot}" libera as próximas rodadas. A Estuvia não confirma isso com a universidade nem com o consulado: fica registrado como declarado por você, com a referência que você escrever. Não envie o arquivo, ele fica com você.` },
    });
  }
  return ref;
}

function editable(user, jr, id) {
  const def = missionById(id);
  if (!def) throw new JourneyError(404, 'Missão não encontrada.');
  const state = missionState(def, buildContext(user, jr));
  return { def, state };
}

// Decisões externas são DECLARADAS pelo estudante (a plataforma não consulta os sistemas oficiais).
// Coerência mínima: matrícula e visto só avançam depois de uma admissão registrada (voltar ao
// estado inicial é sempre permitido, para corrigir um engano). O registro guarda a origem e a data.
export function setSituacao(jr, campo, valor, now = new Date(), prova = null) {
  if (!SITUACAO[campo]) throw new JourneyError(400, 'Situação desconhecida.');
  if (!SITUACAO[campo].some(([v]) => v === valor)) throw new JourneyError(400, 'Valor de situação inválido.');
  ensureJourney(jr);
  if (campo !== 'adjudicacao' && valor !== DEFAULT_SITUACAO[campo] && !ADMITIDO.includes(jr.situacao.adjudicacao)) {
    throw new JourneyError(409, campo === 'visto' ? 'Registre primeiro a admissão: o pedido de visto de estudante exige a carta de admissão.' : 'Registre primeiro a admissão para registrar a matrícula.');
  }
  // Sem vaga atribuída não existe matrícula/reserva: corrija a matrícula antes de registrar esse resultado.
  if (campo === 'adjudicacao' && !ADMITIDO.includes(valor) && jr.situacao.matricula !== DEFAULT_SITUACAO.matricula) {
    throw new JourneyError(409, 'Você tem uma matrícula ou reserva registrada. Volte a matrícula para "Não iniciada" antes de registrar um resultado sem vaga.');
  }
  // Reserva só existe para quem recebeu vaga numa opção que não é a 1ª preferência (O2 art. 14.7).
  if (campo === 'matricula' && valor === 'reservada' && jr.situacao.adjudicacao !== 'admitido-outra-opcao') {
    throw new JourneyError(409, 'A reserva serve para quem foi admitido em outra opção e quer continuar nas listas de maior preferência. Na 1ª preferência, a ação é a matrícula.');
  }
  // Pela API (prova presente) as transições críticas exigem confirmação e referência; repetir o mesmo valor não pede de novo.
  const evidencia = prova && jr.situacao[campo] !== valor ? requireEvidence(campo, valor, prova) : null;
  jr.situacao[campo] = valor;
  recordSituacao(jr, campo, valor, 'declarado', now, evidencia);
}

function recordSituacao(jr, campo, valor, origem, now, evidencia = null) {
  jr.situacaoRegistro = { ...(jr.situacaoRegistro || {}), [campo]: { valor, origem, em: now.toISOString(), ...(evidencia ? { evidencia } : {}) } };
}

// Fatos críticos que estão só declarados (sem referência): a jornada mostra um aviso permanente enquanto for assim.
export function declaredFacts(jr) {
  const out = [];
  for (const [campo, regra] of Object.entries(EVIDENCIA_SITUACAO)) {
    const valor = jr.situacao?.[campo];
    if (!regra.valores.includes(valor)) continue;
    const reg = jr.situacaoRegistro?.[campo] || {};
    out.push({ campo, valor, rotulo: SITUACAO[campo].find(([v]) => v === valor)?.[1], evidencia: reg.evidencia || null, em: reg.em || null, origem: reg.origem || 'declarado' });
  }
  return out;
}

// Rota do pedido de autorização (5.10): mudar de caminho muda prazos e documentos. Antes de ativar, a API mostra o
// resumo de riscos com as datas calculadas e pede confirmação; depois da entrada na Espanha, só com o motivo da revisão.
function confirmRoute(ctx, v, { confirmo, evidencia }) {
  const atual = ctx.dados.rotaVisto || null;
  if (!v || v === atual) return;
  const inicio = ctx.journey.inicioAulas || null;
  const limite = inicio ? addCalendarMonths(inicio, -2) : null;
  const entrada = ctx.dados.dataEntrada || ctx.dados.dataChegadaPrevista || null;
  const prazoEsp = entrada ? addDays(entrada, 28) : null;
  const doisMeses = limite ? ` Pela regra geral, pelo menos 2 meses antes do início dos estudos: até ${fmtDate(limite)} (aulas em ${fmtDate(inicio)}).` : ' Informe o início das aulas na jornada para ver as datas calculadas.';
  const resumo = v === 'espanha'
    ? `Pedir já na Espanha: você entra como turista e pede a autorização na Oficina de Extranjería ${localize('{deProvincia}', ctx)} ou pela sede eletrônica (Mercurio). ${prazoEsp ? `Com a entrada em ${fmtDate(entrada)}, apresente o pedido até ${fmtDate(prazoEsp)} (estimativa conservadora: 28 dias depois da entrada).` : 'Apresente o pedido nos primeiros 30 dias depois da entrada.'}${doisMeses} Se perder o prazo ou o pedido for negado, terá de sair da Espanha ao fim da estadia de turista. Sem resposta em 2 meses, o pedido é considerado negado (O6). Enquanto o pedido é analisado, a sua situação legal fica prorrogada até a resolução (RD 1155/2024, art. 54.3; O38).`
    : `Pedir no consulado: ${limite ? `peça o visto até ${fmtDate(limite)} (2 meses antes das aulas em ${fmtDate(inicio)}).` : 'peça o visto pelo menos 2 meses antes do início das aulas.'} ${VISTO_PRAZOS_TEXTO} O atestado médico é exigido (O6).`;
  if (ctx.dados.dataEntrada) {
    const motivo = String(evidencia || '').trim().slice(0, 200);
    if (confirmo !== true || motivo.length < MIN_EVIDENCIA) {
      throw new JourneyError(428, 'Você já registrou a entrada na Espanha: trocar o caminho do pedido exige uma revisão explícita.', { confirmacao: { tipo: 'evidencia', rotulo: 'Motivo da revisão: o que mudou e com quem você confirmou (Oficina de Extranjería, consulado)', texto: `Você já está na Espanha desde ${fmtDate(ctx.dados.dataEntrada)}. ${resumo}` } });
    }
    ctx.journey.dados.rotaRevisao = { de: atual || 'consulado', para: v, motivo, em: new Date().toISOString() };
    return;
  }
  if (confirmo !== true) throw new JourneyError(428, 'Confirme o caminho do pedido depois de ler os riscos e as datas.', { confirmacao: { tipo: 'confirmar', texto: resumo } });
}

/**
 * @param {any} user
 * @param {any} jr
 * @param {string} missionId
 * @param {string} objId
 * @param {{ feito?: boolean, valor?: any, confirmo?: boolean, evidencia?: string }} mudanca
 * @param {{ exigirProva?: boolean, now?: Date }} [opts] pela API: transições críticas e a troca da rota 5.10 pedem confirmação
 */
export function setObjective(user, jr, missionId, objId, { feito, valor, confirmo, evidencia }, { exigirProva = false, now = new Date() } = {}) {
  const { def, state } = editable(user, jr, missionId);
  const ctx = buildContext(user, jr, now);
  const obj = objectivesFor(def, ctx).find((o) => o.id === objId);
  if (!obj) throw new JourneyError(404, 'Objetivo não encontrado.');
  if (state.status === 'nao-aplicavel') throw new JourneyError(409, 'Esta missão não se aplica ao seu perfil.');
  if (state.status === 'concluida') throw new JourneyError(409, 'Missão concluída. Reabra-a para editar.');
  // Situações externas podem ser registradas mesmo com dependência pendente (a decisão aconteceu).
  if (obj.tipo === 'situacao') return setSituacao(jr, obj.campo, valor, new Date(), exigirProva ? { confirmo, evidencia } : null);
  if (state.status === 'bloqueada') throw new JourneyError(409, 'Esta missão está bloqueada. Conclua as dependências primeiro.');
  if (obj.tipo === 'auto') throw new JourneyError(400, 'Este objetivo é verificado automaticamente pela plataforma.');
  // Pesquisar ≠ contratar: o passo de compromisso só abre depois da condição (ou com o risco aceito na missão).
  if (obj.gate && (feito || valor) && !gateOpen(obj.gate, ctx, ctx.missions[missionId])) {
    throw new JourneyError(409, `${GATES[obj.gate].texto} Se quiser adiantar mesmo assim, use "Quero adiantar mesmo assim" na missão e confirme o risco.`);
  }
  if (obj.recorrente && feito && obj.naoPublicada) throw new JourneyError(409, `Esta lista ainda não foi publicada: o prazo para agir começa em ${fmtDate(obj.janela.inicio)}.`);
  if (obj.tipo === 'escolha' && valor && !obj.opcoes.some(([k]) => k === String(valor))) throw new JourneyError(400, 'Opção inválida.');
  if (obj.campo === 'rotaVisto' && exigirProva) confirmRoute(ctx, String(valor || ''), { confirmo, evidencia });

  const journey = ensureJourney(jr);
  const mp = (journey.missions[missionId] ??= { objetivos: {} });
  mp.objetivos ??= {};
  mp.iniciadaEm ??= new Date().toISOString();

  if (obj.tipo === 'data') {
    if (valor && !isCalendarDate(valor)) throw new JourneyError(400, 'Data inválida.');
    // A data de entrada (Missão 7.1) conta o prazo legal da TIE: mesma validação do registro da chegada.
    if (valor && obj.campo === 'dataEntrada') validEntry(valor, new Date());
    if (valor) journey.dados[obj.campo] = valor;
    else delete journey.dados[obj.campo];
  } else if (obj.tipo === 'escolha') {
    const v = String(valor || '');
    if (v && !obj.opcoes.some(([k]) => k === v)) throw new JourneyError(400, 'Opção inválida.');
    if (v && obj.campo === 'faseDua') {
      const proc = processFor(user, jr);
      const f = proc?.fases.find((x) => String(x.fase) === v);
      if (f?.perfil.status === 'nao') throw new JourneyError(409, f.perfil.texto);
    }
    if (v) journey.dados[obj.campo] = v;
    else delete journey.dados[obj.campo];
  } else if (obj.tipo === 'texto') {
    const v = String(valor || '').trim().slice(0, 300);
    if (v) journey.dados[obj.campo] = v;
    else delete journey.dados[obj.campo];
  } else if (feito) mp.objetivos[objId] = new Date().toISOString();
  else delete mp.objetivos[objId];
}

export function completeMission(user, jr, missionId, confirmo, evidencia) {
  const { state } = editable(user, jr, missionId);
  if (!confirmo) throw new JourneyError(400, 'Confirme que realizou o procedimento.');
  // Envio duplicado (clique duplo, nova tentativa): não regrava a data nem a evidência.
  if (state.status === 'concluida') throw new JourneyError(409, 'Esta missão já está concluída.');
  const ev = EVIDENCE[missionId];
  const ref = String(evidencia || '').trim().slice(0, 200);
  if (ev?.obrigatoria && !ref && state.podeConcluir) throw new JourneyError(400, `Registre a evidência: ${ev.rotulo}.`);
  if (!state.podeConcluir) {
    throw new JourneyError(409, state.status === 'bloqueada' ? 'Missão bloqueada por dependências.' : 'Conclua todos os objetivos antes de finalizar a missão.');
  }
  const mp = (ensureJourney(jr).missions[missionId] ??= { objetivos: {} });
  mp.concluidaEm = new Date().toISOString();
  mp.aguardando = false;
  if (ref) mp.evidencia = ref;
}

export function reopenMission(user, jr, missionId) {
  const { state } = editable(user, jr, missionId);
  if (state.status !== 'concluida') throw new JourneyError(409, 'A missão não está concluída.');
  const mp = ensureJourney(jr).missions[missionId];
  // Marcada pela resposta "Sim, já tenho": reabrir aqui seria desfeito pela própria resposta.
  if (mp.requisitoAtendido) throw new JourneyError(409, 'Esta missão foi marcada pela sua resposta em "O que eu já tenho" (Meu perfil). Corrija a resposta lá para reabri-la.');
  delete mp.concluidaEm;
  delete mp.declarada;
  delete mp.requisitoAtendido;
  if (mp.automatica) { delete mp.automatica; mp.reaberta = true; }
}

// Requisitos que o estudante já atende (ex.: passaporte válido): a missão deixa de ser pendência,
// registrada como "requisito já atendido". Idempotente; mudar a resposta desfaz só o que ela marcou.
export function applyRequirements(user, jr, now = new Date()) {
  ensureJourney(jr);
  const answers = user.requisitos || {};
  for (const r of REQUIREMENTS) {
    const ok = answers[r.id] === 'tenho' && (!r.somenteNaEspanha || Boolean(jr.dados.dataEntrada));
    for (const id of r.missoes) {
      const mp = jr.missions[id];
      if (ok && !mp?.concluidaEm) Object.assign(mp_(jr, id), { concluidaEm: now.toISOString(), requisitoAtendido: true, aguardando: false });
      else if (!ok && mp?.requisitoAtendido) { delete mp.concluidaEm; delete mp.requisitoAtendido; }
    }
  }
  completeAutoMissions(user, jr, now);
}

// Missões feitas só de objetivos automáticos (1.1 perfil, 1.5 planejamento financeiro, 9.1, 9.3...):
// quando liberadas e com tudo cumprido pelos dados, concluem sozinhas. Pedir "Confirmo e concluir"
// depois de o sistema já ter verificado tudo parecia que nada tinha sido registrado. Missão reaberta
// pelo estudante (mp.reaberta) não volta a ser concluída automaticamente.
const AUTO_ONLY = () => ROUNDS.flatMap((r) => r.missoes.map((m) => ({ ...m, rodada: r.numero }))).filter((d) => d.objetivos?.length && d.objetivos.every((o) => o.tipo === 'auto'));
export function completeAutoMissions(user, jr, now = new Date()) {
  ensureJourney(jr);
  const ctx = buildContext(user, jr);
  let changed = false;
  for (const def of AUTO_ONLY()) {
    const mp = jr.missions[def.id];
    // Conclusão automática de missão que voltou a depender de outra (ex.: regra de ordem nova): desfaz,
    // para o caminho continuar em sequência. Conclusões feitas pelo estudante nunca são tocadas.
    if (mp?.automatica) {
      const saved = mp.concluidaEm;
      delete mp.concluidaEm;
      if (missionState(def, buildContext(user, jr)).status === 'bloqueada') { delete mp.automatica; changed = true; } else mp.concluidaEm = saved;
      continue;
    }
    if (mp?.concluidaEm || mp?.reaberta) continue;
    const state = missionState(def, ctx);
    if (!state.podeConcluir || state.status === 'concluida') continue;
    Object.assign(mp_(jr, def.id), { concluidaEm: now.toISOString(), automatica: true, aguardando: false });
    changed = true;
  }
  // Missão de passo opcional quando o dado já existe (1.2 "Explorar universidades" para quem já escolheu
  // o mestrado no onboarding): conclui sozinha, para não pedir uma exploração que já aconteceu.
  for (const def of SKIPPABLE()) {
    const mp = jr.missions[def.id];
    if (mp?.concluidaEm || mp?.reaberta || !AUTO_RULES[def.concluiSozinhaSe]?.(ctx)) continue;
    if (missionState(def, ctx).status === 'bloqueada') continue;
    Object.assign(mp_(jr, def.id), { concluidaEm: now.toISOString(), automatica: true, aguardando: false });
    changed = true;
  }
  return changed;
}
const SKIPPABLE = () => ROUNDS.flatMap((r) => r.missoes.map((m) => ({ ...m, rodada: r.numero }))).filter((d) => d.concluiSozinhaSe);

export const EXECUCAO = ['nao-comecei', 'fazendo', 'ajuda'];
const mp_ = (jr, id) => (ensureJourney(jr).missions[id] ??= { objetivos: {} });

/**
 * @param {any} user
 * @param {any} jr
 * @param {string} missionId
 * @param {{ aguardando?: boolean, naoAplicavel?: boolean, prazo?: string|null, nota?: string, execucao?: string|null, ignorada?: boolean, aceitarRisco?: boolean, confirmo?: boolean, evidencia?: string }} flags
 */
export function setMissionFlags(user, jr, missionId, { aguardando, naoAplicavel, prazo, nota, execucao, ignorada, aceitarRisco, confirmo, evidencia }) {
  const { def, state } = editable(user, jr, missionId);
  // "Quero adiantar mesmo assim": confirmação de risco explícita, registrada com o texto que o estudante leu.
  if (aceitarRisco !== undefined) {
    if (!def.riscoAntecipar) throw new JourneyError(400, 'Esta missão não tem passos de compromisso para adiantar.');
    if (state.status === 'bloqueada') throw new JourneyError(409, 'Esta missão ainda está bloqueada. Conclua os pré-requisitos primeiro.');
    const mpr = mp_(jr, missionId);
    if (!aceitarRisco) delete mpr.riscoAceito;
    else {
      if (confirmo !== true) throw new JourneyError(428, 'Leia e confirme o risco antes de adiantar.', { confirmacao: { tipo: 'confirmar', texto: def.riscoAntecipar } });
      mpr.riscoAceito = { em: new Date().toISOString(), texto: def.riscoAntecipar };
    }
  }
  // Missão bloqueada: o conteúdo ainda não foi liberado, então nada pode ser registrado nela.
  if (state.status === 'bloqueada') throw new JourneyError(409, 'Esta missão ainda está bloqueada. Conclua os pré-requisitos primeiro.');
  if (ignorada !== undefined) {
    if (!def.opcional) throw new JourneyError(400, 'Só missões opcionais podem ser ignoradas.');
    if (state.status === 'concluida') throw new JourneyError(409, 'Missão concluída. Reabra-a antes.');
    mp_(jr, missionId).ignorada = Boolean(ignorada);
  }
  const mp = (ensureJourney(jr).missions[missionId] ??= { objetivos: {} });
  if (aguardando !== undefined) {
    if (!def.aguardavel) throw new JourneyError(400, 'Esta missão não depende de terceiros.');
    if (['bloqueada', 'concluida', 'nao-aplicavel'].includes(state.status) && aguardando) throw new JourneyError(409, 'Não é possível marcar como aguardando neste estado.');
    mp.aguardando = Boolean(aguardando);
  }
  if (naoAplicavel !== undefined) {
    if (!def.condicional && !def.opcional && !state.dispensavel) throw new JourneyError(400, 'Esta missão é necessária para o seu perfil.');
    // Idioma não confirmado na ficha (2.5): dispensar só com a referência de quem confirmou. Nunca em silêncio.
    if (naoAplicavel && state.dispensavel) {
      const ref = String(evidencia || '').trim().slice(0, 200);
      if (confirmo !== true || ref.length < MIN_EVIDENCIA) {
        throw new JourneyError(428, 'Para dispensar o certificado, escreva quem confirmou e quando.', { confirmacao: { tipo: 'evidencia', rotulo: 'Quem confirmou que o certificado não é exigido (coordenação, e-mail, data)', texto: 'Se o mestrado exigir certificado de espanhol (DELE ou SIELE) e você não tiver, a candidatura pode não valer. Dispense só com a confirmação da coordenação por escrito: ela fica registrada aqui como declarada por você.' } });
      }
      mp.dispensaRef = ref;
    }
    if (!naoAplicavel) delete mp.dispensaRef;
    mp.naoAplicavel = Boolean(naoAplicavel);
    if (mp.naoAplicavel) mp.aguardando = false;
  }
  if (prazo !== undefined) {
    if (def.prazo?.tipo !== 'usuario') throw new JourneyError(400, 'Esta missão não aceita prazo declarado.');
    if (prazo && !isCalendarDate(prazo)) throw new JourneyError(400, 'Data inválida.');
    if (prazo) mp.prazo = prazo;
    else delete mp.prazo;
  }
  if (nota !== undefined) mp.nota = String(nota).slice(0, 500);
  // Registro do estudante sobre a execução (não conclui nada sozinho).
  if (execucao !== undefined) {
    if (execucao && !EXECUCAO.includes(execucao)) throw new JourneyError(400, 'Estado de execução inválido.');
    if (execucao) { mp.execucao = execucao; if (execucao === 'fazendo') mp.iniciadaEm ??= new Date().toISOString(); } else delete mp.execucao;
  }
}

// ---------- Anotações da missão (só do estudante: lembretes, tarefas e "preciso de ajuda") ----------
// Não contam como objetivo nem concluem nada: são o caderno do estudante dentro da missão.

export const NOTE_TYPES = { nota: 'Anotação', tarefa: 'Tarefa', ajuda: 'Preciso de ajuda' };
export const MAX_NOTES = 40;

// Missão bloqueada: o conteúdo ainda não foi liberado, então não recebe anotações novas
// (as que já existem continuam editáveis se ela voltar a bloquear após uma reabertura).
export function assertMissionOpen(user, jr, missionId) {
  const { state } = editable(user, jr, missionId);
  if (state.status === 'bloqueada') throw new JourneyError(409, 'Esta missão ainda está bloqueada. Conclua os pré-requisitos primeiro.');
}

function noteTarget(jr, missionId) {
  if (!missionById(missionId)) throw new JourneyError(404, 'Missão não encontrada.');
  const mp = mp_(jr, missionId);
  mp.anotacoes ??= [];
  return mp.anotacoes;
}

export function addNote(jr, missionId, { texto, tipo = 'nota' }, id, now = new Date()) {
  const list = noteTarget(jr, missionId);
  if (!NOTE_TYPES[tipo]) throw new JourneyError(400, 'Tipo de anotação inválido.');
  const t = String(texto || '').trim().slice(0, 500);
  if (!t) throw new JourneyError(400, 'Escreva a anotação.');
  if (list.length >= MAX_NOTES) throw new JourneyError(409, `Limite de ${MAX_NOTES} anotações nesta missão. Apague as que não precisa mais.`);
  const note = { id, tipo, texto: t, feito: false, criadaEm: now.toISOString() };
  list.unshift(note);
  return note;
}

/**
 * @param {any} jr
 * @param {string} missionId
 * @param {string} noteId
 * @param {{ texto?: string, tipo?: string, feito?: boolean }} mudanca
 * @param {Date} [now]
 */
export function updateNote(jr, missionId, noteId, { texto, tipo, feito }, now = new Date()) {
  const note = noteTarget(jr, missionId).find((n) => n.id === noteId);
  if (!note) throw new JourneyError(404, 'Anotação não encontrada.');
  if (tipo !== undefined) {
    if (!NOTE_TYPES[tipo]) throw new JourneyError(400, 'Tipo de anotação inválido.');
    note.tipo = tipo;
  }
  if (texto !== undefined) {
    const t = String(texto).trim().slice(0, 500);
    if (!t) throw new JourneyError(400, 'A anotação não pode ficar vazia.');
    note.texto = t;
  }
  if (feito !== undefined) {
    note.feito = Boolean(feito);
    if (note.feito) note.feitaEm = now.toISOString();
    else delete note.feitaEm;
  }
  note.atualizadaEm = now.toISOString();
  return note;
}

export function deleteNote(jr, missionId, noteId) {
  const list = noteTarget(jr, missionId);
  const i = list.findIndex((n) => n.id === noteId);
  if (i < 0) throw new JourneyError(404, 'Anotação não encontrada.');
  list.splice(i, 1);
}

// ---------- Progresso anterior e chegada (fatos declarados pelo estudante, com confirmação) ----------

// A entrada acontece na Espanha: "hoje" é a data de Madri (à frente do UTC e do Brasil).
function validEntry(dataEntrada, now) {
  if (!isCalendarDate(dataEntrada || '')) throw new JourneyError(400, 'Informe a data de entrada na Espanha.');
  if (dataEntrada > todayMadrid(now)) throw new JourneyError(400, 'A data de entrada não pode estar no futuro.');
  // Mais de 5 anos atrás é quase sempre erro de digitação (1901, 2002…) e zeraria o prazo da TIE.
  const limite = new Date(now); limite.setFullYear(limite.getFullYear() - 5);
  if (dataEntrada < limite.toISOString().slice(0, 10)) throw new JourneyError(400, 'Confira a data de entrada: ela está há mais de 5 anos.');
}

// Registra etapas já cumpridas fora da Estuvia. Nunca rebaixa uma situação nem desfaz conclusões.
/**
 * @param {any} user
 * @param {any} jr
 * @param {string} etapa
 * @param {{ dataEntrada?: string, confirmo?: boolean, evidencia?: string, exigirProva?: boolean }} [opts]
 * @param {Date} [now]
 */
export function declarePriorProgress(user, jr, etapa, { dataEntrada, confirmo, evidencia, exigirProva = false } = {}, now = new Date()) {
  if (!confirmo) throw new JourneyError(400, 'Confirme que estas etapas já foram realizadas.');
  const idx = PRIOR_STAGES.findIndex((s) => s.id === etapa);
  if (idx < 0) throw new JourneyError(400, 'Etapa desconhecida.');
  const stages = PRIOR_STAGES.slice(0, idx + 1);
  if (stages.some((s) => s.exigeDataEntrada)) validEntry(dataEntrada, now);
  // Admissão, matrícula e visto declarados de uma vez abrem várias rodadas: pela API, pedem a referência escrita.
  const criticos = stages.flatMap((st) => Object.entries(st.situacao || {})).filter(([c, v]) => EVIDENCIA_SITUACAO[c]?.valores.includes(v) && jr.situacao?.[c] !== v);
  let ref = null;
  if (exigirProva && criticos.length) {
    ref = String(evidencia || '').trim().slice(0, 200);
    if (ref.length < MIN_EVIDENCIA) {
      const nomes = criticos.map(([c, v]) => SITUACAO[c].find(([x]) => x === v)?.[1]).join(', ');
      throw new JourneyError(428, `Para declarar ${nomes}, escreva as referências.`, { confirmacao: { tipo: 'evidencia', rotulo: criticos.map(([c]) => EVIDENCIA_SITUACAO[c].rotulo).join(' · '), texto: `Você vai declarar: ${nomes}. Isso libera as rodadas seguintes sem missões feitas na Estuvia. Fica registrado como declarado por você, com as referências que escrever (não envie arquivos).` } });
    }
  }
  ensureJourney(jr);
  const iso = now.toISOString();
  const marcadas = [];
  // O que o estudante acabou de declarar vale mais que a etapa: "preciso solicitar o passaporte" não
  // vira passaporte pronto. E "já escolhi meu mestrado" só conclui a 1.3 quando há programa definido.
  const answers = user?.requisitos || {};
  const skip = new Set(REQUIREMENTS.filter((r) => ['preciso', 'nao', 'aguardando'].includes(answers[r.id])).flatMap((r) => r.missoes));
  if (!jr.programaId) skip.add('1.3');
  for (const st of stages) {
    for (const [campo, valor] of Object.entries(st.situacao || {})) {
      if (situacaoRank(campo, valor) > situacaoRank(campo, jr.situacao[campo])) { jr.situacao[campo] = valor; recordSituacao(jr, campo, valor, 'progresso-anterior', now, EVIDENCIA_SITUACAO[campo]?.valores.includes(valor) ? ref : null); }
    }
    for (const id of st.missoes) {
      if (skip.has(id)) continue;
      const mp = mp_(jr, id);
      if (mp.concluidaEm) continue;
      Object.assign(mp, { concluidaEm: iso, declarada: true, aguardando: false });
      marcadas.push(id);
    }
  }
  if (stages.some((s) => s.exigeDataEntrada)) jr.dados.dataEntrada = dataEntrada;
  jr.progressoAnterior = { etapa, em: iso, missoes: marcadas.length };
  return marcadas;
}

// Chegada à Espanha: ativa as Rodadas 7 e 8 (o prazo da TIE conta a partir da entrada).
export function registerArrival(user, jr, { dataEntrada, confirmo }, now = new Date()) {
  if (!confirmo) throw new JourneyError(400, 'Confirme que você já entrou na Espanha.');
  validEntry(dataEntrada, now);
  const ctx = buildContext(user, jr, now);
  const visto = missionState(missionById('5.9'), ctx);
  // No pedido feito já na Espanha (Missão 5.10) a pessoa entra sem visto: a chegada vem antes do pedido.
  if (ctx.rota !== 'espanha' && ctx.situacao.visto !== 'aprovado' && visto.status !== 'concluida') {
    throw new JourneyError(409, 'Registre primeiro a aprovação do visto (situação da jornada ou Missão 5.9).');
  }
  ensureJourney(jr).dados.dataEntrada = dataEntrada;
  // Visto aprovado declarado na situação + entrada confirmada: a conferência do visto (5.9) já
  // aconteceu fora da plataforma. Sem isso a 7.1 (que depende da 5.9) ficaria bloqueada.
  if (ctx.rota !== 'espanha' && visto.status !== 'concluida' && visto.status !== 'nao-aplicavel') {
    const mp = mp_(jr, '5.9');
    Object.assign(mp, { concluidaEm: now.toISOString(), declarada: true, aguardando: false });
  }
}

// ---------- Registro idempotente de desbloqueios (UnlockEvent) ----------
// Compara o estado calculado com o histórico da jornada e acrescenta só o que é novo.
export function recordUnlocks(jr, journey, now = new Date()) {
  ensureJourney(jr);
  const known = new Set(jr.desbloqueios.map((e) => e.entidade));
  const novos = [];
  const add = (entidade, tipo, motivo) => {
    if (known.has(entidade)) return;
    known.add(entidade);
    novos.push({ entidade, tipo, motivo, em: now.toISOString() });
  };
  for (const r of journey.rodadas) {
    if (r.desbloqueada) add('rodada:' + r.numero, 'rodada', r.desbloqueio.motivo);
    for (const m of r.missoes) {
      if (!['bloqueada', 'nao-aplicavel'].includes(m.status)) add('missao:' + m.id, 'missao', m.conclusao === 'requisito-atendido' ? 'requisito-atendido' : m.declarada ? 'progresso-anterior' : m.trilha && !r.desbloqueada ? 'trilha-paralela' : 'pre-requisitos');
    }
  }
  jr.desbloqueios.push(...novos);
  return novos;
}

// ---------- O que o navegador pode ver ----------
// Rodada bloqueada: só a visão geral e as missões de trilhas paralelas; as demais ficam ocultas.
export function journeyForClient(j) {
  return {
    ...j,
    rodadas: j.rodadas.map((r) => {
      if (r.desbloqueada) return r;
      const visiveis = r.missoes.filter((m) => m.trilha || m.status === 'concluida');
      return { ...r, missoes: visiveis, ocultas: r.missoes.length - visiveis.length };
    }),
  };
}

// Missão bloqueada: nome, objetivo resumido e o que falta — sem guia, checklist nem ferramentas.
export function missionForClient(user, jr, id, now = new Date()) {
  const d = missionDetail(user, jr, id, now);
  if (!d || d.status !== 'bloqueada') return d;
  const def = d.definicao;
  const lock = roundUnlock(def.rodada, buildContext(user, jr, now));
  return {
    id: d.id, label: d.label, titulo: d.titulo, status: d.status, statusLabel: d.statusLabel, codigo: d.codigo,
    rodada: def.rodada, bloqueada: true, trilha: d.trilha, prazo: d.prazo, bloqueadaPor: d.bloqueadaPor, bloqueioExterno: d.bloqueioExterno,
    previa: { resumo: def.resumo, objetivo: def.objetivo, rodadaTitulo: def.rodadaTitulo, rodadaSigla: def.rodadaSigla, rodadaBanner: def.rodadaBanner, tempoEstimado: def.tempoEstimado },
    rodadaDesbloqueio: lock.desbloqueada ? null : { texto: lock.texto, faltam: lock.faltam, acao: lock.acao },
  };
}

// Eventos para feedback visual, comparando o estado antes e depois de uma mutação.
export function diffEvents(before, after, missionId) {
  /** @type {Array<{ tipo: string, journeyId?: string, [campo: string]: any }>} */
  const events = [];
  const flat = (j) => j.rodadas.flatMap((r) => r.missoes);
  const mb = missionId && flat(before).find((m) => m.id === missionId);
  const ma = missionId && flat(after).find((m) => m.id === missionId);
  if (ma && mb?.status !== 'concluida' && ma.status === 'concluida') {
    const def = missionById(missionId);
    const round = after.rodadas.find((r) => r.numero === ma.rodada);
    events.push({ tipo: 'missao-concluida', id: missionId, label: ma.label, titulo: ma.titulo, resultado: def?.resultado || def?.criterio || null, rodada: ma.rodada, progressoRodada: round?.progresso ?? null });
  }
  after.rodadas.forEach((r, i) => {
    if (before.rodadas[i].status !== 'concluida' && r.status === 'concluida') events.push({ tipo: 'rodada-concluida', numero: r.numero, sigla: r.sigla, titulo: r.titulo, conclusao: r.conclusao });
  });
  after.rodadas.forEach((r, i) => {
    if (!before.rodadas[i].desbloqueada && r.desbloqueada) events.push({ tipo: 'rodada-desbloqueada', numero: r.numero, sigla: r.sigla, titulo: r.titulo, etapa: r.etapa, banner: r.banner });
  });
  after.marcos.forEach((m, i) => {
    if (m.conquistado && !before.marcos[i].conquistado) events.push({ tipo: 'marco', id: m.id, titulo: m.titulo, icone: m.icone });
  });
  const open = (m) => !['bloqueada', 'nao-aplicavel'].includes(m.status);
  const beforeOpen = new Set(flat(before).filter(open).map((m) => m.id));
  const desbloqueadas = flat(after).filter((m) => open(m) && m.status !== 'concluida' && !beforeOpen.has(m.id));
  if (desbloqueadas.length) events.push({ tipo: 'desbloqueio', missoes: desbloqueadas.map((m) => ({ id: m.id, label: m.label, titulo: m.titulo, rodada: m.rodada })) });
  const criticasAntes = new Set(flat(before).filter((m) => m.prioridade === 'critica').map((m) => m.id));
  const novasCriticas = flat(after).filter((m) => m.prioridade === 'critica' && !criticasAntes.has(m.id));
  if (novasCriticas.length) events.push({ tipo: 'urgente', missoes: novasCriticas.map((m) => ({ id: m.id, label: m.label, titulo: m.titulo })) });
  for (const e of events) e.journeyId = after.id;
  return events;
}
