// Calendário oficial do DUA (másteres) guardado no conteúdo, com fonte e data de conferência.
//
// O Radar lê a página oficial todos os dias (server/radar/connectors/dua-calendar.js), mas em produção a
// importação depende da tarefa local (a Junta bloqueia a Vercel). Para a jornada nunca ficar sem as datas
// já publicadas, as fases conferidas à mão ficam aqui e são usadas quando o Radar ainda não tem a mesma fase
// confirmada. O que não está publicado NÃO entra: as Fases 2 e 3 de 2027/28 ficam em `naoPublicadas`.
//
// Fonte O40 (sources.js), conferida em 15/12/2026: a página mostra a Fase 1 do curso 2027/2028 com datas e as
// Fases 2 e 3 como "Pendiente de publicación". O 3º prazo da Fase 1 é só "pago a cuenta" (sem reserva):
// na última lista não existe reserva (O1 art. 6.6).

export const DUA_CALENDAR_REVIEWED = '2026-12-15';
const PROC = 'dua-masteres';

const ev = (curso, fase, tipo, ordem, rotulo, inicio, fim, textoOriginal) => ({
  id: `${PROC}:${curso}:F${fase}:${tipo}:${ordem}`, procedimentoId: PROC, anoAcademico: curso, fase, tipo, ordem, rotulo, inicio, fim,
  textoOriginal, sourceId: 'dua-calendario', fonte: 'O40', confirmacao: 'confirmado', origem: 'conteudo', revisadoEm: DUA_CALENDAR_REVIEWED,
});

const C = '2027/2028';
export const DUA_OFFICIAL = {
  [C]: {
    fonte: 'O40',
    revisadoEm: DUA_CALENDAR_REVIEWED,
    naoPublicadas: [2, 3],
    windows: [{
      id: `${PROC}:${C}:F1`, procedimentoId: PROC, anoAcademico: C, fase: 1, publico: 'estrangeiros', titulo: 'PRIMERA FASE (Exclusivamente para estudiantes extranjeros)',
      abertura: '2027-01-13', encerramento: '2027-01-29', fusoHorario: 'Europe/Madrid', confirmacao: 'confirmado',
      textoOriginal: 'Desde el día 13 (a lo largo del día) al 29 de enero de 2027.', sourceId: 'dua-calendario', fonte: 'O40', origem: 'conteudo', revisadoEm: DUA_CALENDAR_REVIEWED,
    }],
    events: [
      ev(C, 1, 'pagamento-titulo', 2, 'Fecha límite para haber abonado los derechos de expedición del título o equivalente', '2027-01-29', '2027-01-29', '29 de enero'),
      ev(C, 1, 'avaliacao', 3, 'Proceso de evaluación de las solicitudes', null, '2027-02-15', 'Hasta el 15 de febrero'),
      ev(C, 1, 'adjudicacao', 4, 'Publicación de la primera lista de adjudicación', '2027-02-19', '2027-02-19', '19 de febrero'),
      ev(C, 1, 'reclamacao', 5, 'Plazo de alegaciones, revisión o reclamaciones', '2027-02-19', '2027-02-23', 'Del 19 al 23 de febrero'),
      ev(C, 1, 'confirmacao', 6, 'Primer plazo de pago a cuenta, de reserva de plaza y/o confirmación de lista de espera', '2027-02-19', '2027-02-23', 'Del 19 al 23 de febrero'),
      ev(C, 1, 'adjudicacao', 7, 'Publicación de la segunda lista de adjudicación', '2027-03-12', '2027-03-12', '12 de marzo'),
      ev(C, 1, 'reclamacao', 8, 'Plazo de alegaciones, revisión o reclamaciones', '2027-03-12', '2027-03-16', 'Del 12 al 16 de marzo'),
      ev(C, 1, 'confirmacao', 9, 'Segundo plazo de pago a cuenta, de reserva de plaza y/o confirmación de lista de espera', '2027-03-12', '2027-03-16', 'Del 12 al 16 de marzo'),
      ev(C, 1, 'adjudicacao', 10, 'Publicación de la tercera y última lista de adjudicación', '2027-04-06', '2027-04-06', '6 de abril'),
      ev(C, 1, 'reclamacao', 11, 'Plazo de alegaciones, revisión o reclamaciones', '2027-04-06', '2027-04-08', 'Del 6 al 8 de abril'),
      ev(C, 1, 'confirmacao', 12, 'Tercero y último plazo de pago a cuenta', '2027-04-06', '2027-04-08', 'Del 6 al 8 de abril'),
    ],
  },
};

