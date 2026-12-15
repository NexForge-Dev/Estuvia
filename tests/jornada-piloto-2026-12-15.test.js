// Correções da jornada para o piloto (tarefa de 15/12/2026): calendário oficial 2027/28 da Fase 1, prazos do visto
// calculados, pesquisar ≠ contratar/pagar/emitir, carta de admissão sem quitar a matrícula, confirmações por lista,
// declarações críticas com referência, integridade do grafo de missões e caminhos completos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-piloto-jornada-'));
process.env.DATA_FILE = path.join(tmp, 'db.json');
process.env.MEDIA_DIR = path.join(tmp, 'media');
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { ARQUEOLOGIA } = await import('./fixtures/programas-reais.js');
const { createApp } = await import('../server/app.js');
const E = await import('../server/journey-engine.js');
const { ROUNDS, allMissions, missionById } = await import('../server/content/rounds.js');
const { DUA_OFFICIAL } = await import('../server/content/dua-calendar.js');
const { sourceById } = await import('../server/content/sources.js');
const { consulateResult } = await import('../server/content/places.js');
const { SCHOLARSHIPS, SCHOLARSHIP_STATUS } = await import('../server/content/scholarships.js');

const PROFILE = { nacionalidade: 'Brasileira', paisResidencia: 'Brasil', estado: 'BA', formacao: 'História', instituicao: 'UFBA', espanhol: 'C1', certificadoEspanhol: 'dele', certificadoNivel: 'C1', onboardingConcluido: true };
const PROVA = { confirmo: true, evidencia: 'Lista DUA de 19/02/2027, solicitação 12345' };

function estudante({ inicioAulas = '2027-09-20', fase = '1', situacao } = {}) {
  const jr = { id: 'j1', criadaEm: '2026-12-15T10:00:00Z', programaId: ARQUEOLOGIA, anoAcademico: '2027/28', inicioAulas, missions: {}, dados: fase ? { faseDua: fase } : {}, desbloqueios: [] };
  if (situacao) jr.situacao = { ...situacao };
  const user = { id: 'u1', nome: 'Estudante', profile: { ...PROFILE }, requisitos: {}, documents: {}, docRecords: {}, choices: [ARQUEOLOGIA], journeys: [jr] };
  E.applyRequirements(user, jr);
  return { user, jr };
}
const at = (iso) => new Date(`${iso}T10:00:00Z`);
const mission = (user, jr, id, now) => E.computeJourney(user, jr, now).rodadas.flatMap((r) => r.missoes).find((m) => m.id === id);
const done = (jr, ...ids) => { for (const id of ids) (jr.missions[id] ??= { objetivos: {} }).concluidaEm = '2026-12-15T10:00:00Z'; };

// ---------------------------------------------------------------------------
// P0-1: calendário oficial 2027/28 da Fase 1 vira prazo real
// ---------------------------------------------------------------------------

test('P0-1: a Fase 1 de 2027/28 gera prazos oficiais de candidatura, título, listas e confirmações', () => {
  const { user, jr } = estudante();
  const now = at('2026-12-20');
  const prazo = (id) => mission(user, jr, id, now).prazo;
  assert.deepEqual([prazo('3.2').data, prazo('3.2').origem], ['2027-01-13', 'oficial']);
  assert.equal(prazo('3.6').data, '2027-01-29', 'fim da candidatura');
  assert.equal(prazo('2.2').data, '2027-01-29', 'título pago até 29/01/2027');
  assert.equal(prazo('3.9').data, '2027-02-19', '1ª lista');
  assert.match(prazo('3.9').fonteUrl || '', /juntadeandalucia/);
  // Matrícula/reserva: sempre a próxima janela de ação.
  assert.equal(mission(user, jr, '4.2', at('2027-02-20')).prazo.data, '2027-02-23');
  assert.equal(mission(user, jr, '4.2', at('2027-03-01')).prazo.data, '2027-03-16');
  assert.equal(mission(user, jr, '4.2', at('2027-04-07')).prazo.data, '2027-04-08');
  // A Agenda/Radar recebe os mesmos prazos.
  const lista = E.computeJourney(user, jr, now).prazos;
  for (const d of ['2027-01-13', '2027-01-29', '2027-02-19']) assert.ok(lista.some((p) => p.data === d && p.origem === 'oficial'), d);
});

