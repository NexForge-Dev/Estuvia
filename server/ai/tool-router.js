// Seleção de ferramentas por mensagem (modelos locais).
//
// O catálogo completo do Mentor tem 34 ferramentas (~8.400 tokens de JSON Schema). Num modelo local com
// janela de 4–8 mil tokens isso não cabe junto com o system prompt, o contexto e o histórico — e modelos
// pequenos escolhem pior entre muitas opções. Aqui escolhemos, por palavras (pt/es/en) e pela tela atual,
// só os grupos relevantes, até AI_MAX_TOOLS. As REGRAS continuam no backend: uma ferramenta que não foi
// enviada simplesmente não pode ser chamada nesta mensagem.
import { normalize } from '../mentor/knowledge.js';
import { matchDocument } from '../mentor/parse.js';
import { DOCUMENTS } from '../content/documents.js';

// ---------- Schemas compactos ----------
// As ferramentas de documento listam mais de 100 IDs num enum (~1.000 tokens cada). Para o modelo local o enum
// longo vira texto com exemplos; a validação continua no servidor (zod) e fixInput() corrige um id aproximado.
const MAX_ENUM = 20;
export function compactSchema(schema) {
  if (!schema || typeof schema !== 'object') return schema;
  if (Array.isArray(schema)) return schema.map(compactSchema);
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === 'enum' && Array.isArray(v) && v.length > MAX_ENUM) {
      out.description = `${schema.description ? `${schema.description} ` : ''}Um id, por exemplo: ${v.slice(0, 14).join(', ')}.`;
      continue;
    }
    out[k] = typeof v === 'object' ? compactSchema(v) : v;
  }
  return out;
}
export const compactTool = (t) => ({ ...t, entrada: compactSchema(t.entrada) });

const DOC_IDS = new Set(DOCUMENTS.map((d) => d.id));
/** Corrige um documentoId aproximado ("histórico acadêmico", "historico_academico") antes da validação. */
export function fixInput(input) {
  if (!input || typeof input !== 'object' || typeof input.documentoId !== 'string' || DOC_IDS.has(input.documentoId)) return input;
  const doc = matchDocument(input.documentoId.replace(/[-_]/g, ' '));
  return doc ? { ...input, documentoId: doc.id } : input;
}

const ALWAYS = ['get_official_sources', 'get_user_journey'];

// [grupo, regex (texto normalizado, sem acento), ferramentas em ordem de prioridade]
/** @type {Array<[string, RegExp, string[]]>} */
const GROUPS = [
  ['missoes', /miss|tarefa|etapa|rodada|progresso|proxim|next step|paso|que falta|o que fa[cz]o|terminei|conclu|aguardando|esperando|travad|nao consegui|ajuda com/, ['get_pending_missions', 'get_current_mission', 'update_mission_progress']],
  ['agenda', /agenda|semana|organiz|agend|horario|compromisso|calend|schedule|week|amanha|hoje|today|tomorrow|planej|plan |cronograma|lembrete/, ['get_calendar_events', 'propose_weekly_schedule', 'create_calendar_event', 'update_calendar_event', 'replan_week', 'get_user_availability']],
  ['financas', /quanto (eu )?(preciso|vou precisar|gasto|vou gastar|custa|falta|tenho que (ter|juntar|guardar))|preciso (juntar|guardar|ter)|quanto (e|sera) (preciso|necessario)|dinheiro|orcamento|custo|€|r\$|euro|reais|financ|gasto|econom|iprem|money|budget|dinero|presupuesto|comprova|extrato|recurso|caro|barato|pagar|salario|guardar/, ['get_financial_summary', 'calculate_financial_gap', 'update_financial_resource']],
  ['bolsas', /bolsa|beca|scholarship|financiamento|carolina|auip/, ['search_scholarships', 'save_scholarship']],
  ['radar', /prazo|abre|abert|inscri|mestrado|master|programa|deadline|plazo|curso|escolh|qual .*(mestrado|master)|universidad|ugr|area|candidat|dua|fase|calendario oficial|avise/, ['search_master_programs', 'get_verified_deadlines', 'subscribe_to_opportunity']],
  ['documentos', /document|diploma|historico|apostil|tradu|passaporte|antecedente|certid|escala de notas|papel|papeis|homolog/, ['get_required_documents', 'get_document_guide', 'update_document_status']],
  ['visto', /visto|visa|visado|consul|embaixada|embajada/, ['find_consulate', 'get_required_documents']],
  ['moradia', /moradia|aluguel|quarto|piso|apartamento|housing|alquiler|anuncio|golpe|caucao|residencia|morar|casa/, ['get_housing_options', 'assess_listing_risk', 'compare_housing_options', 'save_housing_option']],
  ['viagem', /passagem|voo|viagem|flight|vuelo|viaj|aeroporto|cheguei|chegada|arrival|entrei na espanha|llegu/, ['get_travel_plan', 'register_arrival']],
  ['email', /e-?mail|escrever para|escreva|correo|carta|mensagem para|coordenad|professor/, ['draft_email']],
  ['web', /noticia|novidade|pesquis|na web|internet|video|youtube|aula gravada|news|noticias/, ['search_web', 'search_videos']],
  ['memoria', /lembr|remember|record(e|a)|anot|nao esquec|resolvi|consegui/, ['remember_note', 'resolve_note']],
];

