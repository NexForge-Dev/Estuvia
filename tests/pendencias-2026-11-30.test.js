// Pendências antigas listadas no relatório de lançamento de 30/11/2026 (seção 5.2):
// papel vindo do e-mail que não se revogava, próxima missão fora da rodada atual, moderador verificando o
// próprio post, destino da viagem/moradia por jornada e o diploma "precisa de apostila" com a 2.2 feita.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-pend-'));
process.env.DATA_FILE = path.join(tmp, 'db.json');
process.env.MEDIA_DIR = path.join(tmp, 'media');
process.env.ADMIN_EMAIL = 'chefe@exemplo.com';
process.env.ADMIN_PASSWORD = 'admin-seguro-123';
process.env.MODERATOR_EMAILS = 'mod@exemplo.com';
process.env.RATE_LIMIT_SCALE = '50';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
process.env.MENTOR_PROVIDER = 'none';

await import('./fixtures/programas-reais.js');
const { createApp } = await import('../server/app.js');
const { flush, users } = await import('../server/store.js');
const { ensureAdminAccount } = await import('../server/admin-seed.js');
const { isModerator } = await import('../server/security.js');

let server;
let base;
before(async () => {
  await ensureAdminAccount();
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  server.close();
  await flush();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function client() {
  const call = async (method, url, body) => {
    const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia' };
    if (call.cookie) headers.Cookie = call.cookie;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set) call.cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  call.cookie = '';
  return call;
}
async function account(nome, email) {
  const c = client();
  const r = await c('POST', '/auth/register', { nome, email, senha: 'segura123', aceite: true, maiorIdade: true });
  assert.equal(r.status, 201);
  await users.update(r.data.user.id, (u) => { u.createdAt = '2026-01-01T00:00:00.000Z'; });
  return { c, id: r.data.user.id };
}
const PROFILE = { nacionalidade: 'Brasileira', paisResidencia: 'Brasil', estado: 'BA', formacao: 'Arquitetura', instituicao: 'UFBA', espanhol: 'B2', onboardingConcluido: true };
const future = (days) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

test('papel vindo de MODERATOR_EMAILS: o painel mostra e a revogação pelo admin vale de verdade', async () => {
  const { id } = await account('Mod Eradora', 'mod@exemplo.com');
  const admin = client();
  assert.equal((await admin('POST', '/auth/login', { email: 'chefe@exemplo.com', senha: 'admin-seguro-123' })).status, 200);
  assert.equal(isModerator(users.findById(id)), true, 'fora de produção o e-mail concede o papel');
  const list = (await admin('GET', '/admin/users?q=mod@exemplo.com')).data;
  const row = (list.users || list.usuarios || list.items || []).find((u) => u.id === id);
  assert.equal(row?.papel, 'moderador', 'o painel mostra o papel efetivo');
  const r = await admin('POST', `/admin/users/${id}/role`, { papel: 'estudante' });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.papel, 'estudante');
  assert.equal(isModerator(users.findById(id)), false, 'revogado: o e-mail no .env não devolve o papel');
});

test('próxima missão segue a rodada atual: jornada sem mestrado + "já fui admitido" não manda para a 4.1', async () => {
  const { c } = await account('Davi Rocha', 'davi@exemplo.com');
  await c('PUT', '/me/profile', PROFILE);
  const jid = (await c('POST', '/journeys', { universidadeId: 'ugr', anoAcademico: '2027/28' })).data.journey.id;
  assert.equal((await c('POST', `/journeys/${jid}/prior-progress`, { etapa: 'admitido', confirmo: true, evidencia: 'Ref. teste 123' })).status, 200);
  const j = (await c('GET', '/journeys')).data.journeys[0];
  assert.equal(j.rodadaAtual.numero, 1, 'falta definir o mestrado');
  assert.equal(j.proximaMissao.rodada, 1, `próxima missão na rodada atual, não ${j.proximaMissao.label}`);
});

test('moderador não verifica o próprio post (outra pessoa da equipe precisa conferir)', async () => {
  const { c: mod, id } = await account('Mia Moderadora', 'mia@exemplo.com');
  await users.update(id, (u) => { u.role = 'moderador'; });
  const post = await mod('POST', '/community/posts', {
    tipo: 'oportunidade', categoria: 'bolsas', texto: 'Saiu o edital! Confiram os requisitos no site oficial.', local: { universidadeId: 'ugr', pais: 'Espanha' },
    oportunidade: { instituicao: 'Fundación Carolina', titulo: 'Bolsas de pós-graduação', prazo: future(40), requisitos: ['Graduação concluída'], linkOficial: 'https://www.fundacioncarolina.es/becas/postgrado' },
  });
  assert.equal(post.status, 201, JSON.stringify(post.data));
  const pid = post.data.post.id;
  assert.equal((await mod('POST', `/community/mod/posts/${pid}/verification`, { status: 'em-verificacao' })).status, 200);
  const r = await mod('POST', `/community/mod/posts/${pid}/verification`, { status: 'verificada', checklist: { linkOficial: true, requisitos: true, datas: true }, nota: 'Conferido no site oficial.' });
  assert.equal(r.status, 403);
});

test('viagem e moradia: o destino segue a jornada pedida (journeyId)', async () => {
  const { c } = await account('Eva Prado', 'eva@exemplo.com');
  await c('PUT', '/me/profile', PROFILE);
  const a = (await c('POST', '/journeys', { programaId: 'ugr-master-universitario-estudios-asia-oriental', anoAcademico: '2027/28' })).data.journey.id;
  const outra = (await c('POST', '/journeys', { universidadeId: 'us', anoAcademico: '2027/28' }));
  assert.equal(outra.status, 201, JSON.stringify(outra.data));
  const b = outra.data.journey.id;
  const la = (await c('GET', `/living?journeyId=${a}`)).data.destino;
  const lb = (await c('GET', `/living?journeyId=${b}`)).data.destino;
  assert.equal(la.journeyId, a);
  assert.equal(lb.journeyId, b);
  assert.notEqual(la.cidade, lb.cidade, 'cada jornada tem sua cidade');
  assert.equal((await c('GET', `/travel?journeyId=${b}`)).data.destino.journeyId, b);
});

test('diploma: com a 2.2 feita, a apostila pedida vira pendência para depois, não alerta da candidatura', async () => {
  const { c } = await account('Fábio Luz', 'fabio@exemplo.com');
  await c('PUT', '/me/profile', PROFILE);
  const jid = (await c('POST', '/journeys', { programaId: 'ugr-master-universitario-estudios-asia-oriental', anoAcademico: '2027/28' })).data.journey.id;
  await c('PUT', `/documents/diploma?journeyId=${jid}`, { estado: 'pronto' });
  let d = (await c('PUT', `/documents/diploma?journeyId=${jid}`, { apostila: 'precisa' })).data.documento;
  assert.equal(d.estado, 'precisa-apostila');
  assert.equal(d.estadoLabel, 'Precisa de apostilamento', 'antes da 2.2: alerta');
  await c('POST', `/journeys/${jid}/prior-progress`, { etapa: 'documentos-prontos', confirmo: true });
  d = (await c('GET', `/documents/diploma?journeyId=${jid}`)).data.documento;
  assert.equal(d.estado, 'precisa-apostila', 'a apostila continua registrada');
  assert.equal(d.estadoLabel, 'Pronto · apostila pendente');
  assert.equal(d.estadoTom, 'info');
});

// ---------------------------------------------------------------- lista BAIXO de 18/11

test('cadastro: nome com caracteres de controle é recusado; login aceita e-mail com espaços nas pontas', async () => {
  const c = client();
  const rlo = String.fromCharCode(0x202e);
  assert.equal((await c('POST', '/auth/register', { nome: `Gil${rlo}moc.exe`, email: 'gil@exemplo.com', senha: 'segura123', aceite: true, maiorIdade: true })).status, 400);
  assert.equal((await c('POST', '/auth/register', { nome: `Gil${String.fromCharCode(0)}`, email: 'gil@exemplo.com', senha: 'segura123', aceite: true, maiorIdade: true })).status, 400);
  assert.equal((await c('POST', '/auth/register', { nome: 'Gil Souza', email: '  gil@exemplo.com ', senha: 'segura123', aceite: true, maiorIdade: true })).status, 201);
  assert.equal((await client()('POST', '/auth/login', { email: ' gil@exemplo.com  ', senha: 'segura123' })).status, 200);
});

test('documentos: a extensão vem dos bytes ("foto.exe" com PNG vira "foto.png"); emissão no futuro é recusada', async () => {
  const { c } = await account('Hugo Reis', 'hugo@exemplo.com');
  await c('PUT', '/me/profile', PROFILE);
  const jid = (await c('POST', '/journeys', { programaId: 'ugr-master-universitario-estudios-asia-oriental', anoAcademico: '2027/28' })).data.journey.id;
  assert.equal((await c('POST', '/documents/consent', { aceito: true, versao: '2026-11-13' })).status, 200);
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
  const res = await fetch(`${base}/documents/passaporte/files?journeyId=${jid}`, { method: 'POST', body: PNG, headers: { 'Content-Type': 'image/png', 'X-File-Name': 'foto.exe', 'X-Requested-With': 'travessia', Cookie: c.cookie } });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).arquivo.nome, 'foto.png');
  const amanha = future(5);
  assert.equal((await c('PUT', `/documents/passaporte?journeyId=${jid}`, { emitidoEm: amanha })).status, 400);
});

