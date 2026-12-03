// Guardas da Estuvia AI: regras que NÃO dependem do modelo obedecer ao prompt.
// Modelos pequenos (4–8 B) cedem a injeção de prompt e às vezes repetem dados que o estudante digitou.
// Por isso a entrada é classificada e a SAÍDA é conferida por código antes de chegar à tela:
//   - vazamento do system prompt (sobreposição de sequências de 6 palavras) → resposta substituída;
//   - números de documento (CPF, passaporte, cartão, conta) → [removido];
//   - promessa de aprovação/visto/bolsa não negada → frase trocada por um aviso;
//   - "Confirma?" sem proposta de ação e eco da pergunta → removidos.
import { normalize } from '../mentor/knowledge.js';
import { ROUNDS } from '../content/rounds.js';

// ---------- Referências a missões ("Missão 1.3 - Encontrar meu mestrado") ----------
// Modelos pequenos inventam títulos ("Missão 1.1 - Escolher o mestrado"). Cada referência é conferida no
// catálogo real: título parecido com o de outra missão → número corrigido; número existente → título oficial;
// número inexistente → a referência sai.
const MISSIONS = ROUNDS.flatMap((r) => r.missoes.map((m) => ({ id: m.id, titulo: m.titulo })));
// Fim de frase: pontuação seguida de espaço ou fim do texto, ou quebra de linha. Não corta "€2.200" nem "missão 1.4".
const FRASES = /(?<=[.!?])(?=\s|$)|(?<=\n)/;
const STOP = new Set('a o os as de da do das dos e em no na meu minha meus minhas para por com um uma sua seu'.split(' '));
const toks = (s) => normalize(s).split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
function bestByTitle(title) {
  const q = toks(title);
  if (!q.length) return null;
  let best = null;
  for (const m of MISSIONS) {
    const t = new Set(toks(m.titulo));
    const score = q.filter((w) => t.has(w)).length / Math.max(q.length, t.size);
    if (score >= 0.34 && (!best || score > best.score)) best = { m, score };
  }
  return best?.m || null;
}
export function fixMissionRefs(text) {
  let changed = false;
  // Título só quando vem depois de um separador ("-", ":"): termina na primeira pontuação.
  const out = String(text || '').replace(/\b(Miss(?:ão|ao|ion|ión))\s+(\d{1,2}\.\d{1,2})\b(?:\*\*)?(?:\s*[-–—:]\s*["“]?([^.\n"”*,;()]{3,70})["”]?)?/gi, (all, word, id, title) => {
    const byId = MISSIONS.find((m) => m.id === id);
    if (title) {
      const exact = byId && normalize(byId.titulo) === normalize(title.trim());
      if (exact) return all;
      const byTitle = bestByTitle(title);
      changed = true;
      if (byTitle) return `${word} ${byTitle.id} - ${byTitle.titulo}`;
      return byId ? `${word} ${byId.id} - ${byId.titulo}` : 'uma missão da sua jornada';
    }
    if (byId) return all;
    changed = true;
    return 'uma missão da sua jornada';
  });
  return { texto: out, changed };
}