test('P0-1: Fases 2 e 3 de 2027/28 continuam sem data oficial (nada inventado)', () => {
  assert.deepEqual(DUA_OFFICIAL['2027/2028'].naoPublicadas, [2, 3]);
  const { user, jr } = estudante({ fase: '2' });
  const ctx = E.buildContext(user, jr, at('2026-12-20'));
  const fase2 = E.journeyOfficialDeadlines(ctx).filter((d) => /Fase 2/.test(d.titulo || ''));
  assert.equal(fase2.length, 0);
  assert.equal(E.waitlistRounds(ctx).length, 0, 'sem calendário publicado não há confirmações recorrentes');
  assert.equal(sourceById('O40').revisadoEm, '2026-12-15');
});

// ---------------------------------------------------------------------------
// P0-2: prazos do visto calculados e alerta de inviabilidade
// ---------------------------------------------------------------------------

// Corrigido em 15/12/2026 (O43, BOE): 5.8 = pedido + 7 dias + 1 mês (referência); 5.9 = notificação + 1 mês (art. 28.4).
test('P0-2: 5.7 = início das aulas menos 2 meses; 5.8 = pedido + 7 dias + 1 mês; 5.9 = notificação + 1 mês', () => {
  const { user, jr } = estudante({ inicioAulas: '2027-10-01', situacao: { adjudicacao: 'admitido' } });
  const now = at('2027-03-01');
  assert.equal(mission(user, jr, '5.7', now).prazo.data, '2027-08-01');
  assert.equal(mission(user, jr, '5.7', now).prazo.fonte, 'O6');
  jr.dados.dataPedidoVisto = '2027-06-10';
  const p58 = mission(user, jr, '5.8', now).prazo;
  assert.equal(p58.data, '2027-07-17');
  assert.match(p58.regra, /7 dias/);
  jr.dados.dataNotificacaoVisto = '2027-07-05';
  const p59 = mission(user, jr, '5.9', now).prazo;
  assert.equal(p59.data, '2027-08-05');
  assert.match(p59.regra, /renunciou/);
});

test('P0-2: pedido de documentação adicional tem prazo próprio, registrável', () => {
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido', visto: 'doc-adicional' } });
  jr.dados.dataPedidoVisto = '2027-06-10';
  jr.dados.prazoDocAdicional = '2027-06-25';
  const p = mission(user, jr, '5.8', at('2027-06-20')).prazo;
  assert.equal(p.data, '2027-06-25');
  assert.equal(p.origem, 'declarado');
});

test('P0-2: estudante atrasado na Fase 3 recebe alerta de inviabilidade com as datas calculadas', () => {
  const { user, jr } = estudante({ fase: '3', inicioAulas: '2027-10-01' });
  const j = E.computeJourney(user, jr, at('2027-05-01'));
  assert.equal(j.alertaVisto.nivel, 'inviavel');
  assert.equal(j.alertaVisto.limitePedido, '2027-08-01');
  assert.equal(j.alertaVisto.primeiraListaOficial, false, 'Fase 3 de 2027/28 não publicada: estimativa rotulada');
  assert.match(j.alertaVisto.texto, /estimativa pela data do ciclo 2026\/27/);
  assert.match(j.alertaVisto.texto, /01\/08\/2027/);
  // Fase 1 com aulas em setembro: sem alerta.
  const f1 = estudante({ fase: '1', inicioAulas: '2027-09-20' });
  assert.equal(E.computeJourney(f1.user, f1.jr, at('2027-01-05')).alertaVisto, null);
});

