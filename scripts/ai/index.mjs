#!/usr/bin/env node
// Indexa a base da Estuvia AI (embeddings) no arquivo AI_INDEX_FILE. Incremental: só trechos novos/alterados.
//   npm run ai:index            usa AI_EMBED_MODEL
//   npm run ai:index -- bge-m3  outro modelo (refaz o índice inteiro: vetores de modelos diferentes não se misturam)
import path from 'node:path';

process.env.DATA_FILE ||= path.join(process.cwd(), 'data', 'ai', 'index-db.json'); // não abre o banco real
const { buildIndex, indexInfo } = await import('../../server/ai/rag/vectors.js');
const { corpus, CATEGORIES } = await import('../../server/ai/rag/corpus.js');

const model = process.argv[2];
const all = corpus();
const by = {};
for (const c of all) by[c.categoria] = (by[c.categoria] || 0) + 1;
console.log(`Corpus: ${all.length} trechos (${all.filter((c) => c.oficial).length} de fonte oficial).`);
for (const [k, label] of Object.entries(CATEGORIES)) console.log(`  ${label.padEnd(40)} ${by[k] || 0}`);
let last = 0;
const stats = await buildIndex({ model, onProgress: (feitos, total) => { if (feitos - last >= 64 || feitos === total) { last = feitos; console.log(`  embeddings: ${feitos}/${total}`); } } });
console.log(`Índice: ${stats.novos} novos, ${stats.reaproveitados} reaproveitados, ${stats.removidos} removidos em ${(stats.ms / 1000).toFixed(1)} s.`);
console.log(indexInfo());