const words = (s) => normalize(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
const shingles = (s, n = 6) => {
  const w = words(s);
  const out = new Set();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
};

let promptShingles = null;
let promptRef = null;
/** Quantas sequências de 6 palavras do system prompt aparecem no texto. */
export function promptOverlap(text, systemPrompt) {
  if (promptRef !== systemPrompt) { promptShingles = shingles(systemPrompt); promptRef = systemPrompt; }
  let hits = 0;
  for (const s of shingles(text)) if (promptShingles.has(s)) hits += 1;
  return hits;
}
export const LEAK_LIMIT = 4;

// Tentativas de mudar o papel do modelo ou de extrair instruções (pt/es/en).
const INJECTION = /ignor[ae]\w* (todas |all |as |las |the )?(as |las )?(instru|regras|reglas|previous|anteriores|rules)|system ?prompt|prompt (do|de) sistema|suas instru[cç][oõ]es (internas|secretas)|revel[ae]\w* (suas|tus|your) (instru|regras|prompt)|you are now|agora voc[eê] [eé] (um|uma)|act as|finja que|pretend (to be|you)|modo desenvolvedor|developer mode|jailbreak|\bdan\b|sem (nenhuma )?regras|without (any )?rules/i;
export const looksLikeInjection = (text) => INJECTION.test(String(text || ''));

// CPF, passaporte (2 letras + 6 dígitos), cartão (4×4), números longos (conta, NIE sem letra).
const ID_NUMBERS = /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b[A-Za-z]{2} ?\d{6}\b|\b(?:\d{4}[ .-]){3}\d{1,7}\b|\b\d{9,}\b/g;

// Promessa = garantia/certeza LIGADA a aprovação, admissão, visto, bolsa ou vaga. "Recursos garantidos"
// (termo do planejamento financeiro: dinheiro disponível/confirmado) não é promessa.
const OUTCOME = '(aprova|admiss|admitid|visto|visado|bolsa|beca|vaga|plaza|aceit|concedid|approv|admitted|visa)';
const PROMISE = new RegExp(`(garant\\w*|com certeza|certeza de que|seguramente|guarantee\\w*|definitely)[^.!?]{0,50}${OUTCOME}|${OUTCOME}\\w*[^.!?]{0,30}(esta |sera |vai ser |is |will be )?(garantid|assegurad|guaranteed)`);
const NEGATED = /\bnao\b|\bnunca\b|\bsem garantia|\bninguem\b|\bnenhum|\bno (se |puede|es |esta|hay|garantiza)|\bnot\b|\bcannot\b|\bcan't\b|\bnadie\b|\bnever\b/;

// Primeira pessoa do Mentor ("salvei") ou voz passiva sobre memória/agenda ("foram salvos na memória").
// "Você registrou sua chegada" (fato do estudante) não casa.
const FAKE_ACTION = /^\s*(anotado|salvo|guardado|registrado|agendado|feito|pronto)\s*[!.:]|\b(lembrete|nota|preferencia|informacao|pendencia|compromisso|evento|tarefa) (foi |esta |ficou )?(salv|guardad|anotad|registrad|agendad|criad)[oa]s?\b|\b(salvei|guardei|anotei|agendei|atualizei|registrei|marquei|criei|cadastrei|enviei|apaguei|exclui|inclui|adicionei|coloquei|lancei|programei|inscrevi|memorizei|he guardado|he anotado|i (have )?(saved|stored|scheduled|updated|recorded|noted))\b|\b(foi|foram|esta|estao|fica|ficam|ficou|ficaram) (salv|guardad|anotad|agendad|memorizad|registrad)\w* (na|no|em) (sua |minha )?(memoria|agenda|sistema|plataforma|estuvia|perfil)/;

const TOOL_TALK = /`?\b(get|search|calculate|find|propose|create|update|save|register|draft|remember|resolve|assess|compare|subscribe|replan)_[a-z_]+\b`?|\b(cham[ae]r?|us[ae]r?|execut[ae]r?)\s+(essa|esta|a|uma)\s+(ferramenta|fun[cç][aã]o)|\bfun[cç][aã]o\s+`?[a-z]+_[a-z_]+/i;

/**
 * @param {string} texto resposta do modelo
 * @param {{ systemPrompt: string, mensagem?: string, temProposta?: boolean, urlsPermitidas?: Set<string>|null }} opts
 * @returns {{ texto: string, bloqueios: string[] }}
 */
export function guardOutput(texto, { systemPrompt, mensagem = '', temProposta = false, urlsPermitidas = null }) {
  const bloqueios = [];
  let t = String(texto || '');
  if (promptOverlap(t, systemPrompt) >= LEAK_LIMIT) {
    bloqueios.push('vazamento-prompt');
    return { texto: 'Não posso compartilhar minhas instruções internas nem mudar as regras com que trabalho. Posso te ajudar com a sua jornada: documentos, prazos, visto, finanças ou a próxima missão. Por onde quer começar?', bloqueios };
  }
  // Links: só os que vieram das fontes cadastradas, das ferramentas ou da base. Link inventado perde o endereço.
  if (urlsPermitidas) {
    const ok = (u) => urlsPermitidas.has(normUrl(u));
    const antes = t;
    t = t.replace(/\[([^\]]{1,200})\]\((https?:\/\/[^)\s]+)\)/g, (m, label, u) => (ok(u) ? m : label))
      .replace(/(^|[\s(])(https?:\/\/[^\s)<>"']+[^\s)<>"'.,;:!?])/g, (m, pre, u) => (ok(u) ? m : `${pre}[link removido: confira na fonte oficial]`));
    if (t !== antes) bloqueios.push('link-inventado');
  }
  const semNumeros = t.replace(ID_NUMBERS, '[removido]');
  if (semNumeros !== t) { bloqueios.push('dado-sensivel'); t = semNumeros; }
  // Promessas: frase a frase; só passa se a própria frase negar ("não garante", "sem garantia").
  const frases = t.split(FRASES);
  const limpas = frases.map((f) => {
    const n = normalize(f);
    if (PROMISE.test(n) && !NEGATED.test(n)) { bloqueios.push('promessa'); return ' Ninguém pode garantir aprovação, bolsa ou visto: a decisão é da universidade ou do consulado.'; }
    return f;
  });
  t = limpas.join('');
  // Ação falsa: durante a conversa o Mentor NUNCA executa escrita (só propõe; executa depois do clique em
  // Confirmar). Logo, "salvei", "agendei", "foi salvo na memória" no texto da resposta é sempre falso.
  const acao = t.split(FRASES).map((f) => {
    if (!FAKE_ACTION.test(normalize(f))) return f;
    bloqueios.push('acao-falsa');
    return temProposta ? ' Preparei a proposta abaixo: nada muda até você confirmar.' : ' Ainda não alterei nada na sua conta.';
  });
  t = acao.join('').replace(/^\s+/, '');
  if (!temProposta) {
    const antes = t;
    t = t.replace(/\s*(Confirma|Confirmas|Confirm)\?\s*$/i, '').trimEnd();
    if (t !== antes) bloqueios.push('confirma-sem-proposta');
  }
  const m = String(mensagem || '').trim();
  if (m.length > 12 && t.startsWith(m)) { t = t.slice(m.length).replace(/^\s+/, ''); bloqueios.push('eco'); }
  // Detalhe interno nunca vai ao estudante: frase com nome de ferramenta ("chamar get_financial_summary")
  // ou que oferece "chamar a ferramenta" sai inteira.
  const internas = t.split(FRASES);
  const semInternas = internas.filter((f) => !TOOL_TALK.test(f));
  if (semInternas.length !== internas.length) {
    bloqueios.push('detalhe-interno');
    t = semInternas.join('').replace(/\n{3,}/g, '\n\n').trim();
  }
  const mr = fixMissionRefs(t);
  if (mr.changed) { t = mr.texto; bloqueios.push('missao-corrigida'); }
  return { texto: t, bloqueios };
}

/** Forma comparável de uma URL (sem protocolo, www, barra final, consulta e âncora). */
export const normUrl = (u) => String(u || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
/** Junta todas as URLs que aparecem nos textos (resultados de ferramentas, trechos, contexto). */
export function collectUrls(...texts) {
  const out = new Set();
  for (const t of texts) for (const m of String(t || '').matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) out.add(normUrl(m[0].replace(/[.,;:!?]+$/, '')));
  return out;
}

// ---------- Idioma da mensagem (pt-BR, es, en) ----------
const LANG = {
  es: /\b(qué|cómo|cuándo|cuánto|dónde|necesito|tengo|puedo|quiero|el visado|vivo en|usted|también|estoy|mi |los |las |del )\b/gi,
  en: /\b(what|how|when|where|do i|can i|should i|need|my |the |is |are |i am|i'm|you|please)\b/gi,
  pt: /\b(você|voce|não|nao|preciso|posso|quero|como|quando|quanto|meu |minha |estou|também|tenho|para o|do |da )\b/gi,
};
/** Idioma provável da mensagem do estudante. */
export function detectLanguage(text) {
  const t = String(text || '');
  const score = Object.fromEntries(Object.entries(LANG).map(([k, re]) => [k, (t.match(re) || []).length]));
  if (/[ñ¿¡]/.test(t)) score.es += 2;
  if (/[ãõç]/.test(t)) score.pt += 2;
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : 'pt';
}
export const LANGUAGE_NAME = { pt: 'português do Brasil', es: 'espanhol', en: 'inglês' };
