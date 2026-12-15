// Piloto com amigos (lista de correções de 09/12/2026): P0-1 catálogo incompleto não pode parecer completo;
// P0-2 texto legal em rascunho → aviso visível e nenhum arquivo de documento recebido.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-piloto-'));
process.env.DATA_FILE = path.join(tmp, 'db.json');
process.env.RADAR_DATA_FILE = path.join(tmp, 'radar.json');
process.env.MEDIA_DIR = path.join(tmp, 'media');
process.env.DOCS_DIR = path.join(tmp, 'docfiles');
process.env.RADAR_SCHEDULER = 'off';
process.env.RATE_LIMIT_SCALE = '20';
process.env.ADMIN_EMAIL = 'chefe@piloto.dev';
process.env.ADMIN_PASSWORD = 'admin-seguro-123';
// Este arquivo testa o padrão do piloto: sem a exceção que scripts/test.mjs abre para os testes da carteira.
delete process.env.ESTUVIA_TEST_DOCUMENT_UPLOADS;

await import('./fixtures/programas-reais.js'); // mestrados reais do DUA (para criar uma jornada)
const { createApp } = await import('../server/app.js');
const { flush } = await import('../server/store.js');
const { ensureAdminAccount } = await import('../server/admin-seed.js');
const { initRadar, catalogCoverage } = await import('../server/radar/service.js');
const radarDb = await import('../server/radar/db.js');
const { UNIVERSITY_INFO } = await import('../server/radar/registry.js');
const { LEGAL_DRAFT, documentUploadsEnabled } = await import('../server/content/legal.js');
const { systemStatus } = await import('../server/system-status.js');
const { avaliar, REFERENCIA } = await import('../scripts/radar-verify.mjs');

