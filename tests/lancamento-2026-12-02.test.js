// Correções do relatório de prontidão de 02/12/2026: compatibilidade do Radar, coleta das fichas UGR,
// 2027/28 desatualizado, dica da Missão 9.10, data de entrada, substituição de documento, senha errada ≠ sessão
// expirada e verificação em duas etapas do admin.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-lanc-'));
process.env.DATA_FILE = path.join(tmp, 'db.json');
process.env.MEDIA_DIR = path.join(tmp, 'media');
process.env.DOCS_DIR = path.join(tmp, 'docs');
process.env.ADMIN_EMAIL = 'chefe@lanc.dev';
process.env.ADMIN_PASSWORD = 'admin-seguro-123';
process.env.RATE_LIMIT_SCALE = '50';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
process.env.MENTOR_PROVIDER = 'none';

await import('./fixtures/programas-reais.js');
const { createApp } = await import('../server/app.js');
const { flush, users } = await import('../server/store.js');
const { ensureAdminAccount } = await import('../server/admin-seed.js');
const { compatibility } = await import('../server/radar/service.js');
const { opportunityState } = await import('../server/radar/status.js');
const { totp, verifyTotp, base32Decode, base32Encode, mfaChallenge } = await import('../server/mfa.js');
const { COOKIE } = await import('../server/security.js');
const { missionDetail } = await import('../server/journey-engine.js');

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
  const call = async (method, url, body, headers = {}) => {
    const h = { 'X-Requested-With': 'travessia', ...headers };
    const raw = Buffer.isBuffer(body);
    if (!raw) h['Content-Type'] = 'application/json';
    if (call.cookie) h.Cookie = call.cookie;
    const res = await fetch(base + url, { method, headers: h, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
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
  return { c, id: r.data.user.id };
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

test('Radar: compatibilidade vem do curso e da área, não da situação da graduação', () => {
  const info = { nome: 'Máster Universitario en Ingeniería Informática', ramos: ['Ingeniería y Arquitectura'] };
  const direito = { nome: 'Máster en Abogacía', ramos: ['Ciencias Sociales y Jurídicas'] };
  // Antes: formacao = "Graduação concluída" → sempre "baixa" (filtro "Compatíveis" vazio para todos).
  assert.equal(compatibility({ formacao: 'Graduação concluída', graduacao: 'Ciência da Computação', area: 'Computação e Tecnologia da Informação' }, info), 'alta');
  assert.equal(compatibility({ formacao: 'Graduação concluída', area: 'Direito' }, direito), 'alta');
  assert.equal(compatibility({ area: 'Relações Internacionais' }, direito), 'media', 'mesma grande área do DUA');
  assert.equal(compatibility({ area: 'Medicina' }, info), 'baixa');
  assert.equal(compatibility({ formacao: 'Graduação concluída' }, info), null, 'sem curso nem área: não estima');
});

test('Radar: ciclo sem datas vira "desatualizado" quando a fonte do calendário parou', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const fresh = { ultimaVerificacaoOk: new Date(now - 3600e3).toISOString() };
  const stale = { ultimaVerificacaoOk: new Date(now - 60 * 86400e3).toISOString(), falhando: true };
  assert.equal(opportunityState({}, [], [], fresh, null, now).estado, 'nao-anunciado');
  assert.equal(opportunityState({}, [], [], stale, null, now).estado, 'desatualizado');
  assert.equal(opportunityState({}, [], [], {}, null, now).estado, 'nao-anunciado', 'fonte nunca consultada: sem alarme');
});

test('Missão 9.10 diz o que falta e a data de entrada recusa datas absurdas', async () => {
  const { c, id } = await account('Lia Prado', 'lia@lanc.dev');
  await c('PUT', '/me/profile', { nacionalidade: 'Brasileira', paisResidencia: 'Brasil', estado: 'BA', formacao: 'Graduação concluída', espanhol: 'B2', onboardingConcluido: true });
  const jid = (await c('POST', '/journeys', { universidadeId: 'ugr', anoAcademico: '2027/28', duracaoMeses: 12 })).data.journey.id;
  // A 9.10 ainda está bloqueada para o cliente: confere a dica direto no motor.
  const user = users.findById(id);
  const m = missionDetail(user, user.journeys.find((j) => j.id === jid), '9.10');
  const viavel = m.objetivos.find((o) => o.id === 'viavel');
  assert.match(viavel.dica, /^Para concluir, falta: /);
  assert.match(viavel.dica, /calcular os custos|registrar quanto/);
  const r = await c('POST', `/journeys/${jid}/prior-progress`, { etapa: 'na-espanha', confirmo: true, dataEntrada: '1901-01-01' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /mais de 5 anos/);
});

test('Documentos: substituir duas vezes seguidas (v1 → v2 → v3) usando o id do arquivo mostrado', async () => {
  const { c } = await account('Rui Gomes', 'rui@lanc.dev');
  assert.equal((await c('POST', '/documents/consent', { aceito: true, versao: '2026-11-13' })).status, 200);
  const hdr = { 'Content-Type': 'image/png', 'X-File-Name': 'historico.png' };
  const v1 = await c('POST', '/documents/historico/files', PNG, hdr);
  assert.equal(v1.status, 201);
  const v2 = await c('POST', `/documents/historico/files?serie=${v1.data.arquivo.id}`, PNG, hdr);
  assert.equal(v2.status, 201);
  const shown = v2.data.documento.arquivos[0];
  assert.equal(shown.serie, v1.data.arquivo.id, 'a série é exposta ao cliente');
  // A interface antiga mandava o id do arquivo mais recente (v2): agora também funciona.
  const v3 = await c('POST', `/documents/historico/files?serie=${shown.id}`, PNG, hdr);
  assert.equal(v3.status, 201, JSON.stringify(v3.data));
  assert.equal(v3.data.arquivo.versao, 3);
  assert.equal((await c('POST', '/documents/historico/files?serie=inexistente', PNG, hdr)).status, 404);
  const big = Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]);
  assert.equal((await c('POST', '/documents/historico/files', big, hdr)).status, 413, 'acima de 4 MB (limite da Vercel)');
});

test('senha errada responde 403/400, nunca 401 (401 leva a interface ao login)', async () => {
  const { c } = await account('Ana Leal', 'ana@lanc.dev');
  assert.equal((await c('POST', '/auth/change-password', { atual: 'errada999', nova: 'outraSegura456' })).status, 403);
  assert.equal((await c('DELETE', '/me', { senha: 'errada999' })).status, 403);
  assert.equal((await c('GET', '/me')).status, 200, 'a sessão continua');
});

test('TOTP: confere com o vetor do RFC 6238 e aceita ±30 s', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(base32Decode(secret).toString(), '12345678901234567890');
  assert.equal(totp(secret, Math.floor(59 / 30)), '287082'); // RFC 6238, SHA-1, T=59 (8 dígitos 94287082)
  const now = Date.now();
  assert.notEqual(verifyTotp(secret, totp(secret, Math.floor(now / 30000) - 1), now), null);
  assert.equal(verifyTotp(secret, totp(secret, Math.floor(now / 30000) - 3), now), null);
  assert.equal(verifyTotp(secret, 'abcdef', now), null);
});