// ---------------------------------------------------------------------------
// P0-3: pesquisar ≠ contratar, pagar, emitir
// ---------------------------------------------------------------------------

test('P0-3: seguro, antecedentes e atestado: cotar cedo, contratar/emitir só depois da admissão', () => {
  const { user, jr } = estudante();
  done(jr, '1.1', '1.2', '1.3', '5.1', '5.2', '5.3');
  E.setObjective(user, jr, '5.5', 'cotar', { feito: true });
  assert.throws(() => E.setObjective(user, jr, '5.5', 'contratar', { feito: true }), (e) => e.status === 409 && /admissão/.test(e.message));
  assert.throws(() => E.setObjective(user, jr, '5.6', 'antecedentes', { feito: true }), (e) => e.status === 409);
  assert.throws(() => E.setObjective(user, jr, '5.6', 'apostila', { feito: true }), (e) => e.status === 409);
  const m = E.missionDetail(user, jr, '5.5');
  assert.match(m.objetivos.find((o) => o.id === 'contratar').bloqueado, /admissão/);
  E.setSituacao(jr, 'adjudicacao', 'admitido');
  E.setObjective(user, jr, '5.5', 'contratar', { feito: true });
  E.setObjective(user, jr, '5.6', 'antecedentes', { feito: true });
});

test('P0-3: passagem e pagamento da moradia só depois do visto, ou com o risco confirmado e registrado', () => {
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido' } });
  done(jr, '1.1', '1.2', '1.3', '6.1', '4.3');
  // 6.2 fica na Rodada 6 (abre com o visto); o passo de pagar tem a trava própria, caso a rodada abra por outro caminho.
  assert.equal(missionById('6.2').objetivos.find((o) => o.id === 'pagar').gate, 'visto');
  assert.equal(E.gateOpen('visto', E.buildContext(user, jr), jr.missions['6.2']), false);
  assert.equal(missionById('6.3').objetivos.find((o) => o.id === 'comprar').gate, 'visto');
  const m63 = E.missionDetail(user, jr, '6.3');
  assert.match(m63.objetivos.find((o) => o.id === 'comprar').bloqueado, /visto/);
  assert.throws(() => E.setMissionFlags(user, jr, '6.3', { aceitarRisco: true }), (e) => e.status === 428 && /passagem/.test(e.extra.confirmacao.texto));
  E.setMissionFlags(user, jr, '6.3', { aceitarRisco: true, confirmo: true });
  assert.match(jr.missions['6.3'].riscoAceito.texto, /antes do visto aprovado/);
  assert.ok(jr.missions['6.3'].riscoAceito.em);
  assert.equal(E.gateOpen('visto', E.buildContext(user, jr), jr.missions['6.3']), true);
  E.setSituacao(jr, 'visto', 'aprovado');
  assert.equal(E.gateOpen('visto', E.buildContext(user, jr), jr.missions['6.2']), true);
});

test('P0-3/P1-8: documento perecível vencido reabre a missão (e alerta antes da cita)', () => {
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido' } });
  done(jr, '5.6');
  user.docRecords.antecedentes = { emitidoEm: '2027-01-10' };
  let m = mission(user, jr, '5.6', at('2027-03-15'));
  assert.equal(m.reabertaPorValidade, false);
  assert.ok(m.alertas.some((a) => a.tipo === 'validade' && /10\/04\/2027/.test(a.texto)), 'avisa 30 dias antes');
  m = mission(user, jr, '5.6', at('2027-05-01'));
  assert.equal(m.reabertaPorValidade, true);
  assert.equal(m.status, 'atencao');
  assert.equal(m.statusLabel, 'Documento vencido: refazer');
  // Cita marcada depois da validade: alerta já agora.
  jr.dados.dataCitaConsular = '2027-04-20';
  m = mission(user, jr, '5.6', at('2027-03-01'));
  assert.ok(m.alertas.some((a) => /antes da sua cita/.test(a.texto)));
  // Depois do pedido do visto, a validade já cumpriu o papel.
  done(jr, '5.7');
  assert.equal(mission(user, jr, '5.6', at('2027-05-01')).reabertaPorValidade, false);
});

