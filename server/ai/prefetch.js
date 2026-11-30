// Pré-busca determinística para modelos locais (medido em scripts/ai/eval.mjs: Qwen3 4B e 8B quase nunca
// chamam ferramentas quando o contexto "parece" bastar, e respondiam sobre missões/finanças sem consultar).
//
//   - Pergunta sobre os PRÓPRIOS dados (minhas missões, quanto eu tenho…): o servidor já executa a ferramenta
//     de LEITURA principal do assunto e entrega o resultado ao modelo como dado. Mesmas regras e permissões
//     da ferramenta (useTool), nada é gravado.
//   - Pedido explícito de memória ("lembre que eu prefiro…"): vira uma PROPOSTA de remember_note, que o
//     estudante confirma — exatamente como se o modelo tivesse chamado a ferramenta.
//   - Busca na base (RAG) só quando a mensagem é sobre regras/processo, ou quando não houve pré-busca.
import { normalize } from '../mentor/knowledge.js';

export const PREFETCH = {
  missoes: 'get_pending_missions',
  financas: 'get_financial_summary',
  agenda: 'get_calendar_events',
  documentos: 'get_required_documents',
  moradia: 'get_housing_options',
  viagem: 'get_travel_plan',
};
// "quanto preciso?" também é sobre o próprio estudante (sem "meu/minha"): os números dele vêm antes.
const PERSONAL = /\b(eu|quanto preciso|quanto vou|minh[ao]s?|meus?|my|mis|mi|tenho|tengo|estou|faltam?|falta|pendentes?|proxim\w*|organiz\w*|i have|do i have|consigo)\b/;
const RULES = /regra|requisit|precis|exig|document|prazo|como (faco|funciona|tiro|peco|preparo|consigo)|o que (e|eh|preciso|devo)|quanto (custa|preciso|dinheiro)|visto|visado|visa\b|\btie\b|\bdua\b|homolog|apostil|tradu|suficiente|quando|need|necesito|requisito/;

/** Ferramentas de leitura a executar antes e se a busca na base deve rodar. */
export function planPrefetch(mensagem, grupos) {
  const t = normalize(mensagem);
  const rules = RULES.test(t);
  // Pergunta de regra ("preciso homologar MEU diploma?"): só vale pré-buscar o que traz números do estudante.
  const allowed = rules ? ['missoes', 'financas', 'agenda'] : Object.keys(PREFETCH);
  const tools = PERSONAL.test(t) ? grupos.filter((g) => allowed.includes(g)).map((g) => PREFETCH[g]).slice(0, 2) : [];
  return { tools: [...new Set(tools)], grounding: rules || !tools.length };
}

// ---------- Leitura pronta dos números (modelos pequenos confundem campos de JSON) ----------
// Caso real: com get_financial_summary cru, o Qwen3 8B leu "orcamento.valor: 6644" (custo estimado) como
// "você tem €6.644" e inventou um déficit de €556 para quem não registrou dinheiro nenhum.
const eur = (v) => `€${Math.round(v).toLocaleString('pt-BR')}`;
export function readableResult(nome, d) {
  if (nome !== 'get_financial_summary' || !d?.exigenciaVisto) return null;
  const necessario = Math.max(d.exigenciaVisto.valor || 0, d.orcamento?.valor || 0);
  const L = [
    `- Exigência para o visto: ${eur(d.exigenciaVisto.valor)} no total (${d.meses} meses × ${eur(d.exigenciaVisto.ipremMensal)} por mês = 100% do IPREM de ${d.exigenciaVisto.ipremAno}). Ainda NÃO foi confirmado pelo consulado: é uma referência que o estudante deve conferir no consulado.`,
    `- Custo estimado da estadia: ${eur(d.orcamento?.valor || 0)} (${d.orcamento?.custosInformados ? 'com custos informados pelo estudante' : 'estimativa da Estuvia; o estudante ainda não informou os próprios custos'}). Isto é quanto ele vai GASTAR, não quanto ele TEM.`,
    d.informouRecursos
      ? `- Dinheiro que o estudante registrou: ${eur(d.garantidos)} garantido (disponível ou confirmado)${d.naoGarantidos ? ` e ${eur(d.naoGarantidos)} não garantido (prometido ou solicitado, NÃO conta)` : ''}.`
      : '- Dinheiro que o estudante registrou: NENHUM. Ele ainda não informou quanto tem; não diga que ele tem algum valor.',
    d.deficit == null
      ? `- Quanto falta: não dá para calcular até ele informar quanto tem. O alvo é ${eur(necessario)} (o maior entre a exigência do visto e o custo estimado).`
      : `- Quanto falta: ${eur(d.deficit)} para chegar a ${eur(necessario)}.`,
    d.mesesAteViagem && d.economiaMensalNecessaria ? `- Para juntar o necessário em ${d.mesesAteViagem} meses até a viagem: cerca de ${eur(d.economiaMensalNecessaria)} por mês.` : null,
    d.custosIncompletos && d.faltamInformar?.length ? `- Custos ainda não informados pelo estudante: ${d.faltamInformar.join(', ')}.` : null,
  ].filter(Boolean);
  return `LEITURA DOS NÚMEROS (calculada pela plataforma; use exatamente estes valores e estes sentidos):\n${L.join('\n')}`;
}

// "Lembre que…", "guarde na sua memória…", "anota aí…", "remember that…", "recuerda que…"
const MEMORY = /^(?:por favor,?\s*|pf,?\s*|please,?\s*)?(?:lembr[ae]|guard[ae]|anot[ae]|memoriz[ae]|grav[ae]|remember|recuerd[ae]|apunt[ae])(?:-se|-te)?(?:\s+a[ií])?(?:\s+(?:de|disso|isso|this))?(?:\s+(?:que|de que|that))?(?:\s+(?:na|en|in)\s+(?:sua\s+|tu\s+|your\s+)?(?:mem[oó]ria|memory))?(?:\s+(?:que|that))?[:,]?\s+(.{3,200}?)[.!]?$/i;
/** @type {Array<[string, RegExp]>} */
const TYPE_RULES = [
  ['preferencia', /prefir|prefer|gosto (mais )?de|respostas? (curtas?|longas?|em t[oó]picos)|me (chame|trate)/i],
  ['objetivo', /quero|meu objetivo|minha meta|pretendo|sonho|my goal|i want|quiero/i],
  ['dificuldade', /dificuldade|n[aã]o consigo|n[aã]o consegui|travad|tenho medo|me preocupa|struggl|no puedo/i],
  ['decisao', /decidi|escolhi|vou (fazer|ficar|morar)|fechei|decided|decid[ií]/i],
];

/** Pedido explícito de memória → { texto, tipo } (ou null). */
export function memoryRequest(mensagem) {
  const m = MEMORY.exec(String(mensagem || '').trim());
  if (!m) return null;
  const texto = m[1].trim().replace(/^(eu|i|yo)\s+/i, (x) => x).slice(0, 200);
  if (texto.length < 3) return null;
  const tipo = TYPE_RULES.find(([, re]) => re.test(texto))?.[0] || 'pendencia';
  return { texto, tipo };
}
