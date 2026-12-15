// Correções de conteúdo antes do piloto com amigos (check profundo de 15/12/2026), conferidas nas fontes oficiais:
//   O43 BOE, RD 1155/2024: art. 28.4 (retirar o visto em 1 mês), art. 36.3 e 36.4 (7 dias + 1 mês), 52.2 (90%), 54.3.
//   O44 Ministerio de Inclusión, critérios interpretativos (07/08/2025): seguro completo, sem copago, carência ou reembolso.
//   O40 Junta de Andalucía: Fase 1 de 2027/28 (13 a 29/01/2027; listas em 19/02, 12/03 e 06/04/2027).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-conteudo-'));
process.env.DATA_FILE = path.join(tmp, 'db.json');
process.env.RADAR_DATA_FILE = path.join(tmp, 'radar.json');
process.env.MEDIA_DIR = path.join(tmp, 'media');
process.env.DOCS_DIR = path.join(tmp, 'docfiles');
process.env.RADAR_SCHEDULER = 'off';
process.env.RATE_LIMIT_SCALE = '20';

const { ARQUEOLOGIA } = await import('./fixtures/programas-reais.js');
const { createApp } = await import('../server/app.js');
const { flush } = await import('../server/store.js');
const E = await import('../server/journey-engine.js');
const { missionById, ROUNDS } = await import('../server/content/rounds.js');
const { sourceById } = await import('../server/content/sources.js');
const { FAQ } = await import('../server/content/knowledge.js').catch(() => ({}));
const { applicationProcess } = await import('../server/application-process.js');
const { programById } = await import('../server/content/catalog.js');
const { consulateResult, CONSULATES } = await import('../server/content/places.js');

const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const at = (iso) => new Date(`${iso}T10:00:00Z`);
const PROFILE = { nacionalidade: 'Brasileira', paisResidencia: 'Brasil', estado: 'BA', formacao: 'História', instituicao: 'UFBA', espanhol: 'C1', onboardingConcluido: true };
function estudante({ programaId = ARQUEOLOGIA, anoAcademico = '2027/28', inicioAulas = '2027-10-01', dados = {}, situacao } = {}) {
  const jr = { id: 'j1', criadaEm: '2026-12-15T10:00:00Z', programaId, universidadeId: 'ugr', anoAcademico, inicioAulas, missions: {}, dados: { ...dados }, desbloqueios: [] };
  if (situacao) jr.situacao = { ...situacao };
  const user = { id: 'u1', nome: 'Estudante', profile: { ...PROFILE }, requisitos: {}, documents: {}, docRecords: {}, choices: [], journeys: [jr] };
  E.applyRequirements(user, jr);
  return { user, jr };
}
const mission = (user, jr, id, now) => E.computeJourney(user, jr, now).rodadas.flatMap((r) => r.missoes).find((m) => m.id === id);
// Textos que o estudante vê sobre o visto (missões, FAQ, glossário, Mentor guiado, carteira, motor).
const CONTEUDO = ['server/content/rounds.js', 'server/content/knowledge.js', 'server/content/documents.js', 'server/content/document-catalog.js',
  'server/mentor/guided.js', 'server/journey-engine.js', 'public/js/glossary.js'];

let server;
let base;
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.close();
  await flush();
  fs.rmSync(tmp, { recursive: true, force: true });
});

// ---------- 1. Recolha do visto: 1 mês (art. 28.4) ----------

test('recolha do visto: 5.9 = notificação + 1 mês, com renúncia e arquivo; fonte BOE conferida em 15/12/2026', () => {
  const { user, jr } = estudante({ dados: { dataNotificacaoVisto: '2027-07-05' }, situacao: { adjudicacao: 'admitido', visto: 'aprovado' } });
  const p = mission(user, jr, '5.9', at('2027-07-06')).prazo;
  assert.equal(p.data, '2027-08-05');
  assert.equal(p.fonte, 'O43');
  assert.match(p.regra, /renunciou/);
  assert.match(p.regra, /arquivado/);
  assert.equal(missionById('5.9').prazo.meses, 1);
  assert.match(missionById('5.9').porque, /1 mês da notificação/);
  // Fim de mês: 31/01 + 1 mês não pula para março.
  jr.dados.dataNotificacaoVisto = '2027-01-31';
  assert.equal(mission(user, jr, '5.9', at('2027-02-01')).prazo.data, '2027-02-28');
  assert.equal(sourceById('O43').revisadoEm, '2026-12-15');
  assert.match(sourceById('O43').url, /BOE-A-2024-24099/);
});