// ---------------------------------------------------------------------------
// P0-4: carta de admissão e visto sem quitar a matrícula
// ---------------------------------------------------------------------------

test('P0-4: com matrícula formalizada (400 € a cuenta), carta pedida e plano de pagamento, a Rodada 5 abre sem a 4.5', () => {
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido' } });
  const ids = ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '2.1', '2.2', '2.3', '2.4', '2.5', '2.6', '2.7', '2.8', '3.1', '3.2', '3.3', '3.4', '3.5', '3.6', '3.7', '3.8', '3.9', '4.1', '4.2', '4.3'];
  done(jr, ...ids.filter((id) => missionById(id)));
  E.setObjective(user, jr, '4.4', 'plano', { valor: '3 parcelas: março, abril e maio, com apoio da família' });
  E.setObjective(user, jr, '4.4', 'valores', { feito: true });
  E.setObjective(user, jr, '4.4', 'financeiro', { feito: true });
  E.completeMission(user, jr, '4.4', true);
  assert.equal(mission(user, jr, '4.9').status !== 'bloqueada', true, 'carta liberada logo depois de conferir as taxas');
  E.setObjective(user, jr, '4.9', 'pedido', { valor: '2027-02-25' });
  E.setObjective(user, jr, '4.9', 'pagamento', { feito: true });
  E.completeMission(user, jr, '4.9', true);
  E.setObjective(user, jr, '4.6', 'carta', { feito: true });
  E.setObjective(user, jr, '4.6', 'conferir', { feito: true });
  E.setSituacao(jr, 'matricula', 'vaga-confirmada');
  E.completeMission(user, jr, '4.6', true, 'Certificado da UGR de 01/03/2027');
  const j = E.computeJourney(user, jr);
  assert.equal(j.rodadas.find((r) => r.numero === 5).desbloqueada, true);
  assert.notEqual(mission(user, jr, '4.5').status, 'concluida', 'taxas restantes seguem pendentes, sem travar o visto');
  const texto = JSON.stringify(missionById('4.2'));
  assert.match(texto, /Reserva de vaga/);
  assert.match(texto, /Matrícula formalizada/);
  assert.match(texto, /Matrícula paga/);
  assert.match(texto, /a reserva não serve/);
});

// ---------------------------------------------------------------------------
// P0-5: confirmações da lista de espera como eventos recorrentes
// ---------------------------------------------------------------------------

test('P0-5: lista de espera nas 3 adjudicações: uma confirmação por lista, com prazo e alerta próprios', () => {
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido-outra-opcao' } });
  done(jr, '3.9');
  const objs = () => E.objectivesFor(missionById('3.10'), E.buildContext(user, jr, at('2027-02-20')));
  assert.deepEqual(objs().map((o) => [o.id, o.janela.inicio, o.janela.fim]), [
    ['adj-1-1', '2027-02-19', '2027-02-23'], ['adj-1-2', '2027-03-12', '2027-03-16'], ['adj-1-3', '2027-04-06', '2027-04-08'],
  ]);
  assert.ok(objs()[2].ultima);
  // 1ª lista: prazo 23/02; a 2ª ainda não foi publicada e não pode ser marcada.
  assert.equal(mission(user, jr, '3.10', at('2027-02-20')).prazo.data, '2027-02-23');
  const quando = { now: at('2027-02-20') };
  E.setObjective(user, jr, '3.10', 'adj-1-1', { feito: true }, quando);
  assert.throws(() => E.setObjective(user, jr, '3.10', 'adj-1-2', { feito: true }, quando), (e) => e.status === 409 && /ainda não foi publicada/.test(e.message));
  // Na 2ª janela o prazo passa a 16/03; perder a janela vira alerta.
  assert.equal(mission(user, jr, '3.10', at('2027-03-13')).prazo.data, '2027-03-16');
  const depois = mission(user, jr, '3.10', at('2027-03-20'));
  assert.ok(depois.alertas.some((a) => a.tipo === 'janela-perdida' && /16\/03\/2027/.test(a.texto)), 'janela perdida aparece como alerta');
  assert.notEqual(depois.status, 'concluida', 'o ciclo só fecha na última lista ou com a matrícula');
  // Matrícula registrada: as listas futuras deixam de ser exigidas.
  E.setSituacao(jr, 'matricula', 'matriculado');
  const fut = E.objectivesFor(missionById('3.10'), E.buildContext(user, jr, at('2027-02-20')));
  assert.ok(E.missionDetail(user, jr, '3.10', at('2027-02-20')).objetivos.length === 3);
  assert.ok(fut.filter((o) => o.inicio > '2027-02-20' || o.janela.inicio > '2027-02-20').every((o) => o.dispensadoSe));
});

