// Correções P2 do relatório de lançamento de 30/11/2026:
// tradução do guia da cidade, "Sair" que invalida o token no servidor, nota de admin inexistente e
// paginação da lista de alunos.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-p2-'));
process.env.DATA_FILE = path.join(tmp, 'db.json');
process.env.MEDIA_DIR = path.join(tmp, 'media');
process.env.ADMIN_EMAIL = 'chefe@exemplo.com';
process.env.ADMIN_PASSWORD = 'admin-seguro-123';
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
process.env.MENTOR_PROVIDER = 'none';

const { createApp } = await import('../server/app.js');
const { flush, users, newId } = await import('../server/store.js');
const { ensureAdminAccount } = await import('../server/admin-seed.js');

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
  const c = { cookie: '' };
  c.call = async (method, url, body, cookie = c.cookie) => {
    const headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia', 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130.0' };
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie');
    if (set && cookie === c.cookie) c.cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  return c;
}

// ---------------------------------------------------------------- P2-01: tradução do guia da cidade

test('o aviso "Guia de X: em breve" da missão é traduzido para espanhol e inglês', async () => {
  // O texto vem do código da missão, não de uma cópia: se alguém mudar a frase, este teste quebra.
  const src = fs.readFileSync(new URL('../public/js/components/MissionTools.js', import.meta.url), 'utf8');
  const tpl = src.match(/`(Guia de \$\{[^`]*?: em breve\.[^`]*)`/);
  assert.ok(tpl, 'frase do guia da cidade em MissionTools.js');
  const frase = tpl[1].replace(/\$\{[^}]+\}/, 'Sevilha');

  // i18n.js é código de navegador: o mínimo do DOM para importar e trocar o idioma.
  globalThis.addEventListener ??= () => {};
  globalThis.dispatchEvent ??= () => true;
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
  globalThis.document ??= { documentElement: { lang: '', dataset: {} }, title: '', querySelectorAll: () => [], querySelector: () => null };
  const i18n = await import(pathToFileURL(path.resolve('public/js/i18n.js')).href);

  i18n.setLanguage('es');
  assert.match(i18n.t(frase), /^Guía de Sevilha: próximamente\./);
  i18n.setLanguage('en');
  assert.match(i18n.t(frase), /^Guide to Sevilha: coming soon\./);
  assert.equal(i18n.t('Nada pendente agora'), 'Nothing pending now');
  assert.equal(i18n.t('3 precisam de atenção'), '3 need attention');
  i18n.setLanguage('pt');
});

// ---------------------------------------------------------------- P2-05: "Sair" invalida o token

test('"Sair" invalida o token daquela sessão no servidor, sem derrubar os outros aparelhos', async () => {
  const celular = client();
  const notebook = client();
  assert.equal((await celular.call('POST', '/auth/register', { nome: 'Lia', email: 'lia@exemplo.com', senha: 'segura123', aceite: true, maiorIdade: true })).status, 201);
  assert.equal((await notebook.call('POST', '/auth/login', { email: 'lia@exemplo.com', senha: 'segura123' })).status, 200);

  const copiado = celular.cookie; // alguém copiou o cookie desta sessão
  assert.equal((await celular.call('POST', '/auth/logout')).status, 200);

  assert.equal((await celular.call('GET', '/me', undefined, copiado)).status, 401, 'o token copiado não vale mais');
  assert.equal((await notebook.call('GET', '/me')).status, 200, 'a outra sessão continua');

  const u = users.findByEmail('lia@exemplo.com');
  assert.equal(u.sessoesEncerradas.length, 1);
  assert.ok(u.sessoesEncerradas[0].ate > Date.now());

  // A exportação de dados não leva a lista interna de sessões encerradas.
  const exp = await notebook.call('GET', '/me/export');
  assert.equal(exp.status, 200);
  assert.ok(!JSON.stringify(exp.data).includes('sessoesEncerradas'));

  // "Sair de todos" troca a versão do token: a lista deixa de ser necessária.
  assert.equal((await notebook.call('POST', '/auth/logout-all')).status, 200);
  assert.deepEqual(users.findByEmail('lia@exemplo.com').sessoesEncerradas, []);
});

test('"Sair" sem cookie ou com token inválido continua respondendo ok', async () => {
  const anon = client();
  assert.equal((await anon.call('POST', '/auth/logout')).status, 200);
  assert.equal((await anon.call('POST', '/auth/logout', undefined, 'tv_session=lixo')).status, 200);
});

// ---------------------------------------------------------------- P2-06 e P2-07: admin

const admin = client();

test('apagar uma anotação que não existe responde 404', async () => {
  assert.equal((await admin.call('POST', '/auth/login', { email: 'chefe@exemplo.com', senha: 'admin-seguro-123' })).status, 200);
  const aluno = users.findByEmail('lia@exemplo.com');
  const r = await admin.call('DELETE', `/admin/users/${aluno.id}/notes/nao-existe`);
  assert.equal(r.status, 404);
  assert.match(r.data.error, /Anotação não encontrada/);

  const nova = await admin.call('POST', `/admin/users/${aluno.id}/notes`, { texto: 'Ligar na segunda.' });
  assert.ok(nova.status < 300);
  const nota = nova.data.notas[0];
  assert.equal((await admin.call('DELETE', `/admin/users/${aluno.id}/notes/${nota.id}`)).status, 200);
  assert.equal((await admin.call('DELETE', `/admin/users/${aluno.id}/notes/${nota.id}`)).status, 404, 'a segunda vez já não existe');
});

test('a lista de alunos do admin vem paginada (50 por padrão, até 200)', async () => {
  const agora = new Date().toISOString();
  for (let i = 0; i < 60; i++) {
    await users.create({ id: newId(), email: `aluno${i}@exemplo.com`, passwordHash: 'x', tokenVersion: 1, createdAt: agora, profile: { nome: `Aluno ${i}`, apelido: `A${i}` }, journeys: [] });
  }
  const p1 = await admin.call('GET', '/admin/users');
  assert.equal(p1.status, 200);
  assert.equal(p1.data.users.length, 50);
  assert.equal(p1.data.total, 61); // 60 + Lia
  assert.equal(p1.data.limite, 50);

  const tudo = await admin.call('GET', '/admin/users?limite=100');
  assert.equal(tudo.data.users.length, 61);

  const resto = await admin.call('GET', '/admin/users?inicio=50');
  assert.equal(resto.data.users.length, 11);
  assert.ok(!resto.data.users.some((u) => p1.data.users.some((x) => x.id === u.id)), 'a segunda página não repete a primeira');

  assert.equal((await admin.call('GET', '/admin/users?limite=5000')).data.limite, 200);
  assert.equal((await admin.call('GET', '/admin/users?limite=abc')).data.limite, 50);
  assert.equal((await admin.call('GET', '/admin/users?q=aluno1')).data.total, 11); // aluno1, aluno10..19
});