test('recolha do visto: nenhum texto fala em 2 meses para retirar; pedir 2 meses antes continua', () => {
  for (const f of CONTEUDO) {
    const src = read(f);
    assert.doesNotMatch(src, /(retirar|retirado|retirada|recolh\w*|levant\w*)[^.'`]{0,40}(2|dois) meses/i, f);
    assert.doesNotMatch(src, /(2|dois) meses (para|da notificação)[^.'`]{0,20}(retirar|retirado|recolh)/i, f);
  }
  assert.equal(missionById('5.7').prazo.meses, -2, 'pedir o visto 2 meses antes das aulas não muda');
  assert.match(JSON.stringify(missionById('5.7')), /2 meses antes/);
  assert.match(E.VISTO_PRAZOS_TEXTO, /retire em até 1 mês da notificação/);
});

// ---------- 2. Seguro: regra geral completa para todos os consulados ----------

test('seguro: a regra geral (sem reembolso, sem carência, sem copagamento, 30.000 €) vale fora de São Paulo', () => {
  const m = missionById('5.5');
  const geral = m.comoExecutar.find((c) => /todos os consulados/.test(c.titulo));
  assert.ok(geral, 'bloco da regra geral');
  for (const re of [/autorizada a operar na Espanha/, /completa/, /Sistema Nacional de Saúde/, /sem copagamento/, /sem carência/, /sem reembolso/, /30\.000 €/]) assert.match(geral.texto, re);
  assert.ok(m.fontes.includes('O44'));
  assert.equal(sourceById('O44').revisadoEm, '2026-12-15');
  assert.match(sourceById('O44').url, /criterios-interpretativos/);
  // Carteira, FAQ e glossário dizem o mesmo, sem depender do consulado.
  for (const f of ['server/content/document-catalog.js', 'server/content/documents.js', 'server/content/knowledge.js', 'public/js/glossary.js']) {
    const src = read(f);
    assert.match(src, /sem reembolso/, f);
    assert.match(src, /sem carência/, f);
    assert.match(src, /30\.000 €/, f);
  }
});

// ---------- 3. Decisão do visto em duas fases (7 dias + 1 mês) ----------

test('decisão do visto: 5.8 = pedido + 7 dias + 1 mês, como referência; aviso de passagem não reembolsável', () => {
  const { user, jr } = estudante({ dados: { dataPedidoVisto: '2027-06-10' }, situacao: { adjudicacao: 'admitido', visto: 'apresentada' } });
  const p = mission(user, jr, '5.8', at('2027-06-11')).prazo;
  assert.equal(p.data, '2027-07-17');
  assert.equal(p.fonte, 'O43');
  assert.match(p.rotulo, /7 dias \+ 1 mês/);
  const t = JSON.stringify(missionById('5.8'));
  assert.match(t, /7 dias/);
  assert.match(t, /pode passar de 1 mês/);
  assert.match(t, /não reembolsável/);
  assert.match(E.VISTO_PRAZOS_TEXTO, /7 dias/);
  assert.match(E.VISTO_PRAZOS_TEXTO, /não compre passagem não reembolsável/);
  for (const f of CONTEUDO) assert.doesNotMatch(read(f), /(consulado|ele) (responde|decide) em até (1|um) mês/i, f);
  // Risco de visto × fase usa o mesmo texto.
  const ctx = E.buildContext(user, jr, at('2027-06-11'));
  ctx.dados.faseDua = '3';
  const risco = E.visaRisk(ctx);
  if (risco) assert.match(risco.texto, /7 dias/);
});

test('decisão do visto: FAQ da passagem e glossário explicam as duas fases', async () => {
  assert.match(read('server/content/knowledge.js'), /autorização em até 7 dias e visto em até 1 mês depois dela/);
  assert.match(read('public/js/glossary.js'), /7 dias mais 1 mês/);
  if (FAQ) assert.ok(FAQ.some((q) => /passagem/.test(q.q) && /7 dias/.test(q.a)));
});

// ---------- 4. Fase 1 visível sem mestrado escolhido ----------

test('sem mestrado: painel, Agenda e prévia da 3.2 mostram a janela oficial da Fase 1 (13 a 29/01/2027)', () => {
  for (const anoAcademico of ['2027/28', null]) {
    const { user, jr } = estudante({ programaId: null, anoAcademico, inicioAulas: null });
    const j = E.computeJourney(user, jr, at('2026-12-20'));
    const oficial = j.prazos.filter((p) => p.origem === 'oficial');
    assert.ok(oficial.some((p) => p.data === '2027-01-13'), `abertura (${anoAcademico})`);
    assert.ok(oficial.some((p) => p.data === '2027-01-29'), `fim (${anoAcademico})`);
    assert.ok(oficial.some((p) => p.data === '2027-02-19'), `1ª lista (${anoAcademico})`);
    const m32 = j.rodadas.flatMap((r) => r.missoes).find((m) => m.id === '3.2');
    assert.equal(m32.prazo.data, '2027-01-13');
    assert.match(m32.prazo.fonteUrl, /juntadeandalucia/);
    // O painel (resumo da jornada) usa o próximo prazo desta mesma lista.
    assert.equal(j.prazos.find((p) => p.diasRestantes >= 0).data, '2027-01-13');
  }
  // Nada das Fases 2 e 3 (não publicadas) aparece.
  const { user, jr } = estudante({ programaId: null, inicioAulas: null });
  const ctx = E.buildContext(user, jr, at('2026-12-20'));
  assert.equal(E.journeyOfficialDeadlines(ctx).filter((d) => d.fase !== 1).length, 0);
});

test('sem mestrado, pela API: a Agenda recebe os prazos oficiais da Fase 1', async () => {
  const c = client();
  const r = await c('POST', '/auth/register', { nome: 'Sem Mestrado', email: 'semmestrado@conteudo.dev', senha: 'segura123', aceite: true, maiorIdade: true });
  assert.equal(r.status, 201);
  const j = await c('POST', '/journeys', { universidadeId: 'ugr', anoAcademico: '2027/28' });
  assert.equal(j.status, 201, JSON.stringify(j.data));
  const a = await c('GET', '/planner');
  assert.equal(a.status, 200);
  const hoje = new Date().toISOString().slice(0, 10);
  // A lista só traz datas futuras; até a última confirmação da Fase 1 (08/04/2027) há sempre pelo menos uma.
  if (hoje <= '2027-04-06') assert.ok(a.data.deadlines.some((d) => d.journeyId === j.data.journey.id && d.tipo === 'prazo-oficial'), JSON.stringify(a.data.deadlines));
});

// ---------- Correções menores ----------

test('pedido na Espanha prorroga a situação legal (art. 54.3); tempo completo = 90% dos créditos (art. 52.2)', () => {
  assert.match(JSON.stringify(missionById('5.10')), /prorrogada até a resolução \(RD 1155\/2024, art\. 54\.3\)/);
  assert.match(read('server/mentor/guided.js'), /prorrogada até a resolução \(RD 1155\/2024, art\. 54\.3\)/);
  assert.match(JSON.stringify(missionById('4.9')), /90% dos créditos/);
});

test('carta de admissão para São Paulo: importe, calendário, horários, 20 horas presenciais, título apostilado, seguro do voo', () => {
  const sp = missionById('4.9').comoExecutar.find((c) => /São Paulo/.test(c.titulo));
  for (const re of [/importe/, /calendário/, /horários/, /20 horas presenciais/, /apostilado/, /voo de ida até o regresso/]) assert.match(sp.texto, re);
});

test('links consulares: cada consulado com a sua página do visto de estudos e data de conferência', () => {
  for (const c of CONSULATES) {
    assert.match(c.vistoEstudosUrl, new RegExp(`^https://www\\.exteriores\\.gob\\.es${c.caminho}/`));
    assert.equal(c.vistoEstudosVerificadoEm, '2026-12-15', c.id);
  }
  const scd = (id) => CONSULATES.find((c) => c.id === id).vistoEstudosUrl.match(/scd=(\d+)/)?.[1] || null;
  assert.deepEqual(['salvador', 'sao-paulo', 'rio-de-janeiro', 'porto-alegre', 'brasilia'].map(scd), ['250', '263', '246', '227', null]);
  // Brasília: sem página própria encontrada, o link é a lista de vistos da própria Embaixada, nunca a de outro consulado.
  assert.match(CONSULATES.find((c) => c.id === 'brasilia').vistoEstudosUrl, /\/Embajadas\/brasilia\/.*scca=Visados$/);
  assert.match(sourceById('O39').url, /saopaulo.*scd=263/);
  assert.match(sourceById('O41').url, /portoalegre.*scd=227/);
});

test('DUA: regras de 2026/27 rotuladas como referência até o acordo de 2027/28; calendário da Fase 1 oficial', () => {
  for (const id of ['3.4', '3.5', '4.2', '4.4']) assert.match(JSON.stringify(missionById(id)), /acordo do DUA de 2026\/27 .*até sair o acordo de 2027\/28/, id);
  const p = applicationProcess(programById(ARQUEOLOGIA), { cicloJornada: '2027/28', now: at('2026-12-15') });
  assert.match(p.alertas.ciclo, /não são as regras finais de 2027\/28/);
  assert.match(p.alertas.ciclo, /13 a 29 de janeiro de 2027/);
  assert.match(p.alertas.ciclo, /19 de fevereiro, 12 de março e 6 de abril de 2027/);
});

test('landing: piloto fechado só por convite, cerca de 20 perguntas, sem Radar nem Comunidade anunciados', () => {
  const src = read('public/js/views/landing.js');
  assert.match(src, /Piloto fechado e em desenvolvimento: o acesso é só por convite/);
  assert.match(src, /cerca de 20 perguntas/);
  assert.doesNotMatch(src, /5 perguntas|2 minutos/);
  assert.doesNotMatch(src, /\['globe', 'Radar de oportunidades'/);
  assert.doesNotMatch(src, /\['users', 'Comunidade'/);
});

test('textos visíveis sem travessão longo: legal, missões, Mentor guiado e comparação', () => {
  assert.doesNotMatch(read('public/js/views/legal.js'), /—/);
  const visiveis = (o) => JSON.stringify(o, (k, v) => (['fontes', 'fonte', 'id'].includes(k) ? undefined : v));
  for (const r of ROUNDS) for (const m of r.missoes) assert.doesNotMatch(visiveis({ ...m, rodada: undefined }), /—/, `missão ${m.id}`);
  for (const lit of read('server/mentor/guided.js').matchAll(/`([^`]{20,})`/g)) assert.doesNotMatch(lit[1], /—/);
  assert.doesNotMatch(read('public/js/components/ChoicesCompare.js'), /'—'/);
  assert.doesNotMatch(E.VISTO_PRAZOS_TEXTO, /—/);
});

test('catálogo: o número vem com a origem (DUA + catálogo próprio da UGR)', () => {
  const src = read('public/js/views/catalog.js');
  assert.match(src, /do catálogo do Distrito Único Andaluz \(DUA\) e \$\{semDua\} só do catálogo próprio da UGR/);
  assert.match(read('LANCAMENTO.md'), /923 no DUA, 941 com os 18 da UGR/);
});

// ---------- Mentor guiado: seguro ----------

test('Mentor guiado: pergunta sobre o seguro traz a regra geral para qualquer consulado', async () => {
  const c = client();
  const r0 = await c('POST', '/auth/register', { nome: 'Seguro', email: 'seguro@conteudo.dev', senha: 'segura123', aceite: true, maiorIdade: true });
  assert.equal(r0.status, 201);
  for (const mensagem of ['Que seguro saúde preciso para o visto?', 'Seguro com reembolso serve para o consulado?']) {
    const r = await c('POST', '/mentor/message', { mensagem });
    assert.equal(r.status, 200);
    assert.equal(r.data.intencao, 'seguro-saude', mensagem);
    for (const re of [/qualquer consulado/, /sem copagamento/i, /sem carência/i, /sem reembolso/i, /30\.000 €/, /autorizada a operar na Espanha/]) assert.match(r.data.texto, re);
    assert.doesNotMatch(r.data.texto, /—/);
  }
  // Vizinhas não caem no seguro.
  for (const mensagem of ['Quanto preciso comprovar para o visto?', 'Esse anúncio é seguro?']) {
    const r = await c('POST', '/mentor/message', { mensagem });
    assert.notEqual(r.data.intencao, 'seguro-saude', mensagem);
  }
  assert.ok(consulateResult('BA').consulado.vistoEstudosUrl);
});

function client() {
  const call = async (method, url, body) => {
    const h = { 'X-Requested-With': 'travessia', 'Content-Type': 'application/json' };
    if (call.cookie) h.Cookie = call.cookie;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) call.cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  call.cookie = '';
  return call;
}