// ---------------------------------------------------------------------------
// P0-6: declarações críticas com atrito e referência (pela API)
// ---------------------------------------------------------------------------

test('P0-6: admissão, matrícula paga e visto aprovado exigem confirmação reforçada e referência escrita', () => {
  const { jr } = estudante();
  assert.throws(() => E.setSituacao(jr, 'adjudicacao', 'admitido', new Date(), {}), (e) => e.status === 428 && e.extra.confirmacao.tipo === 'evidencia');
  assert.throws(() => E.setSituacao(jr, 'adjudicacao', 'admitido', new Date(), { confirmo: true, evidencia: 'ok' }), (e) => e.status === 428, 'referência curta demais');
  E.setSituacao(jr, 'adjudicacao', 'admitido', new Date(), PROVA);
  assert.equal(jr.situacaoRegistro.adjudicacao.evidencia, PROVA.evidencia);
  assert.equal(jr.situacaoRegistro.adjudicacao.origem, 'declarado');
  // Estados não críticos seguem sem atrito.
  E.setSituacao(jr, 'visto', 'em-analise', new Date(), {});
  const fatos = E.declaredFacts(jr);
  assert.deepEqual(fatos.map((f) => f.campo), ['adjudicacao']);
});

test('P0-6: pela API, sem referência = 428 e nada muda; com referência = 200 e aviso permanente de "declarado"', async () => {
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  let cookie = '';
  const req = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia', cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  try {
    assert.equal((await req('POST', '/auth/register', { nome: 'Paula Piloto', email: 'paula@piloto.dev', senha: 'segura123', aceite: true, maiorIdade: true })).status, 201);
    await req('PUT', '/me/profile', { ...PROFILE });
    const jid = (await req('POST', '/journeys', { programaId: ARQUEOLOGIA, anoAcademico: '2027/28', inicioAulas: '2027-09-20' })).data.journey.id;
    let r = await req('PUT', `/journeys/${jid}/situacao`, { campo: 'adjudicacao', valor: 'admitido' });
    assert.equal(r.status, 428);
    assert.equal(r.data.confirmacao.tipo, 'evidencia');
    assert.match(r.data.confirmacao.rotulo, /Referência da admissão/);
    assert.equal((await req('GET', `/journeys/${jid}`)).data.journey.situacao.adjudicacao, 'nao-enviada');
    r = await req('PUT', `/journeys/${jid}/situacao`, { campo: 'adjudicacao', valor: 'admitido', ...PROVA });
    assert.equal(r.status, 200);
    assert.equal(r.data.journey.declaracoes.fatos[0].evidencia, PROVA.evidencia);
    // Concluir a 4.3 e a 5.9 exige a referência (o arquivo fica com o estudante).
    const { EVIDENCE } = await import('../server/content/progression.js');
    for (const id of ['4.3', '4.6', '5.7', '5.9']) assert.equal(EVIDENCE[id].obrigatoria, true, id);
    // Progresso anterior com admissão: também pede referência.
    r = await req('POST', `/journeys/${jid}/prior-progress`, { etapa: 'visto-aprovado', confirmo: true });
    assert.equal(r.status, 428);
    // Passagem antes do visto: 409 no servidor.
    const q = await req('POST', '/travel/quotes', { rota: 'Salvador → Madri → Granada', voo: 900, dataViagem: '2027-09-10' });
    assert.equal(q.status, 201);
    const cid = q.data.cotacoes.at(-1).id;
    const compra = await req('POST', `/travel/quotes/${cid}/purchase`, { comprada: true, tarifa: 'flexivel', confirmo: true });
    assert.equal(compra.status, 409);
    assert.equal(compra.data.missao, '6.3');
    // Confirmando o risco na Missão 6.3 (pela API), a compra passa e fica registrada.
    // A 6.3 abre cedo (trilha de pesquisa de passagens) depois de escolher o mestrado (1.3).
    assert.equal((await req('POST', `/journeys/${jid}/prior-progress`, { etapa: 'mestrado-escolhido', confirmo: true })).status, 200);
    const risco = await req('PUT', `/journeys/${jid}/missions/6.3/state`, { aceitarRisco: true });
    assert.equal(risco.status, 428);
    assert.equal(risco.data.confirmacao.tipo, 'confirmar');
    assert.equal((await req('PUT', `/journeys/${jid}/missions/6.3/state`, { aceitarRisco: true, confirmo: true })).status, 200);
    assert.equal((await req('POST', `/travel/quotes/${cid}/purchase`, { comprada: true, tarifa: 'flexivel', confirmo: true })).status, 200);
  } finally {
    server.close();
  }
});

