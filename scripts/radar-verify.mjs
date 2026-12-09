// Confere o catálogo de mestrados de um ambiente depois da importação do DUA (npm run radar:import).
//
// Entra com uma conta de teste (estudante comum, não precisa ser admin), lê /api/radar/programs (a mesma
// lista da tela Mestrados) e conta os mestrados por universidade. Falha (código 1) se alguma das 10
// universidades estiver sem mestrados, se o catálogo do DUA nunca foi importado ou se a importação tem
// mais de 24 h. Só leitura: não grava nada no ambiente.
//
// Uso:
//   ESTUVIA_URL=https://<ambiente> ESTUVIA_EMAIL=<conta de teste> ESTUVIA_PASSWORD=<senha> npm run radar:verify
//
// Referência: contagem do catálogo do DUA importado em 30/11/2026 (923 no DUA; a UGR tem 18 a mais pelo
// catálogo próprio dela, total 941). Números diferentes não são erro (a oferta muda): o script mostra a diferença.

export const REFERENCIA = { ual: 73, uca: 81, uco: 121, ugr: 138, uhu: 56, ujaen: 87, uma: 102, upo: 53, us: 166, unia: 46 };

/** Avalia a resposta de /api/radar/programs. Exportado para os testes. */
export function avaliar(cat) {
  const linhas = cat.universidades.map((u) => ({ id: u.id, sigla: u.sigla, total: u.total, referencia: REFERENCIA[u.id] ?? null }));
  const problemas = [];
  const vazias = linhas.filter((l) => !l.total);
  if (vazias.length) problemas.push(`Universidades sem mestrados: ${vazias.map((l) => l.sigla).join(', ')}.`);
  const cob = cat.cobertura || {};
  if (!cob.catalogoDuaVerificadoEm) problemas.push('O catálogo do DUA nunca foi importado neste ambiente.');
  else if (!cob.importacaoRecente) problemas.push(`Última importação do catálogo do DUA há ${cob.horasDesdeCatalogoDua} h (mais de 24 h).`);
  return { ok: !problemas.length, total: cat.total, linhas, problemas };
}

async function main() {
  const base = (process.env.ESTUVIA_URL || '').trim().replace(/\/$/, '');
  const email = (process.env.ESTUVIA_EMAIL || '').trim();
  const senha = (process.env.ESTUVIA_PASSWORD || '').trim();
  if (!base || !email || !senha) throw new Error('Defina ESTUVIA_URL, ESTUVIA_EMAIL e ESTUVIA_PASSWORD (conta de teste).');
  let cookie = '';
  const call = async (method, url, body) => {
    const res = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia', Origin: base, ...(cookie ? { Cookie: cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  const login = await call('POST', '/auth/login', { email, senha });
  if (login.status !== 200) throw new Error(`Login recusado (${login.status}): ${login.data.error || ''}`);
  const r = await call('GET', '/radar/programs');
  if (r.status !== 200) throw new Error(`/api/radar/programs respondeu ${r.status}.`);
  const res = avaliar(r.data);
  console.log(`Catálogo de ${base} · ciclo ${r.data.anoAcademico || '?'}`);
  for (const l of res.linhas) {
    const dif = l.referencia === null ? '' : l.total === l.referencia ? '' : ` (referência ${l.referencia})`;
    console.log(`  ${l.total ? 'ok ' : 'FALTA'} ${l.sigla.padEnd(5)} ${String(l.total).padStart(4)}${dif}`);
  }
  console.log(`  Total: ${res.total} (referência: 923 no DUA, 941 com os 18 da UGR)`);
  console.log(`  Catálogo do DUA importado em: ${r.data.cobertura?.catalogoDuaVerificadoEm || 'nunca'}`);
  if (!res.ok) { for (const p of res.problemas) console.error(`PROBLEMA: ${p}`); process.exit(1); }
  console.log('OK: as 10 universidades têm mestrados e a importação tem menos de 24 h.');
}

// Só roda ao ser chamado como script (os testes importam avaliar sem disparar o login).
if (process.argv[1]?.endsWith('radar-verify.mjs')) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
