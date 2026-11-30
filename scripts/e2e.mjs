// Varredura de ponta a ponta no navegador (Chrome headless + playwright-core).
// Sobe um servidor LOCAL isolado (base JSON temporária, sem nenhuma credencial real) e percorre, pela interface:
// páginas públicas, cadastro, onboarding completo, todas as telas do aluno, todas as missões liberadas,
// sair/entrar, painel admin e as telas principais no celular. Falha (código 1) se algo quebrar.
//
// Uso: npm run test:e2e        (precisa do Google Chrome instalado; no GitHub Actions o ubuntu-latest já tem)
// Variáveis: E2E_CHROME_CHANNEL (padrão "chrome"), E2E_PORT (padrão 4899), E2E_OUT (pasta das capturas),
// E2E_DEBUG=1 (mostra cada pergunta do onboarding).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PORT = Number(process.env.E2E_PORT) || 4899;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'estuvia-e2e-'));
const OUT = process.env.E2E_OUT || path.join(tmp, 'capturas');
fs.mkdirSync(OUT, { recursive: true });
const ADMIN = { email: 'admin@e2e.local', senha: 'AdminE2E12345' };

// ---------------------------------------------------------------- servidor isolado
const env = {
  ...process.env,
  NODE_ENV: 'development', APP_ENV: 'development', PORT: String(PORT),
  DB_PROVIDER: 'json', STORAGE_PROVIDER: 'local',
  DATA_FILE: path.join(tmp, 'db.json'), MEDIA_DIR: path.join(tmp, 'media'), DOCS_DIR: path.join(tmp, 'docs'),
  DOTENV_CONFIG_PATH: path.join(tmp, 'sem-env'), // o .env de desenvolvimento nunca é lido
  ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.senha, MENTOR_PROVIDER: 'none', RADAR_SCHEDULER: 'off',
};
for (const k of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'JWT_SECRET', 'DOCUMENTS_KEY', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'RESEND_API_KEY', 'INVITE_CODES']) delete env[k];
const srv = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let srvLog = '';
srv.stdout.on('data', (d) => { srvLog += d; });
srv.stderr.on('data', (d) => { srvLog += d; });
const stopServer = () => { try { srv.kill(); } catch { /* já saiu */ } };
process.on('exit', stopServer);

async function waitHealth() {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).ok) return; } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`servidor não subiu em 60 s\n${srvLog.slice(-2000)}`);
}

// ---------------------------------------------------------------- registro dos resultados
const results = [];
const rec = (area, flow, ok, detail = '') => {
  results.push({ area, flow, ok, detail });
  console.log(`${ok ? 'ok   ' : 'FALHA'} ${area} | ${flow}${detail ? ` — ${detail}` : ''}`);
};