test('P1-6: rota 5.10 pede confirmação com as datas calculadas; depois da entrada, só com revisão explícita', () => {
  const { user, jr } = estudante({ inicioAulas: '2027-10-01', situacao: { adjudicacao: 'admitido' } });
  done(jr, '1.1', '1.2', '1.3');
  for (const id of missionById('5.10').dependencias || []) done(jr, id);
  assert.throws(() => E.setObjective(user, jr, '5.10', 'rota', { valor: 'espanha' }, { exigirProva: true }), (e) => e.status === 428 && /01\/08\/2027/.test(e.extra.confirmacao.texto));
  E.setObjective(user, jr, '5.10', 'rota', { valor: 'espanha', confirmo: true }, { exigirProva: true });
  jr.dados.dataEntrada = '2027-09-01';
  assert.throws(() => E.setObjective(user, jr, '5.10', 'rota', { valor: 'consulado', confirmo: true }, { exigirProva: true }), (e) => e.status === 428 && e.extra.confirmacao.tipo === 'evidencia');
  E.setObjective(user, jr, '5.10', 'rota', { valor: 'consulado', confirmo: true, evidencia: 'Extranjería negou o pedido em 20/09' }, { exigirProva: true });
  assert.equal(jr.dados.rotaRevisao.para, 'consulado');
  assert.match(JSON.stringify(missionById('5.10')), /silêncio|negado/);
});

// ---------------------------------------------------------------------------
// P1: consulados, tradução, idioma, TIE, finanças, Granada
// ---------------------------------------------------------------------------

test('P1-1: consulado de Brasília aparece como "por confirmar"; os demais com fonte e data de conferência', () => {
  const df = consulateResult('GO');
  assert.match(df.porConfirmar, /Por confirmar/);
  assert.equal(df.fonte.verificadoEm, '2026-12-15');
  const sp = consulateResult('SP');
  assert.equal(sp.porConfirmar, null);
  assert.equal(sp.documentos.fonte, 'O41');
  assert.equal(sourceById('O41').revisadoEm, '2026-12-15');
});

