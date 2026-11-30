#!/usr/bin/env node
// Liga, desliga e mostra a infraestrutura local da Estuvia AI (Ollama), independente do servidor da Estuvia.
//
//   npm run ai:start            sobe o Ollama em 127.0.0.1 (se não estiver no ar) e carrega o modelo do Mentor
//   npm run ai:start -- --no-warm   sobe sem carregar o modelo
//   npm run ai:stop             descarrega os modelos (libera a GPU) e encerra o Ollama
//   npm run ai:stop -- --keep-server  só descarrega os modelos
//   npm run ai:status           versão, modelos instalados/carregados, divisão GPU × RAM, uso da GPU
//   npm run ai:setup            cria os modelos estuvia-qwen3:* (template corrigido) a partir de scripts/ai/modelfiles
//
// Configuração: .env.ai.local (MENTOR_MODEL, AI_EMBED_MODEL, OLLAMA_BASE_URL, OLLAMA_KEEP_ALIVE, AI_MAX_CONTEXT_TOKENS).
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aiConfig, isLoopbackUrl } from '../../server/ai/config.js';
import { ollamaStatus, unloadModel } from '../../server/ai/ollama-status.js';
import { sttConfig } from '../../server/ai/transcribe.js';

// ---------- Transcrição de voz (whisper.cpp) ----------
// Roda na CPU de propósito: a GPU de 8 GB já está ocupada pelo Mentor (8B + embeddings = 7,6 GB).
const WHISPER_DIR = process.env.WHISPER_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'Programs', 'whisper.cpp');
const whisperExe = () => [path.join(WHISPER_DIR, 'Release', 'whisper-server.exe'), path.join(WHISPER_DIR, 'whisper-server.exe'), path.join(WHISPER_DIR, 'whisper-server')].find((f) => fs.existsSync(f));
const sttModel = () => path.join(WHISPER_DIR, 'models', process.env.AI_STT_MODEL || 'ggml-small-q5_1.bin');
async function sttUp() {
  try { const r = await fetch(`${sttConfig().url}/`, { signal: AbortSignal.timeout(1500) }); return r.status < 500; } catch { return false; }
}
async function startStt() {
  const cfg = sttConfig();
  if (!cfg.enabled) return;
  if (await sttUp()) { console.log(`Transcrição de voz já estava no ar em ${cfg.url}.`); return; }
  const exe = whisperExe();
  if (!exe || !fs.existsSync(sttModel())) { console.log(`Transcrição de voz: whisper-server ou modelo não encontrado em ${WHISPER_DIR} (ver docs/34, "Voz").`); return; }
  const u = new URL(cfg.url);
  if (!isLoopbackUrl(cfg.url)) { console.log(`AI_STT_URL aponta para servidor remoto (${u.host}): nada a iniciar aqui.`); return; }
  const threads = String(Math.max(4, Math.min(12, os.cpus().length - 4)));
  const logFile = path.join(os.tmpdir(), 'estuvia-whisper.log');
  const out = fs.openSync(logFile, 'a');
  const child = spawn(exe, ['-m', sttModel(), '--host', u.hostname, '--port', u.port || '8178', '-t', threads], { detached: true, stdio: ['ignore', out, out], windowsHide: true });
  child.unref();
  process.stdout.write(`Iniciando a transcrição de voz (${path.basename(sttModel())}, ${threads} threads, log: ${logFile})`);
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { await sleep(500); process.stdout.write('.'); up = await sttUp(); }
  console.log(up ? ' ok' : ' não subiu em 30 s (veja o log)');
}


const cmd = process.argv[2] || 'status';
const flags = new Set(process.argv.slice(3));
const cfg = aiConfig();
const model = process.env.MENTOR_MODEL || 'qwen3:4b';
const isWin = process.platform === 'win32';