let server;
let base;
before(async () => {
  await initRadar();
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
async function account(email) {
  const c = client();
  const r = await c('POST', '/auth/register', { nome: 'Piloto', email, senha: 'segura123', aceite: true, maiorIdade: true });
  assert.equal(r.status, 201);
  return c;
}
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

// ---------- P0-1: catálogo ----------

test('P0-1: ambiente novo (só o catálogo próprio da UGR) mostra o catálogo como incompleto', async () => {
  const c = await account('cat@piloto.dev');
  const r = await c('GET', '/radar/programs');
  assert.equal(r.status, 200);
  const cob = r.data.cobertura;
  assert.equal(cob.completo, false, 'nunca apresentado como completo');
  assert.equal(cob.universidades, 10);
  assert.equal(cob.catalogoDuaVerificadoEm, null);
  assert.match(cob.aviso, /Catálogo incompleto/);
  assert.match(cob.aviso, /não é a oferta completa/);
  // Todas as universidades que estão sem mestrados aparecem no aviso, pela sigla.
  const vazias = r.data.universidades.filter((u) => !u.total).map((u) => u.sigla);
  assert.ok(vazias.length >= 9, 'só a UGR tem catálogo próprio');
  assert.deepEqual([...cob.semProgramas].sort(), [...vazias].sort());
  for (const s of vazias) assert.ok(cob.aviso.includes(s), s);
  assert.match(cob.catalogoOficialUrl, /^https:\/\/www\.juntadeandalucia\.es\//);
});

test('P0-1: painel admin acusa erro no catálogo sem a importação do DUA', async () => {
  const s = await systemStatus();
  const cat = s.servicos.find((x) => x.id === 'catalogo');
  assert.ok(cat, 'item Catálogo de mestrados no Status');
  assert.equal(cat.estado, 'erro');
  assert.match(cat.detalhe, /npm run radar:import/);
  assert.match(cat.detalhe, /nunca foi importado/);
  assert.equal(s.geral, 'erro', 'o aviso não fica escondido');
});

test('P0-1: com as 10 universidades e importação recente, o catálogo fica completo; vencido, avisa', () => {
  const d = radarDb.data();
  const antes = d.programs.length;
  const now = Date.now();
  for (const u of Object.values(UNIVERSITY_INFO)) {
    if (!d.programs.some((p) => p.universidadeId === u.id)) d.programs.push({ id: `teste-${u.id}`, universidadeId: u.id, nome: `Máster teste ${u.sigla}` });
  }
  const fonte = d.sources.find((s) => s.id === 'dua-catalogo');
  const ok0 = fonte.ultimaVerificacaoOk;
  try {
    fonte.ultimaVerificacaoOk = new Date(now - 2 * 3600e3).toISOString();
    let cob = catalogCoverage({ now });
    assert.equal(cob.completo, true);
    assert.equal(cob.importacaoRecente, true);
    assert.equal(cob.aviso, null);
    assert.deepEqual(cob.semProgramas, []);

    fonte.ultimaVerificacaoOk = new Date(now - 30 * 3600e3).toISOString();
    cob = catalogCoverage({ now });
    assert.equal(cob.completo, true);
    assert.equal(cob.importacaoRecente, false, 'mais de 24 h: o admin vê aviso');
    assert.equal(cob.aviso, null, 'para o estudante, ainda dentro de 72 h');

    fonte.ultimaVerificacaoOk = new Date(now - 5 * 24 * 3600e3).toISOString();
    cob = catalogCoverage({ now });
    assert.equal(cob.desatualizado, true);
    assert.match(cob.aviso, /verificado há 5 dia/);
  } finally {
    fonte.ultimaVerificacaoOk = ok0;
    d.programs.splice(antes);
  }
});

test('P0-1: radar:verify falha sem as 10 universidades ou com importação velha', () => {
  const unis = Object.keys(REFERENCIA).map((id) => ({ id, sigla: id.toUpperCase(), total: id === 'ugr' ? 138 : 0 }));
  let r = avaliar({ total: 138, universidades: unis, cobertura: { catalogoDuaVerificadoEm: null } });
  assert.equal(r.ok, false);
  assert.match(r.problemas.join(' '), /sem mestrados/);
  assert.match(r.problemas.join(' '), /nunca foi importado/);

  const cheias = Object.entries(REFERENCIA).map(([id, total]) => ({ id, sigla: id.toUpperCase(), total }));
  assert.equal(Object.values(REFERENCIA).reduce((a, b) => a + b, 0), 923, 'referência: 923 mestrados no DUA');
  r = avaliar({ total: 923, universidades: cheias, cobertura: { catalogoDuaVerificadoEm: new Date().toISOString(), importacaoRecente: true, horasDesdeCatalogoDua: 1 } });
  assert.equal(r.ok, true);
  r = avaliar({ total: 923, universidades: cheias, cobertura: { catalogoDuaVerificadoEm: '2026-11-30T16:00:00Z', importacaoRecente: false, horasDesdeCatalogoDua: 200 } });
  assert.equal(r.ok, false);
  assert.match(r.problemas[0], /200 h/);
});

// ---------- P0-2: texto legal em rascunho ----------

const legalView = fs.readFileSync(new URL('../public/js/views/legal.js', import.meta.url), 'utf8');

test('P0-2: com [PREENCHER] no texto, LEGAL_DRAFT não pode ser desligado; o aviso de rascunho fica visível', () => {
  if (legalView.includes('[PREENCHER')) assert.equal(LEGAL_DRAFT, true, 'texto com campos a preencher é rascunho');
  if (LEGAL_DRAFT) assert.match(legalView, /data-legal-draft/, 'aviso de rascunho nas páginas legais');
  assert.match(legalView, /Texto provisório/);
});

test('P0-2: envio de arquivos desligado com o texto em rascunho (e nunca ligável em produção)', () => {
  assert.equal(documentUploadsEnabled({}), !LEGAL_DRAFT);
  if (!LEGAL_DRAFT) return;
  assert.equal(documentUploadsEnabled({ ESTUVIA_TEST_DOCUMENT_UPLOADS: 'on' }), false, 'fora do node --test, a variável não vale');
  assert.equal(documentUploadsEnabled({ NODE_TEST_CONTEXT: 'child-v8', ESTUVIA_TEST_DOCUMENT_UPLOADS: 'on', NODE_ENV: 'production' }), false, 'nunca em produção');
  assert.equal(documentUploadsEnabled({ NODE_TEST_CONTEXT: 'child-v8' }), false);
  assert.equal(documentUploadsEnabled(process.env), false, 'este arquivo roda no padrão do piloto');
});

test('P0-2: a API informa o rascunho e recusa qualquer arquivo de documento, mesmo com consentimento', async () => {
  const c = await account('docs@piloto.dev');
  const app = await c('GET', '/content/app');
  assert.equal(app.data.legalRascunho, true);
  assert.equal(app.data.envioDocumentos, false);

  assert.equal((await c('POST', '/documents/consent', { aceito: true, versao: '2026-11-13' })).status, 200);
  for (const doc of ['passaporte', 'antecedentes', 'atestado', 'pessoal']) {
    const r = await c('POST', `/documents/${doc}/files?rotulo=RG`, PDF, { 'Content-Type': 'application/pdf', 'X-File-Name': 'doc.pdf' });
    assert.equal(r.status, 403, doc);
    assert.equal(r.data.codigo, 'envio-desligado');
    assert.match(r.data.error, /provisórios/);
  }
  const files = await c('GET', '/documents/files');
  assert.equal(files.status, 200);
  assert.equal(files.data.arquivos.length, 0, 'nada foi guardado');
  assert.equal(fs.existsSync(path.join(tmp, 'docfiles')) ? fs.readdirSync(path.join(tmp, 'docfiles'), { recursive: true }).filter((f) => String(f).endsWith('.bin')).length : 0, 0);
  // Checklist e status continuam (sem arquivo).
  assert.equal((await c('GET', '/documents/dashboard')).status, 200);
});

test('P0-2: interface esconde o envio e mostra os avisos do piloto', () => {
  const read = (p) => fs.readFileSync(new URL(`../public/js/${p}`, import.meta.url), 'utf8');
  const up = read('components/documents/DocumentUpload.js');
  assert.match(up, /if \(!uploadsOn\(\)\) return h\('div', \{ class: 'du' \}/, 'sem área de envio');
  assert.match(up, /if \(!files\.length \|\| !uploadsOn\(\)\) return null/, 'sem migração de anexos locais');
  assert.match(read('components/documents/MyFolder.js'), /adding \|\| !uploadsOn\(\) \? null/);
  assert.match(read('components/documents/MissionDocuments.js'), /uploadsOn\(\) \? h\('button'/);
  assert.match(read('app.js'), /Piloto fechado: Termos e Política de Privacidade provisórios/);
  assert.match(fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'), /id="pilot-legal"/);
});

// ---------- P1-3: Mentor Guiado e o pedido já na Espanha ----------

test('P1-3: perguntar sobre pedir a estância já na Espanha traz os dois caminhos e a Missão 5.10', async () => {
  const c = await account('mentor@piloto.dev');
  const perguntas = [
    'Posso entrar como turista e pedir a estância de estudos já na Espanha?',
    'Dá pra pedir o visto de estudante estando na Espanha?',
    '¿Puedo entrar como turista y pedir la estancia por estudios ya en España?',
    'Can I enter as a tourist and apply for the student stay already in Spain?',
  ];
  for (const mensagem of perguntas) {
    const r = await c('POST', '/mentor/message', { mensagem });
    assert.equal(r.status, 200, mensagem);
    assert.equal(r.data.intencao, 'rota-espanha', mensagem);
    const t = r.data.texto;
    assert.match(t, /Missão 5\.10/);
    assert.match(t, /No consulado, antes de viajar/);
    assert.match(t, /Já na Espanha, entrando como turista/);
    assert.match(t, /RD 1155\/2024, art\. 54\.3/);
    assert.match(t, /20\/05\/2025/);
    assert.match(t, /primeiros 30 dias/);
    assert.match(t, /sem resposta, o pedido é considerado negado/);
    assert.match(t, /não viaje para fora da Espanha durante a análise/);
    assert.match(t, /Nenhum dos dois garante/);
    assert.ok(r.data.fontes.some((f) => /art\. 54\.3/.test(f.titulo)), 'cita o RD 1155/2024');
  }
  // Com jornada: o botão abre a Missão 5.10.
  const j = await c('POST', '/journeys', { programaId: 'ugr-master-universitario-estudios-asia-oriental', anoAcademico: '2027/28' });
  assert.equal(j.status, 201);
  const r = await c('POST', '/mentor/message', { mensagem: perguntas[0], contexto: { journeyId: j.data.journey.id } });
  assert.ok(r.data.sugestoes.some((s) => s.rota === `/j/${j.data.journey.id}/m/5.10`), JSON.stringify(r.data.sugestoes));
});

test('P1-3: perguntas vizinhas não caem no caminho da Espanha', async () => {
  const c = await account('mentor2@piloto.dev');
  for (const mensagem of ['Qual é o meu consulado?', 'Quanto preciso comprovar para o visto?', 'Cheguei na Espanha!']) {
    const r = await c('POST', '/mentor/message', { mensagem });
    assert.notEqual(r.data.intencao, 'rota-espanha', mensagem);
  }
});

// ---------- P1-2 e P1-4: datas do DUA e detalhes do Consulado em São Paulo ----------

test('P1-4: missões 2.1, 5.4, 5.5 e 9.8 mostram o detalhe de São Paulo com fonte e data', async () => {
  const { missionById } = await import('../server/content/rounds.js');
  const { sourceById } = await import('../server/content/sources.js');
  const sp = (id) => (missionById(id).comoExecutar || []).find((p) => /São Paulo/.test(p.titulo));
  assert.ok(sourceById('O39')?.revisadoEm, 'fonte do consulado com data');
  for (const id of ['2.1', '5.4', '5.5', '9.8']) {
    const p = sp(id);
    assert.ok(p, `Missão ${id}`);
    assert.match(p.texto, /O39, conferido em 09\/12\/2026/, id);
    assert.ok(missionById(id).fontes.includes('O39'), id);
  }
  assert.match(sp('5.5').texto, /sem carência, sem copagamento.*sem limite de cobertura/);
  assert.match(sp('5.5').texto, /Seguro-viagem não é aceito/);
  assert.match(sp('5.4').texto, /Imposto de Renda, holerites dos últimos 3 meses e extratos .*assinados e carimbados/);
  assert.match(sp('5.4').texto, /Carta ou declaração do banco não é aceita/);
  assert.match(sp('2.1').texto, /2 páginas em branco/);
  assert.match(sp('2.1').texto, /RG \(ou RNE\) válido por pelo menos 180 dias/);
  assert.match(JSON.stringify(missionById('5.4').comoExecutar), /€600\/mês em 2026, €7\.200/);
});

// Atualizado em 15/12/2026: a Junta publicou o calendário oficial 2027/28 da Fase 1 (O40). O teste antigo proibia
// qualquer data de 2027/28 como oficial; agora EXIGE as datas oficiais da Fase 1 e continua proibindo datas
// inventadas para as Fases 2 e 3, que seguem "pendientes de publicación".
test('P1-2: Fase 1 de 2027/28 com as datas oficiais; Fases 2 e 3 sem data oficial inventada', async () => {
  const { missionById } = await import('../server/content/rounds.js');
  const { DUA_OFFICIAL } = await import('../server/content/dua-calendar.js');
  const { sourceById } = await import('../server/content/sources.js');
  const m32 = JSON.stringify(missionById('3.2'));
  assert.match(m32, /Calendário 2027\/28: Fase 1 oficial/);
  for (const d of ['13 a 29 de janeiro de 2027', '15 de fevereiro de 2027', '19 a 23 de fevereiro', '12 a 16 de março', '6 a 8 de abril de 2027']) assert.ok(m32.includes(d), d);
  assert.match(m32, /Fases 2 e 3 de 2027\/28: não publicadas/);
  const m22 = JSON.stringify(missionById('2.2'));
  assert.match(m22, /Fase 1, 29 de janeiro de 2027/);
  assert.match(m22, /Fases 2 e 3 de 2027\/28: ainda não publicadas, por confirmar/);
  // Fonte registrada com data de conferência.
  assert.equal(sourceById('O40').revisadoEm, '2026-12-15');
  // O calendário de conteúdo só traz a Fase 1; 2 e 3 ficam marcadas como não publicadas.
  const cal = DUA_OFFICIAL['2027/2028'];
  assert.deepEqual(cal.naoPublicadas, [2, 3]);
  assert.deepEqual(cal.windows.map((w) => w.fase), [1]);
  assert.ok(cal.events.every((e) => e.fase === 1 && e.confirmacao === 'confirmado'));
  // Nenhuma data de setembro ou outubro de 2027 aparece como oficial no texto das missões.
  const tudo = fs.readFileSync(new URL('../server/content/rounds.js', import.meta.url), 'utf8');
  for (const m of tudo.matchAll(/[^.]*\b\d{1,2} de (setembro|outubro)( de 2027)?[^.]*\./g)) {
    if (/2026\/27|ciclo anterior|referência|estimativa|exemplo/.test(m[0])) continue;
    assert.doesNotMatch(m[0], /Fase [23]/, m[0]);
  }
});