test('P1-2: guia de apostila e tradução em 2.2 e 5.6 (Junta Comercial ≠ MAEC, apostilar antes de traduzir)', () => {
  for (const id of ['2.2', '5.6']) {
    const t = JSON.stringify(missionById(id));
    assert.match(t, /Junta Comercial\) NÃO é o mesmo que tradutor-intérprete jurado/, id);
    assert.match(t, /apostile o ORIGINAL/, id);
    assert.match(t, /a apostila também precisa ser traduzida/, id);
  }
});

test('P1-3: idioma não confirmado é risco visível, com datas de exame e resultado registráveis', () => {
  const m25 = missionById('2.5');
  assert.ok(m25.objetivos.some((o) => o.campo === 'dataExameIdioma' && o.opcional));
  assert.ok(m25.objetivos.some((o) => o.campo === 'dataResultadoIdioma' && o.opcional));
  assert.equal(m25.alertaIdioma, true);
});

test('P1-4: TIE com EX-17 e taxa 790-012 de fonte oficial; empadronamento sem esperar moradia definitiva', () => {
  const t = JSON.stringify([missionById('8.4'), missionById('8.5')]);
  assert.match(t, /EX-17/);
  assert.match(t, /790 código 012|790-012/);
  assert.match(t, /16,08 €/);
  assert.equal(sourceById('O42').revisadoEm, '2026-12-15');
  assert.deepEqual(missionById('7.9').dependencias, ['7.1']);
  assert.match(JSON.stringify(missionById('7.9')), /alojamento temporário/);
});

test('P1-5: F.10 é alerta, não dependência do pedido de visto; bolsas são exemplos sem garantia', () => {
  assert.ok(!missionById('5.7').dependencias.includes('9.10'));
  assert.equal(missionById('5.7').alertaFinanceiro, '9.10');
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido' } });
  const m = mission(user, jr, '5.7');
  assert.ok(m.alertas.some((a) => /9\.10|viabilidade/i.test(a.texto)));
  assert.match(SCHOLARSHIP_STATUS['sem-edital'], /sem garantia/);
  const auip = SCHOLARSHIPS.find((s) => s.id === 'auip-garcia-lorca');
  assert.match(auip.financia, /Não cobre matrícula nem manutenção/);
});

test('P1-7: texto da Oficina de Extranjería segue a cidade da universidade, não "Granada" fixo', () => {
  const { user, jr } = estudante();
  const ctx = E.buildContext(user, jr);
  assert.equal(E.localize('Oficina {deProvincia}', { university: { cidade: 'Sevilla' } }), 'Oficina de Sevilla');
  assert.equal(E.localize('Oficina {deProvincia}', {}), 'Oficina da província onde você vai estudar');
  assert.ok(ctx);
  for (const id of ['7.10', '7.11']) assert.doesNotMatch(JSON.stringify(missionById(id)), /Extranjería de Granada/, id);
});

// ---------------------------------------------------------------------------
// P2: grafo, espelhos, incoerência, divergência, travessão
// ---------------------------------------------------------------------------

test('P2: grafo das missões sem dependência faltando, sem ciclo e sem missão inalcançável', () => {
  const all = allMissions();
  const ids = new Set(all.map((m) => m.id));
  for (const m of all) for (const d of m.dependencias || []) assert.ok(ids.has(d), `${m.id} depende de ${d}, que não existe`);
  // Ordenação topológica: tudo resolvido = sem ciclo e tudo alcançável a partir das missões sem dependência.
  const feitas = new Set();
  let mudou = true;
  while (mudou) {
    mudou = false;
    for (const m of all) if (!feitas.has(m.id) && (m.dependencias || []).every((d) => feitas.has(d))) { feitas.add(m.id); mudou = true; }
  }
  assert.deepEqual(all.filter((m) => !feitas.has(m.id)).map((m) => m.id), []);
  assert.equal(all.length, 80, '79 missões + a nova 4.9');
});