test('admin com verificação em duas etapas: senha só rende desafio, código uma vez só', async () => {
  const admin = client();
  assert.equal((await admin('POST', '/auth/login', { email: 'chefe@lanc.dev', senha: 'admin-seguro-123' })).status, 200);
  assert.equal((await admin('GET', '/admin/mfa')).data.ativo, false);
  assert.equal((await admin('POST', '/admin/mfa/iniciar', { senha: 'errada' })).status, 403);
  const ini = await admin('POST', '/admin/mfa/iniciar', { senha: 'admin-seguro-123' });
  assert.equal(ini.status, 200);
  assert.match(ini.data.otpauth, /^otpauth:\/\/totp\//);
  assert.equal((await admin('POST', '/admin/mfa/confirmar', { codigo: '000000' === totp(ini.data.segredo) ? '111111' : '000000' })).status, 400);
  assert.equal((await admin('POST', '/admin/mfa/confirmar', { codigo: totp(ini.data.segredo) })).status, 200);
  assert.equal((await admin('GET', '/admin/mfa')).data.ativo, true, 'a sessão de quem ativou continua');
  const me = users.findByEmail('chefe@lanc.dev');
  assert.equal(JSON.stringify((await admin('GET', '/me')).data).includes(me.mfa.segredo), false, 'o segredo nunca vai ao cliente');

  const c = client();
  const step1 = await c('POST', '/auth/login', { email: 'chefe@lanc.dev', senha: 'admin-seguro-123' });
  assert.equal(step1.status, 200);
  assert.equal(step1.data.mfa, true);
  assert.equal(c.cookie, '', 'sem sessão antes do código');
  // O desafio não serve como sessão, nem posto no cookie.
  const fake = client();
  fake.cookie = `${COOKIE}=${mfaChallenge(me)}`;
  assert.equal((await fake('GET', '/admin/users')).status, 401);
  assert.equal((await c('POST', '/auth/login/mfa', { desafio: step1.data.desafio, codigo: 'abcdef' })).status, 400);
  assert.equal((await c('POST', '/auth/login/mfa', { desafio: 'x'.repeat(20), codigo: '123456' })).status, 401);
  // O código usado para ativar não vale de novo (mesmo passo de 30 s).
  const now = Date.now();
  const proximo = totp(me.mfa.segredo, Math.floor(now / 30000) + 1);
  const ok = await c('POST', '/auth/login/mfa', { desafio: step1.data.desafio, codigo: proximo });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.user.email, 'chefe@lanc.dev');
  assert.equal((await c('GET', '/admin/mfa')).status, 200);
  const again = client();
  const s2 = await again('POST', '/auth/login', { email: 'chefe@lanc.dev', senha: 'admin-seguro-123' });
  assert.equal((await again('POST', '/auth/login/mfa', { desafio: s2.data.desafio, codigo: proximo })).status, 400, 'código já usado');
});

test('Mentor IA: "Adicionei à sua agenda" sem confirmação é barrado pela guarda', async () => {
  const { guardOutput } = await import('../server/ai/guard.js');
  for (const frase of ['Adicionei à sua agenda a revisão de amanhã.', 'Coloquei o prazo no seu calendário.', 'Incluí a tarefa na sua lista.']) {
    assert.deepEqual(guardOutput(frase, { systemPrompt: 'x' }).bloqueios, ['acao-falsa'], frase);
  }
  assert.deepEqual(guardOutput('Posso adicionar à sua agenda se você confirmar.', { systemPrompt: 'x' }).bloqueios, []);
});
