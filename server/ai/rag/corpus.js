// Corpus da Estuvia AI: TODA a base que o Mentor pode citar, em trechos com procedência.
//
// Fontes (só conteúdo já existente e revisado na Estuvia, nada gerado):
//   1. Base estruturada do Mentor (server/mentor/knowledge.js): FAQ verificada, missões, documentos,
//      glossário, bolsas, guias de cidade, consulados e fontes oficiais.
//   2. Regras oficiais do DUA por artigo (server/content/application-procedures.js), cada uma com fonte e data.
//   3. Documentos longos para o estudante (docs/): manual do estudante e o processo real conferido nas fontes.
//
// Cada trecho recebe: categoria (as 15 áreas da Estuvia AI + "plataforma"), versao (hash do conteúdo:
// muda quando o texto muda, e o índice vetorial reprocessa só ele), atualizadoEm e oficial (true/false).
// Os trechos novos (2 e 3) também entram na busca lexical do Modo Guiado via registerKnowledge().
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allChunks, registerKnowledge, normalize } from '../../mentor/knowledge.js';
import { DUA_MASTERES, PROGRAM_SPECIFIC } from '../../content/application-procedures.js';
import { sourceById } from '../../content/sources.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const CATEGORIES = {
  admissao: 'Admissão em mestrados oficiais',
  dua: 'Distrito Único Andaluz (DUA)',
  universidades: 'Universidades públicas da Andaluzia',
  'requisitos-academicos': 'Requisitos acadêmicos',
  documentacao: 'Documentação brasileira e estrangeira',
  vistos: 'Vistos de estudos',
  tie: 'TIE',
  'seguro-saude': 'Seguro saúde',
  'comprovacao-financeira': 'Comprovação financeira',
  bolsas: 'Bolsas e financiamento',
  moradia: 'Moradia',
  'viagem-chegada': 'Viagem e chegada à Espanha',
  empadronamiento: 'Empadronamiento',
  'vida-academica': 'Vida acadêmica',
  'procedimentos-universitarios': 'Procedimentos universitários',
  plataforma: 'Como usar a Estuvia',
};

// Classificação por palavras (primeira regra que casa). Ordem: do mais específico ao mais geral.
const RULES = [
  ['empadronamiento', /empadron|padron municipal|ayuntamiento/],
  ['tie', /\btie\b|\bnie\b|huella|tarjeta de identidad de extranjero|cartao de estrangeiro|extranjeria/],
  ['seguro-saude', /seguro (saude|medico|de saude)|seguro sin carencia|cobertura medica|seguro/],
  ['comprovacao-financeira', /iprem|meios economicos|medios economicos|comprovar|comprovacao financeira|extrato|sufficient/],
  ['bolsas', /bolsa|beca|financiamento|fundacao carolina|auip|erasmus mundus/],
  ['moradia', /moradia|aluguel|alquiler|piso|quarto|caucao|fianza|golpe|residencia universitaria|colegio mayor/],
  ['vistos', /visto|visado|consulado|antecedentes|atestado medico|autorizacao de estancia|autorizacion de estancia/],
  ['viagem-chegada', /passagem|voo|aeroporto|viagem|chegada|chegar|mudanca|bagagem|guia da cidade/],
  ['procedimentos-universitarios', /matricula|automatricula|secretaria|originais|cotejo|pagamento a cuenta|precos publicos|direitos de expedicao/],
  ['vida-academica', /aula|campus|tfm|creditos ects|calendario academico|professor|orientador/],
  ['documentacao', /apostil|traducao|traducion|diploma|historico|escala de notas|documento|passaporte|certidao/],
  ['requisitos-academicos', /requisito|nota media|idioma|dele|siele|nivel b|perfil de ingreso|graduacao aceita|titulo/],
  ['dua', /\bdua\b|distrito unico|adjudica|preinscri|fase 1|fase 2|fase 3|lista de espera|reserva de vaga/],
  ['universidades', /universidad|\bugr\b|\buma\b|\bus\b|\buca\b|\buja\b|\buco\b|\bual\b|\buhu\b|\bupo\b|unia/],
  ['admissao', /mestrado|master|admissao|candidatura/],
];
const THEME_DEFAULT = { faq: 'admissao', jornada: 'admissao', documentos: 'documentacao', glossario: 'admissao', bolsas: 'bolsas', chegada: 'viagem-chegada', visto: 'vistos', fontes: 'admissao', plataforma: 'plataforma' };