test('P2: missões sobrepostas são o mesmo fato (espelhos) e conclusão com dependência reaberta é sinalizada', () => {
  const { user, jr } = estudante({ situacao: { adjudicacao: 'admitido' } });
  done(jr, '5.3', '9.8', '9.9');
  jr.missions['9.8'].objetivos = { proprios: '2027-02-01' };
  const m54 = E.missionDetail(user, jr, '5.4');
  assert.equal(m54.objetivos.find((o) => o.id === 'reunir').feito, true, '5.4 reunir = F.8 comprovantes');
  done(jr, '3.9');
  assert.equal(E.missionDetail(user, jr, '4.1').objetivos.find((o) => o.id === 'consultar').feito, true, '4.1 = 3.9');
  // 1.5 e F.1/F.3: mesmas regras automáticas, logo o mesmo fato (não há como uma ficar verde e a outra não).
  const regras = (id) => missionById(id).objetivos.map((o) => o.regra);
  assert.deepEqual(regras('1.5'), [...regras('9.1'), ...regras('9.3')]);
  assert.match(JSON.stringify(missionById('4.7')), /Missão 5\.3/);
  // Incoerência: 4.4 concluída, 4.3 reaberta (com as anteriores feitas, a 4.3 volta a ficar aberta).
  done(jr, '4.1', '4.2', '4.3', '4.4');
  delete jr.missions['4.3'].concluidaEm;
  const m = mission(user, jr, '4.4');
  assert.equal(m.statusLabel, 'Concluída, revisar');
  assert.ok(m.incoerencia.some((d) => d.id === '4.3'));
});

test('P2: regras repetidas não divergem (calendário oficial × texto, 2 meses do visto, 400 € a cuenta)', () => {
  const cal = DUA_OFFICIAL['2027/2028'];
  const t32 = JSON.stringify(missionById('3.2'));
  const meses = ['janeiro', 'fevereiro', 'março', 'abril'];
  for (const e of cal.events.filter((x) => x.tipo === 'confirmacao')) {
    const [, m, d] = e.inicio.split('-').map(Number);
    assert.ok(t32.includes(`${d} de ${meses[m - 1]}`) || t32.includes(`${d}ª`) || t32.includes(`de ${d} a`), `3.2 cita ${e.inicio}`);
  }
  assert.ok(t32.includes('13 a 29 de janeiro de 2027'));
  assert.equal(missionById('5.7').prazo.meses, -2);
  assert.match(JSON.stringify(missionById('5.7')), /2 meses antes/);
  for (const id of ['4.2']) assert.match(JSON.stringify(missionById(id)), /400 € a cuenta/);
  assert.match(fs.readFileSync(new URL('../server/content/application-procedures.js', import.meta.url), 'utf8'), /400/);
});

test('P2: equivalência de nota (Ministério, online e grátis) e exceção dos mestrados habilitantes', () => {
  assert.match(JSON.stringify(missionById('2.4')), /Declaración de equivalencia de la nota media/);
  assert.match(JSON.stringify(missionById('1.4')), /habilitantes/);
  assert.equal(fs.existsSync(new URL('../fazer.txt', import.meta.url)), false);
});

test('textos visíveis novos não usam travessão longo e dizem que o arquivo fica com o estudante', () => {
  const visiveis = (o) => JSON.stringify(o, (k, v) => (['fontes', 'fonte', 'id'].includes(k) ? undefined : v));
  for (const r of ROUNDS) for (const m of r.missoes) assert.doesNotMatch(visiveis({ ...m, rodada: undefined }), /—/, `travessão na missão ${m.id}`);
  for (const f of ['dua-calendar.js', 'scholarships.js']) {
    const src = fs.readFileSync(new URL(`../server/content/${f}`, import.meta.url), 'utf8');
    for (const lit of src.matchAll(/'([^'\n]{20,})'/g)) assert.doesNotMatch(lit[1], /—/, `${f}: ${lit[1].slice(0, 60)}`);
  }
  const g = [missionById('2.1'), missionById('2.2'), missionById('3.7')].map((m) => JSON.stringify(m)).join(' ');
  assert.match(g, /guardar o arquivo com você/);
  assert.match(g, /não guarda arquivos/);
});