// Referência do ciclo 2026/27 (O1/O2, calendário oficial daquele curso, lido pelo Radar): data da 1ª lista de
// adjudicação de cada fase. Serve SÓ para estimar o risco do visto quando a fase do ano da jornada ainda não foi
// publicada, e sempre aparece rotulada como referência de outro ciclo, nunca como data oficial.
export const PRIMEIRA_LISTA_REFERENCIA = { ciclo: '2026/27', fonte: 'O2', 2: '2026-07-22', 3: '2026-09-29' };

/** Une o calendário do Radar com o oficial guardado aqui: a fase que o Radar já confirmou vale; senão, a daqui. */
export function mergeOfficialCalendar(curso, cal = { windows: [], events: [] }) {
  const off = DUA_OFFICIAL[curso];
  if (!off) return cal;
  const radarFases = new Set(cal.windows.map((w) => Number(w.fase)));
  const add = (x) => !radarFases.has(Number(x.fase));
  return { windows: [...cal.windows, ...off.windows.filter(add)], events: [...cal.events, ...off.events.filter(add)] };
}

const ORDINAL = ['1ª', '2ª', '3ª', '4ª', '5ª', '6ª'];
const fmt = (iso) => iso.split('-').reverse().join('/');

/**
 * Janelas de ação depois de cada lista (pago a cuenta, reserva, confirmação da lista de espera), em ordem.
 * Uma por adjudicação: é o que a Missão 3.10 transforma em confirmações recorrentes.
 */
export function confirmationRounds(cal, fase) {
  const ev = cal.events.filter((e) => Number(e.fase) === Number(fase) && e.tipo === 'confirmacao' && (e.fim || e.inicio)).sort((a, b) => a.ordem - b.ordem);
  return ev.map((e, i) => {
    const ultima = i === ev.length - 1;
    const resultas = /resulta/i.test(e.rotulo);
    return {
      id: `adj-${fase}-${i + 1}`,
      n: i + 1,
      fase: Number(fase),
      inicio: e.inicio || e.fim,
      fim: e.fim || e.inicio,
      ultima,
      semReserva: ultima || resultas || /[uú]ltimo plazo de pago/i.test(e.rotulo),
      rotulo: e.rotulo,
      titulo: `${ORDINAL[i] || `${i + 1}ª`} ${resultas ? 'lista de resultas' : 'adjudicação'} da Fase ${fase}: agir de ${fmt(e.inicio || e.fim)} a ${fmt(e.fim || e.inicio)}`,
      fonte: e.fonte || 'dua-calendario',
    };
  });
}

/**
 * Prazos oficiais de uma jornada a partir do calendário (Radar + conteúdo). Sem fase declarada, só datas futuras.
 * Cada prazo aponta para a missão onde a ação acontece; a confirmação de cada lista gera um prazo para a 3.10
 * (lista de espera) e outro para a 4.2 (matrícula ou reserva).
 */
export function deadlinesFromCalendar(jr, cal, today, fonteUrl) {
  const out = [];
  const declarada = Boolean(jr.dados?.faseDua);
  const fases = declarada ? [Number(jr.dados.faseDua)] : [1, 2, 3];
  const vale = (fase, data) => fases.includes(Number(fase)) && (declarada || data >= today);
  const add = (id, titulo, data, missaoId, fase, extra = {}) => {
    if (data && vale(fase, data)) out.push({ id: `radar-${jr.id}-${id}`, titulo, data, fonteUrl, categoria: 'academico', journeyId: jr.id, missaoId, fase: Number(fase), ...extra });
  };
  for (const w of cal.windows) {
    add(`${w.id}-abertura`, `Abre a candidatura DUA: Fase ${w.fase}`, w.abertura, '3.2', w.fase);
    add(`${w.id}-fim`, `Fim da candidatura DUA: Fase ${w.fase}`, w.encerramento, '3.6', w.fase);
  }
  for (const e of cal.events) {
    if (e.tipo === 'adjudicacao' || e.tipo === 'resultas') add(e.id, `${e.rotulo}: Fase ${e.fase}`, e.inicio || e.fim, '3.9', e.fase);
    else if (e.tipo === 'pagamento-titulo') add(e.id, `${e.rotulo}: Fase ${e.fase}`, e.fim || e.inicio, '2.2', e.fase);
  }
  for (const fase of [1, 2, 3]) {
    for (const r of confirmationRounds(cal, fase)) {
      add(`${r.id}-matricula`, `${r.titulo} (matrícula${r.semReserva ? '' : ' ou reserva'})`, r.fim, '4.2', fase, { recorrente: r.id });
      add(`${r.id}-espera`, `${r.titulo} (confirmar a lista de espera)`, r.fim, '3.10', fase, { recorrente: r.id });
    }
  }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}