test('finanças, viagem e moradia: mês 2099-13, aluguel 0 e exclusão de id inexistente são recusados', async () => {
  const { c } = await account('Íris Melo', 'iris@exemplo.com');
  await c('PUT', '/me/profile', PROFILE);
  await c('POST', '/journeys', { programaId: 'ugr-master-universitario-estudios-asia-oriental', anoAcademico: '2027/28' });
  assert.equal((await c('POST', '/finance/spending', { mes: '2099-13', categoria: 'moradia', valor: 10 })).status, 400);
  assert.equal((await c('POST', '/living/housing', { nome: 'Quarto', tipo: Object.keys((await c('GET', '/living')).data.tipos)[0], aluguel: 0 })).status, 400);
  assert.equal((await c('DELETE', '/living/housing/nao-existe')).status, 404);
  assert.equal((await c('DELETE', '/travel/quotes/nao-existe')).status, 404);
});

// ---------------------------------------------------------------- P1-08 (b): expurgo da memória do Mentor

test('memória do Mentor: conversas e notas resolvidas vencidas são APAGADAS da base, não só escondidas', async () => {
  const { purgeExpiredMemory } = await import('../server/mentor/memory.js');
  const { aiConfig } = await import('../server/ai/config.js');
  const { id } = await account('Joana Lins', 'joana@exemplo.com');
  const velho = new Date(Date.now() - (aiConfig().retentionDays + 2) * 86_400_000).toISOString();
  const hoje = new Date().toISOString();
  await users.update(id, (u) => {
    u.mentor = { notas: [{ id: 'n1', texto: 'velha', resolvidaEm: velho }, { id: 'n2', texto: 'aberta' }], historico: [], dispensados: {},
      conversas: [{ id: 'c1', atualizadaEm: velho, mensagens: [] }, { id: 'c2', atualizadaEm: hoje, mensagens: [] }] };
  });
  const r = await purgeExpiredMemory();
  assert.ok(r.contas >= 1 && r.conversas >= 1 && r.notas >= 1, JSON.stringify(r));
  const m = users.findById(id).mentor;
  assert.deepEqual(m.conversas.map((c) => c.id), ['c2']);
  assert.deepEqual(m.notas.map((n) => n.id), ['n2']);
  assert.equal((await purgeExpiredMemory()).contas, 0, 'segunda passada não tem o que apagar');
});