export function categorize(c) {
  if (c.categoria && CATEGORIES[c.categoria]) return c.categoria;
  // Pontuação: cada ocorrência no título vale 3, no texto vale 1. Empate: a regra mais específica (antes na lista).
  const title = normalize(c.titulo);
  const body = normalize(c.texto);
  const count = (re, s) => (s.match(new RegExp(re.source, 'g')) || []).length;
  let best = null;
  let bestScore = 0;
  for (const [cat, re] of RULES) {
    const s = count(re, title) * 3 + count(re, body);
    if (s > bestScore) { best = cat; bestScore = s; }
  }
  return best || THEME_DEFAULT[c.tema] || 'admissao';
}

export const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);

// ---------- 2. Regras oficiais do DUA (um trecho por regra, com artigo e fonte) ----------
function duaRuleChunks() {
  const out = [];
  const walk = (node, trail) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach((n, i) => walk(n, [...trail, n?.fase ? `Fase ${n.fase}` : n?.docId || n?.id || String(i + 1)])); return; }
    if (typeof node.texto === 'string' && node.fonte && node.revisadoEm) {
      const src = sourceById(node.fonte);
      const label = trail.filter((x) => !/^\d+$/.test(x)).join(' · ');
      out.push({
        id: `dua:${normalize(trail.join('-')).replace(/[^a-z0-9]+/g, '-')}`,
        tema: 'faq', titulo: `DUA ${DUA_MASTERES.ciclo} · ${label || 'regra'}`,
        texto: `${node.texto}${node.consequencia ? ` ${node.consequencia}` : ''} (${src?.orgao || 'fonte oficial'}, ${node.artigo}.)`,
        natureza: 'oficial', fonte: src ? { id: src.id, titulo: src.titulo, orgao: src.orgao, url: src.url || null, revisadoEm: src.revisadoEm } : null,
        fontes: [node.fonte], orgao: src?.orgao || null, ano: DUA_MASTERES.ciclo, verificadoEm: node.revisadoEm, validade: `ciclo ${DUA_MASTERES.ciclo}`,
        confirmacao: 'confirmado', palavras: ['dua', 'distrito unico'],
      });
    }
    for (const [k, v] of Object.entries(node)) if (v && typeof v === 'object' && k !== 'canal') walk(v, [...trail, LABEL[k] || k]);
  };
  const LABEL = { maxPedidos: 'quantos mestrados', taxaSolicitacao: 'taxa', fases: 'fases', quem: 'quem pode', titulo: 'título concluído', pagamento: 'pagamento', listaEsperaSeguinte: 'lista de espera', documentos: 'documentos' };
  walk(DUA_MASTERES, []);
  for (const p of PROGRAM_SPECIFIC) walk({ regra: { ...p } }, [`regra específica: ${p.id}`]);
  return out;
}

// ---------- 3. Documentos longos (Markdown / texto), divididos por seção ----------
export const DOC_FILES = [
  { file: 'docs/processo-dos-mestrados.txt', titulo: 'Processo real do mestrado oficial na Andaluzia', natureza: 'oficial', fontes: ['O1', 'O2', 'O3', 'O6'], revisado: /Conferido em (\d{2})\/(\d{2})\/(\d{4})/ },
  { file: 'docs/08-manual-do-estudante.md', titulo: 'Manual do estudante', natureza: 'pratica', fontes: ['M'] },
  { file: 'docs/23-guia-de-uso.md', titulo: 'Guia de uso da Estuvia', natureza: 'pratica', fontes: [], categoria: 'plataforma' },
];
const MAX_CHARS = 1100;