let browser;
async function ctx(name, viewport = { width: 1366, height: 900 }) {
  const mobile = viewport.width < 500;
  const context = await browser.newContext({ viewport, locale: 'pt-BR', isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(`JS: ${e.message}`));
  page.on('console', (m) => {
    // 401 do GET /me em páginas públicas e 503 do "esqueci a senha" sem e-mail configurado são esperados.
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`console: ${m.text().slice(0, 200)}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 500 && r.url().includes('/api/') && !/forgot-password|mentor\/transcribe/.test(r.url())) errs.push(`${r.status()} ${r.request().method()} ${r.url().replace(BASE, '')}`);
  });
  const call = async (method, url, data) => {
    const res = await page.request.fetch(`${BASE}/api${url}`, { method, data, headers: { 'X-Requested-With': 'travessia', Origin: BASE } });
    return { status: res.status(), body: await res.json().catch(() => ({})) };
  };
  return { name, context, page, errs, call, mobile };
}

const shotName = (s) => s.replace(/[^\w]+/g, '_').replace(/_+/g, '_').slice(0, 80);

async function visit(p, area, hash, { minText = 120, expect } = {}) {
  p.errs.length = 0;
  try {
    await p.page.goto('about:blank');
    await p.page.goto(`${BASE}/#${hash}`);
    await p.page.locator('main').first().waitFor({ timeout: 15000 });
    await p.page.waitForTimeout(1200);
    const text = (await p.page.locator('main').first().innerText()).trim();
    await p.page.screenshot({ path: path.join(OUT, `${area}-${shotName(hash)}-${p.name}.png`) });
    const problems = [...p.errs];
    if (/Página não encontrada|Em construção|Algo deu errado|Não foi possível carregar/.test(text)) problems.push('tela de erro');
    const landedOn = new URL(p.page.url()).hash.slice(1);
    if (!/visitante/.test(p.name) && /^\/(entrar|cadastro)$/.test(landedOn) && !/entrar|cadastro/.test(hash)) problems.push('mandou para o login');
    if (text.length < minText) problems.push(`conteúdo curto (${text.length} car.)`);
    if (await p.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)) problems.push('rolagem horizontal');
    if (expect && !expect.test(text)) problems.push(`não achou ${expect}`);
    rec(area, `${hash} [${p.name}]`, !problems.length, problems.join('; '));
    return text;
  } catch (e) {
    rec(area, `${hash} [${p.name}]`, false, e.message.split('\n')[0]);
    return '';
  }
}

async function register(p, nome, email) {
  await p.page.goto(`${BASE}/#/cadastro`);
  await p.page.locator('input[name="nome"]').fill(nome);
  await p.page.locator('input[name="email"]').fill(email);
  await p.page.locator('input[name="senha"]').fill('Segura12345');
  await p.page.locator('label[for="auth-aceite"]').click();
  await p.page.locator('label[for="auth-maior"]').click();
  await p.page.locator('form button[type="submit"]').first().click();
  await p.page.waitForURL(/jornadas\/nova/, { timeout: 15000 });
}

// Responde o onboarding pela interface, como uma pessoa: escolhe opções, abre as listas, preenche o que pedir.
async function onboarding(p) {
  const page = p.page;
  const totals = [];
  let last = '';
  let same = 0;
  for (let i = 0; i < 70; i++) {
    if (!/jornadas\/nova/.test(page.url())) break;
    const main = page.locator('main').first();
    const title = ((await main.locator('h1').first().innerText().catch(() => '')) || '').trim();
    if (/^Pronto/.test(title)) return { ok: true, totals, steps: i };
    const counter = (await page.locator('.ob-count').first().innerText().catch(() => '')).trim();
    const m = counter.match(/(\d+) de (\d+)/);
    if (m) totals.push(Number(m[2]));
    if (process.env.E2E_DEBUG) console.log('  onboarding:', counter, title);
    const key = title + counter;
    same = key === last ? same + 1 : 0;
    last = key;
    if (same > 4) return { ok: false, totals, detail: `travou em "${title}" (${counter})` };

    for (const el of await main.locator('input[type="text"]:visible, input:not([type]):visible, input[type="number"]:visible, textarea:visible').all()) {
      if (!(await el.inputValue())) await el.fill(/number/.test((await el.getAttribute('type')) || '') ? '20000' : 'Administração').catch(() => {});
    }
    for (const c of await main.locator('[role="combobox"]:visible').all()) {
      await c.click().catch(() => {});
      await page.waitForTimeout(300);
      const search = page.locator('input.ui-select-search:visible').first();
      if (await search.count()) { await search.fill(/gradua/i.test(title) ? 'USP' : ''); await page.waitForTimeout(400); }
      const opts = page.locator('[role="option"]:visible');
      const n = await opts.count();
      if (n) await opts.nth(Math.min(1, n - 1)).click().catch(() => {});
      await page.waitForTimeout(400);
    }
    const cont = main.locator('button:visible', { hasText: /Continuar|Criar meu plano|Responder o que falta/i });
    const opt = main.locator('button:visible:not([aria-label]):not([role="combobox"])');
    // Na revisão, as linhas levam de volta às perguntas: só o botão final conta.
    if ((counter === 'Revisão' || same > 0) && (await cont.count())) await cont.last().click().catch(() => {});
    else if (await opt.count()) await opt.first().click().catch(() => {});
    else if (await cont.count()) await cont.last().click().catch(() => {});
    await page.waitForTimeout(700);
  }
  return { ok: false, totals, detail: `não chegou ao fim (${page.url().replace(BASE, '')})` };
}

let exitCode = 1;
try {
  await waitHealth();
  browser = await chromium.launch({ channel: process.env.E2E_CHROME_CHANNEL || 'chrome', headless: true });

  // 1. Público
  const guest = await ctx('visitante');
  for (const h of ['/', '/sobre', '/manual', '/privacidade', '/termos', '/entrar', '/cadastro', '/esqueci-senha']) await visit(guest, 'publico', h, { minText: 40 });

  // 2. Cadastro + onboarding pela interface
  const st = await ctx('desktop');
  const stamp = Date.now().toString(36);
  const email = `aluna.${stamp}@e2e.local`;
  await register(st, 'Aluna Teste', email);
  rec('conta', 'Cadastro pela interface', (await st.call('GET', '/me')).status === 200);
  const ob = await onboarding(st);
  rec('onboarding', `Onboarding completo pela interface (${ob.steps ?? '?'} telas)`, ob.ok, ob.detail || '');
  const growing = ob.totals.some((t, i) => i > 0 && t > ob.totals[i - 1]);
  rec('onboarding', 'Total de perguntas nunca cresce no meio do fluxo', !growing, ob.totals.join(' → '));
  const me = await st.call('GET', '/me');
  const jid = (me.body.journeys || me.body.user?.journeys || [])[0]?.id || (await st.call('GET', '/journeys')).body.journeys?.[0]?.id;
  rec('onboarding', 'Jornada criada', Boolean(jid));

  // 3. Telas do aluno
  const home = await visit(st, 'aluno', '/');
  rec('aluno', 'Card "Documentos" da home tem linha de status', /Documentos\s*\n\s*(\d+ de \d+ prontos|Tudo pronto|Nada pendente agora|\d+ precisa)/.test(home));
  const routes = ['/jornadas', `/j/${jid}`, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((r) => `/j/${jid}/r/${r}`),
    '/mestrados', '/oportunidades', '/agenda', '/financiamento', '/novo-lar', '/viagem', '/documentos', '/mentor', '/mentor/memoria',
    '/comunidade', '/comunidade/grupos', '/comunidade/salvos', '/conquistas', '/fontes', '/perfil'];
  for (const h of routes) await visit(st, 'aluno', h);

  // 4. Todas as missões liberadas
  const jv = await st.call('GET', `/journeys/${jid}`);
  const ids = new Set();
  const walk = (o) => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); if (typeof o.id === 'string' && /^\d\.\d{1,2}$/.test(o.id)) ids.add(o.id); Object.values(o).forEach(walk); };
  walk(jv.body);
  const bad = [];
  for (const id of ids) {
    st.errs.length = 0;
    await st.page.goto('about:blank');
    await st.page.goto(`${BASE}/#/j/${jid}/m/${id}`);
    await st.page.locator('main').first().waitFor();
    await st.page.waitForTimeout(600);
    const t = (await st.page.locator('main').first().innerText()).trim();
    if (t.length < 150 || /Página não encontrada|Algo deu errado/.test(t) || st.errs.length) bad.push(`${id}${st.errs[0] ? ` (${st.errs[0]})` : ''}`);
  }
  rec('missoes', `Abrir as ${ids.size} missões liberadas`, ids.size > 10 && !bad.length, bad.slice(0, 8).join(', '));

  // 5. Dados pela API com a sessão da interface
  for (const [flow, m, u, d] of [
    ['Mentor responde', 'POST', '/mentor/message', { mensagem: 'Quais documentos preciso para o DUA?' }],
    ['Exportar meus dados', 'GET', '/me/export'],
    ['Publicar na comunidade', 'POST', '/community/posts', { tipo: 'publicacao', categoria: 'vagas-mestrado', texto: `Teste E2E ${stamp}` }],
    ['Consentimento de documentos', 'POST', '/documents/consent', { aceito: true, versao: '2026-11-13' }],
  ]) {
    const r = await st.call(m, u, d);
    rec('dados', flow, r.status < 300, `${m} ${u} → ${r.status} ${r.body.error || ''}`.trim());
  }

  // 6. Sair (o token deixa de valer) e entrar de novo pela interface
  const copiado = (await st.context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
  await st.call('POST', '/auth/logout', {});
  const reuso = await fetch(`${BASE}/api/me`, { headers: { Cookie: copiado } });
  rec('conta', 'Depois de "Sair", o token copiado não vale mais', reuso.status === 401, `→ ${reuso.status}`);
  await st.page.goto(`${BASE}/#/entrar`);
  await st.page.locator('input[type="email"]').fill(email);
  await st.page.locator('input[type="password"]').fill('Segura12345');
  await st.page.locator('form button[type="submit"]').click();
  await st.page.waitForTimeout(2000);
  rec('conta', 'Entrar pela interface', (await st.call('GET', '/me')).status === 200);

  // 7. Celular
  const mob = await ctx('celular', { width: 390, height: 844 });
  await mob.context.addCookies(await st.context.cookies());
  for (const h of ['/', `/j/${jid}`, `/j/${jid}/m/1.1`, '/documentos', '/mentor', '/comunidade', '/financiamento', '/perfil', '/mestrados']) await visit(mob, 'celular', h);
  await visit(mob, 'celular', `/j/${jid}/m/1.1`);
  await mob.page.mouse.wheel(0, 600);
  await mob.page.waitForTimeout(600);
  const fabHidden = await mob.page.evaluate(() => {
    const fab = document.querySelector('.mt-fab');
    return !fab || getComputedStyle(fab).opacity === '0';
  });
  rec('celular', 'Botão da EstuvIA se recolhe ao rolar para baixo', fabHidden);
  const mg = await ctx('celular-visitante', { width: 390, height: 844 });
  for (const h of ['/', '/cadastro', '/privacidade']) await visit(mg, 'celular', h, { minText: 40 });

  // 8. Admin
  const ad = await ctx('admin');
  rec('admin', 'Login do admin', (await ad.call('POST', '/auth/login', ADMIN)).status === 200);
  for (const h of ['/admin', '/admin/inscricoes', '/admin/uso', '/admin/ia', '/admin/eventos', '/admin/status', '/admin/logs', '/radar/admin', '/comunidade/moderacao']) await visit(ad, 'admin', h, { minText: 60 });
  const lista = await ad.call('GET', '/admin/users');
  const alvo = (lista.body.users || []).find((u) => u.email === email);
  rec('admin', 'Aluna aparece na lista do admin', Boolean(alvo));
  if (alvo) await visit(ad, 'admin', `/admin/aluno/${alvo.id}`, { minText: 60 });

  // 9. Excluir a conta
  const del = await st.call('DELETE', '/me', { senha: 'Segura12345' });
  rec('conta', 'Excluir minha conta', del.status < 300, `→ ${del.status} ${del.body.error || ''}`);

  const falhas = results.filter((r) => !r.ok);
  console.log(`\n${results.length - falhas.length}/${results.length} verificações OK. Capturas em ${OUT}`);
  if (falhas.length) console.log(`Falhas:\n${falhas.map((f) => `- ${f.area} | ${f.flow}: ${f.detail}`).join('\n')}`);
  exitCode = falhas.length ? 1 : 0;
} catch (e) {
  console.error(e);
  console.error(srvLog.slice(-2000));
} finally {
  await browser?.close().catch(() => {});
  stopServer();
  fs.writeFileSync(path.join(OUT, 'resultado.json'), JSON.stringify(results, null, 2));
  process.exit(exitCode);
}