function ollamaExe() {
  if (process.env.OLLAMA_EXE) return process.env.OLLAMA_EXE;
  const win = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe');
  if (isWin && fs.existsSync(win)) return win;
  return 'ollama';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtMb = (mb) => (mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb} MB`);

async function printStatus() {
  const st = await ollamaStatus({ fresh: true });
  if (!st.noAr) { console.log(`Ollama: FORA DO AR em ${st.baseUrl} (${st.erro})`); return st; }
  console.log(`Ollama ${st.versao} no ar em ${st.baseUrl} (${st.latenciaMs} ms)${st.local ? '' : ' [REMOTO]'}`);
  console.log(`Modelo do Mentor: ${model} · embeddings: ${cfg.embedModel} · contexto: ${cfg.maxContextTokens} tokens · keep_alive: ${cfg.keepAlive}`);
  console.log('Instalados:');
  for (const m of st.instalados) console.log(`  - ${m.nome.padEnd(44)} ${fmtMb(m.tamanhoMb).padStart(9)}  ${m.parametros || ''} ${m.quantizacao || ''}`);
  console.log(st.carregados.length ? 'Carregados agora:' : 'Nenhum modelo carregado (a GPU está livre).');
  for (const m of st.carregados) console.log(`  - ${m.nome.padEnd(44)} total ${fmtMb(m.totalMb)} · VRAM ${fmtMb(m.vramMb)} · RAM ${fmtMb(m.ramMb)} · ${m.naGpuPct}% na GPU · contexto ${m.contexto}`);
  if (st.gpu) console.log(`GPU: ${st.gpu.nome} · VRAM ${st.gpu.vramUsadaMb}/${st.gpu.vramTotalMb} MB · uso ${st.gpu.utilizacaoPct}% · ${st.gpu.temperaturaC} °C`);
  if (sttConfig().enabled) console.log(`Transcrição de voz: ${(await sttUp()) ? `no ar em ${sttConfig().url}` : 'fora do ar'} (${path.basename(sttModel())}, CPU)`);
  return st;
}

async function start() {
  if (!isLoopbackUrl(cfg.ollamaBaseUrl)) {
    console.log(`OLLAMA_BASE_URL aponta para um servidor remoto (${cfg.ollamaBaseUrl}): nada a iniciar aqui.`);
    return printStatus();
  }
  let st = await ollamaStatus({ fresh: true });
  if (!st.noAr) {
    const host = new URL(cfg.ollamaBaseUrl).host;
    // Variáveis do servidor: só escuta no loopback; atenção rápida e cache KV em 8 bits (metade da VRAM do
    // contexto); um pedido por vez (8 GB de VRAM); até 2 modelos (conversa + embeddings) carregados.
    const env = {
      ...process.env,
      OLLAMA_HOST: host,
      OLLAMA_FLASH_ATTENTION: process.env.OLLAMA_FLASH_ATTENTION || '1',
      OLLAMA_KV_CACHE_TYPE: process.env.OLLAMA_KV_CACHE_TYPE || 'q8_0',
      OLLAMA_NUM_PARALLEL: process.env.OLLAMA_NUM_PARALLEL || '1',
      OLLAMA_MAX_LOADED_MODELS: process.env.OLLAMA_MAX_LOADED_MODELS || '2',
      OLLAMA_KEEP_ALIVE: cfg.keepAlive,
    };
    const logFile = path.join(os.tmpdir(), 'estuvia-ollama.log');
    const out = fs.openSync(logFile, 'a');
    const child = spawn(ollamaExe(), ['serve'], { env, detached: true, stdio: ['ignore', out, out], windowsHide: true });
    child.unref();
    process.stdout.write(`Iniciando o Ollama em ${host} (log: ${logFile})`);
    for (let i = 0; i < 40 && !st.noAr; i++) { await sleep(500); process.stdout.write('.'); st = await ollamaStatus({ fresh: true }); }
    console.log('');
    if (!st.noAr) { console.error('O Ollama não subiu em 20 s. Veja o log acima.'); process.exit(1); }
  } else console.log('O Ollama já estava no ar.');

  if (!flags.has('--no-warm')) {
    process.stdout.write(`Carregando ${model} na GPU... `);
    const t0 = Date.now();
    const res = await fetch(`${cfg.ollamaBaseUrl}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: '', keep_alive: cfg.keepAlive, options: { num_ctx: cfg.maxContextTokens, use_mmap: cfg.useMmap } }),
    });
    console.log(res.ok ? `ok (${((Date.now() - t0) / 1000).toFixed(1)} s)` : `falhou (${res.status}: ${(await res.text()).slice(0, 120)})`);
    if (cfg.enableRag) {
      // Mesmas opções de carga do servidor (use_mmap): opções diferentes fazem o Ollama recarregar o modelo.
      process.stdout.write(`Carregando ${cfg.embedModel} (embeddings)... `);
      const t1 = Date.now();
      const e = await fetch(`${cfg.ollamaBaseUrl}/api/embed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: cfg.embedModel, input: ['aquecimento'], keep_alive: cfg.keepAlive, options: { use_mmap: cfg.useMmap } }) });
      console.log(e.ok ? `ok (${((Date.now() - t1) / 1000).toFixed(1)} s)` : `falhou (${e.status})`);
    }
  }
  return printStatus();
}

async function stop() {
  // Transcrição de voz: encerra o whisper-server local.
  if (sttConfig().enabled && isLoopbackUrl(sttConfig().url)) {
    try {
      if (isWin) execFileSync('taskkill', ['/IM', 'whisper-server.exe', '/F'], { stdio: 'ignore' });
      else execFileSync('pkill', ['-f', 'whisper-server'], { stdio: 'ignore' });
      console.log('Transcrição de voz encerrada.');
    } catch { /* não estava rodando */ }
  }
  const st = await ollamaStatus({ fresh: true });
  if (st.noAr) {
    for (const m of st.carregados) { await unloadModel(m.nome).catch(() => {}); console.log(`Descarregado: ${m.nome}`); }
    if (!st.carregados.length) console.log('Nenhum modelo carregado.');
  } else console.log('O Ollama já estava fora do ar.');
  if (flags.has('--keep-server') || !isLoopbackUrl(cfg.ollamaBaseUrl)) return;
  // Encerra o servidor local (e o ícone da bandeja no Windows, que o reiniciaria sozinho).
  try {
    if (isWin) {
      for (const im of ['ollama app.exe', 'ollama.exe']) { try { execFileSync('taskkill', ['/IM', im, '/F'], { stdio: 'ignore' }); } catch { /* não estava rodando */ } }
    } else execFileSync('pkill', ['-f', 'ollama serve'], { stdio: 'ignore' });
  } catch { /* nada a encerrar */ }
  await sleep(800);
  const after = await ollamaStatus({ fresh: true });
  console.log(after.noAr ? 'Atenção: o Ollama continua no ar (outro processo o mantém).' : 'Ollama encerrado. A GPU está livre.');
}

// Modelos derivados com o template corrigido (ver scripts/ai/modelfiles/*.Modelfile).
async function setup() {
  const st = await ollamaStatus({ fresh: true });
  if (!st.noAr) { console.error('Ollama fora do ar: rode npm run ai:start -- --no-warm'); process.exit(1); }
  const dir = path.join(process.cwd(), 'scripts', 'ai', 'modelfiles');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.Modelfile'))) {
    const name = f.replace('.Modelfile', '').replace(/-(\d+b)$/, ':$1');
    const from = /^FROM\s+(\S+)/m.exec(fs.readFileSync(path.join(dir, f), 'utf8'))?.[1];
    if (st.instalados.some((m) => m.nome === name)) { console.log(`${name}: já existe.`); continue; }
    if (!st.instalados.some((m) => m.nome === from)) { console.log(`${name}: falta o modelo base ${from} (veja docs/34-estuvia-ai-guia-local.md, passo 2).`); continue; }
    execFileSync(ollamaExe(), ['create', name, '-f', path.join(dir, f)], { stdio: 'inherit' });
    console.log(`${name}: criado.`);
  }
}

if (cmd === 'start') { await startStt(); await start(); }
else if (cmd === 'setup') await setup();
else if (cmd === 'stop') await stop();
else await printStatus();