// Tela atual → grupo que faz sentido mesmo sem palavra-chave ("me ajuda aqui").
const SCREEN_GROUP = { missao: 'missoes', rodada: 'missoes', jornadas: 'missoes', dashboard: 'missoes', agenda: 'agenda', financas: 'financas', bolsas: 'bolsas', radar: 'radar', documentos: 'documentos', moradia: 'moradia', 'pos-chegada': 'viagem' };

// Frase curta por grupo, no fim da mensagem: modelos pequenos seguem melhor o que vem por último.
const HINT = {
  missoes: 'para listar ou atualizar missões, chame get_pending_missions (ou get_current_mission / update_mission_progress)',
  agenda: 'para agenda ou semana, chame get_calendar_events ou propose_weekly_schedule',
  financas: 'para dinheiro, chame get_financial_summary ou calculate_financial_gap',
  bolsas: 'para bolsas, chame search_scholarships',
  radar: 'para escolher mestrado ou ver prazos oficiais, chame search_master_programs ou get_verified_deadlines',
  documentos: 'para documentos do estudante, chame get_required_documents ou get_document_guide',
  visto: 'para saber o consulado, chame find_consulate',
  moradia: 'para moradia, chame get_housing_options ou assess_listing_risk',
  viagem: 'para viagem ou chegada, chame get_travel_plan',
  email: 'para e-mail, chame draft_email (só rascunho)',
  web: 'para novidades ou vídeos, chame search_web ou search_videos',
  memoria: 'para guardar algo que o estudante pediu para lembrar, chame remember_note (ele confirma depois)',
};
/** Dicas de ferramenta para os grupos detectados (só as que foram de fato oferecidas). */
export function toolHints(grupos, tools) {
  const names = new Set(tools.map((t) => t.name));
  return grupos.filter((g) => HINT[g] && GROUPS.find(([id]) => id === g)[2].some((n) => names.has(n))).map((g) => HINT[g]);
}

/**
 * @param {Array<{ name: string }>} tools catálogo já filtrado por permissão
 * @param {{ mensagem: string, contexto?: any, historico?: Array<{ role: string, content: string }>, max: number, notasAbertas?: number }} q
 * @returns {{ tools: any[], grupos: string[], gruposTexto: string[] }}
 */
export function selectTools(tools, { mensagem, contexto = {}, historico = [], max, notasAbertas = 0 }) {
  const available = new Map(tools.map((t) => [t.name, t]));
  // Última pergunta do estudante também conta: "e quanto custa?" depende do assunto anterior.
  const prevUser = [...historico].reverse().find((m) => m.role === 'user')?.content || '';
  const text = normalize(mensagem);
  const prev = normalize(prevUser);
  const grupos = [];
  for (const [g, re] of GROUPS) if (re.test(text)) grupos.push(g);
  if (!grupos.length) for (const [g, re] of GROUPS) if (re.test(prev)) grupos.push(g);
  const gruposTexto = [...grupos]; // só o que a MENSAGEM pede (sem a tela nem o padrão): usado na pré-busca
  const screen = SCREEN_GROUP[contexto.tela];
  if (screen && !grupos.includes(screen)) grupos.push(screen);
  if (contexto.missaoId && !grupos.includes('missoes')) grupos.unshift('missoes');
  if (notasAbertas && grupos.includes('missoes') && !grupos.includes('memoria')) grupos.push('memoria');
  // Pergunta genérica ("o que eu faço agora?"): o essencial da jornada e dos documentos.
  if (!grupos.length) grupos.push('missoes', 'documentos');

  const names = [...ALWAYS];
  if (contexto.missaoId) names.push('get_current_mission');
  // Primeiro a ferramenta principal de cada grupo, depois as demais: com o teto, todo grupo tem ao menos uma.
  const lists = grupos.map((g) => GROUPS.find(([id]) => id === g)[2]);
  const depth = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < depth; i++) for (const l of lists) if (l[i]) names.push(l[i]);
  const picked = [...new Set(names)].filter((n) => available.has(n)).slice(0, max);
  return { tools: picked.map((n) => available.get(n)), grupos, gruposTexto };
}
