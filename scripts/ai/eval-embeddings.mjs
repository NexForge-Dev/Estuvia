#!/usr/bin/env node
// Avalia a recuperação da base: BM25 (lexical) × embeddings (Qwen3-Embedding, BGE-M3) × híbrida.
//   npm run ai:eval-embeddings
// Cada pergunta tem um critério verificável: algum dos 3 primeiros trechos precisa conter TODOS os termos
// esperados (texto normalizado). Perguntas fora do escopo medem o limiar de "não sei" (maior similaridade).
// Inclui paráfrases sem palavra em comum com a base (onde a busca lexical falha) e perguntas em es/en.
import fs from 'node:fs';
import path from 'node:path';

process.env.DATA_FILE ||= path.join(process.cwd(), 'data', 'ai', 'index-db.json');
const MODELS = process.argv.slice(2).length ? process.argv.slice(2) : ['qwen3-embedding:0.6b', 'bge-m3'];

const Q = [
  // [pergunta, termos que o trecho certo contém]
  ['Preciso homologar meu diploma brasileiro para me candidatar?', ['homolog']],
  ['Meu canudo da faculdade precisa ser reconhecido na Espanha antes de eu me inscrever?', ['homolog']],
  ['¿Tengo que homologar mi título para pedir plaza en un máster?', ['homolog']],
  ['Do I need to get my degree recognised before applying?', ['homolog']],
  ['Quantos mestrados posso escolher na inscrição do DUA?', ['seis']],
  ['Can I apply to more than one master at the same time?', ['6']],
  ['Quanto dinheiro preciso mostrar para o consulado?', ['iprem']],
  ['Cuánto dinero tengo que demostrar para el visado de estudios?', ['iprem']],
  ['Como provo que tenho como me sustentar na Espanha?', ['iprem']],
  ['O que é a TIE e quando eu tiro?', ['tie', 'mes']],
  ['Cheguei em Granada, qual o prazo para pedir o cartão de estrangeiro?', ['tie']],
  ['How long do I have to get my foreigner ID card after arriving?', ['tie']],
  ['O que é empadronamiento?', ['empadron']],
  ['Preciso me registrar na prefeitura da cidade onde vou morar?', ['empadron']],
  ['Quais documentos o visto de estudante pede?', ['antecedentes']],
  ['Preciso de atestado de antecedentes criminais?', ['antecedentes']],
  ['O que é a apostila de Haia?', ['apostil']],
  ['Meu histórico precisa de tradução juramentada?', ['tradu']],
  ['O que acontece se eu não tiver a escala de notas da minha universidade?', ['minima']],
  ['Como é calculada a minha nota média no DUA?', ['nota']],
  ['Quanto pago para reservar a vaga na fase 1?', ['400']],
  ['Se eu ficar em lista de espera, o que preciso fazer?', ['lista de espera']],
  ['Como evitar golpe ao alugar um quarto?', ['golpe']],
  ['Posso comprar a passagem antes do visto sair?', ['passagem']],
  ['A Estuvia envia minha candidatura por mim?', ['nao']],
  ['Existe bolsa da Fundação Carolina para mestrado?', ['carolina']],
  ['Preciso de seguro saúde para o visto?', ['seguro']],
  ['Quando devo entregar os documentos originais na universidade?', ['originais']],
];
const OUT = [
  'Qual é o melhor time de futebol da Espanha?',
  'Como faço um bolo de cenoura?',
  'Quais são as regras do visto de trabalho no Japão?',
  'Quanto custa a mensalidade de Harvard?',
  'Me recomende uma série para assistir.',
];

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const hit = (trechos, terms) => trechos.slice(0, 3).some((t) => terms.every((w) => norm(`${t.titulo} ${t.texto}`).includes(norm(w))));
const rank = (trechos, terms) => { const i = trechos.findIndex((t) => terms.every((w) => norm(`${t.titulo} ${t.texto}`).includes(norm(w)))); return i < 0 ? null : i + 1; };

const report = { em: new Date().toISOString(), perguntas: Q.length, foraDoEscopo: OUT.length, resultados: {} };
async function run(label, env) {
  Object.assign(process.env, env);
  const { searchKnowledge } = await import('../../server/ai/rag/search.js');
  let h3 = 0; let mrr = 0; let ms = 0;
  const falhas = [];
  for (const [q, terms] of Q) {
    const r = await searchKnowledge(q, { k: 6 });
    ms += r.buscaMs;
    if (hit(r.trechos, terms)) h3 += 1; else falhas.push(q);
    const rk = rank(r.trechos, terms);
    mrr += rk ? 1 / rk : 0;
  }
  const fora = [];
  for (const q of OUT) { const r = await searchKnowledge(q, { k: 3 }); fora.push({ q, encontrou: r.encontrou, maxSim: r.trechos[0]?.similaridade ?? null }); }
  const res = { acertoTop3: `${h3}/${Q.length}`, pctTop3: Math.round((h3 / Q.length) * 100), mrr: Number((mrr / Q.length).toFixed(3)), msMedio: Math.round(ms / Q.length), falsosPositivosForaDoEscopo: fora.filter((f) => f.encontrou).length, fora, falhas };
  report.resultados[label] = res;
  console.log(`${label.padEnd(34)} top3 ${res.acertoTop3} (${res.pctTop3}%) · MRR ${res.mrr} · ${res.msMedio} ms/busca · fora do escopo marcado como "encontrou": ${res.falsosPositivosForaDoEscopo}/${OUT.length}`);
  if (falhas.length) console.log(`   falhou: ${falhas.map((f) => `"${f.slice(0, 50)}"`).join('; ')}`);
}

const { buildIndex } = await import('../../server/ai/rag/vectors.js');
await run('lexical (BM25, atual)', { AI_ENABLE_RAG: 'false' });
for (const m of MODELS) {
  const file = path.join(process.cwd(), 'data', 'ai', `eval-index-${m.replace(/[^\w.-]/g, '_')}.json`);
  process.env.AI_INDEX_FILE = file;
  process.env.AI_EMBED_MODEL = m;
  const t0 = Date.now();
  await buildIndex({ model: m });
  console.log(`(índice ${m}: ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  await run(`híbrida (BM25 + ${m})`, { AI_ENABLE_RAG: 'true' });
  // Similaridade das perguntas fora do escopo × das certas: base para o limiar de "não sei".
  const { embed, loadIndex, nearest } = await import('../../server/ai/rag/vectors.js');
  const idx = loadIndex({ fresh: true });
  const top = async (q) => nearest(idx, (await embed([q], { model: m, query: true }))[0], { k: 1 })[0].sim;
  const dentro = []; for (const [q] of Q) dentro.push(await top(q));
  const foraS = []; for (const q of OUT) foraS.push(await top(q));
  const stats = { minDentro: Math.min(...dentro).toFixed(3), mediaDentro: (dentro.reduce((a, b) => a + b, 0) / dentro.length).toFixed(3), maxFora: Math.max(...foraS).toFixed(3), mediaFora: (foraS.reduce((a, b) => a + b, 0) / foraS.length).toFixed(3) };
  report.resultados[`híbrida (BM25 + ${m})`].similaridade = stats;
  console.log(`   similaridade top-1: dentro do escopo mín ${stats.minDentro} / média ${stats.mediaDentro} · fora do escopo máx ${stats.maxFora} / média ${stats.mediaFora}`);
}
const out = path.join(process.cwd(), 'data', 'ai', `eval-embeddings-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(`Resultado: ${out}`);