/** Divide um texto em seções (títulos Markdown ou LINHAS EM MAIÚSCULAS sublinhadas) e janelas de ~1100 caracteres. */
export function splitDocument(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const sections = [];
  let cur = { titulo: '', linhas: [] };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const md = /^(#{1,4})\s+(.+)/.exec(l);
    const caps = /^[A-ZÀ-Ú0-9][A-ZÀ-Ú0-9 .,()/:-]{8,}$/.test(l.trim()) && /^[-=]{5,}$/.test((lines[i + 1] || '').trim());
    if (md || caps) {
      if (cur.linhas.join('').trim()) sections.push(cur);
      cur = { titulo: (md ? md[2] : l).trim().replace(/[🧭📝🎯🛂🧳🏁]/gu, '').trim(), linhas: [] };
      if (caps) i += 1;
      continue;
    }
    if (/^[-=]{5,}$/.test(l.trim())) continue;
    cur.linhas.push(l);
  }
  if (cur.linhas.join('').trim()) sections.push(cur);

  const out = [];
  for (const s of sections) {
    // Parágrafos: blocos separados por linha em branco; itens de lista ficam juntos até a janela encher.
    const paras = s.linhas.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    let buf = [];
    let size = 0;
    const flush = () => { if (buf.length) out.push({ secao: s.titulo, texto: buf.join('\n\n') }); };
    for (const p of paras) {
      if (size + p.length > MAX_CHARS && buf.length) {
        flush();
        // Sobreposição de um parágrafo curto: a frase de contexto não se perde no corte.
        const last = buf[buf.length - 1];
        buf = last.length < 300 ? [last] : [];
        size = buf.reduce((n, x) => n + x.length, 0);
      }
      if (p.length > MAX_CHARS * 1.6) {
        // Parágrafo enorme (lista longa): corta por linha.
        for (const piece of p.split('\n').reduce((acc, line) => { const t = acc[acc.length - 1]; if (t && t.length + line.length < MAX_CHARS) acc[acc.length - 1] = `${t}\n${line}`; else acc.push(line); return acc; }, [])) { buf.push(piece); flush(); buf = []; }
        size = 0;
        continue;
      }
      buf.push(p);
      size += p.length;
    }
    flush();
  }
  return out;
}

function docChunks() {
  const out = [];
  for (const d of DOC_FILES) {
    const full = path.join(root, d.file);
    let text;
    try { text = fs.readFileSync(full, 'utf8'); } catch { continue; } // arquivo ausente (ex.: deploy sem docs/)
    const m = d.revisado ? d.revisado.exec(text) : null;
    const revisado = m ? `${m[3]}-${m[2]}-${m[1]}` : fs.statSync(full).mtime.toISOString().slice(0, 10);
    const src = d.fontes[0] ? sourceById(d.fontes[0]) : null;
    splitDocument(text).forEach((p, i) => {
      out.push({
        id: `doc:${path.basename(d.file).replace(/\.\w+$/, '')}:${i}`,
        tema: d.categoria === 'plataforma' ? 'plataforma' : 'faq',
        categoria: d.categoria,
        titulo: `${d.titulo} · ${p.secao || 'introdução'}`,
        texto: p.texto,
        natureza: d.natureza,
        fonte: { id: src?.id || null, titulo: d.titulo, orgao: d.natureza === 'oficial' ? 'Estuvia, conferido nas fontes oficiais' : 'Estuvia', url: null, revisadoEm: revisado, arquivo: d.file },
        fontes: d.fontes, orgao: null, ano: null, verificadoEm: revisado, validade: null,
        confirmacao: d.natureza === 'oficial' ? 'confirmado' : 'orientacao', palavras: [],
      });
    });
  }
  return out;
}

let registered = false;
/** Registra os trechos novos na base do Mentor (uma vez por processo). */
export function ensureCorpusRegistered() {
  if (registered) return;
  registered = true;
  const have = new Set(allChunks().map((c) => c.id));
  registerKnowledge([...duaRuleChunks(), ...docChunks()].filter((c) => !have.has(c.id)));
}

/** Corpus completo com metadados da Estuvia AI. */
export function corpus() {
  ensureCorpusRegistered();
  return allChunks().map((c) => ({
    ...c,
    categoria: categorize(c),
    oficial: c.natureza === 'oficial',
    atualizadoEm: c.verificadoEm || c.fonte?.revisadoEm || null,
    versao: hash(`${c.titulo}\n${c.texto}`),
  }));
}

/** Texto que vai para o modelo de embeddings (título dá o assunto; categoria ajuda na desambiguação). */
export const embedText = (c) => `${CATEGORIES[c.categoria] || ''}. ${c.titulo}\n${c.texto}`.slice(0, 2000);
