// Provedor Ollama pela API NATIVA (/api/chat), não pela camada /v1 compatível com OpenAI.
// Motivo: só a API nativa aceita num_ctx (janela de contexto), keep_alive (descarregar o modelo)
// e think:false (o Qwen3 "pensa" por padrão, o que multiplica o tempo de resposta num PC).
// Também devolve as contagens de tokens e o tempo de carga do modelo.
//
// Mesmo contrato dos outros provedores (ver providers/index.js), mais:
//   chat({ ..., onDelta }) → com onDelta, a resposta vem em streaming e cada pedaço de texto é entregue.
import { providerTimeoutMs } from './index.js';
import { aiConfig, assertAllowedBaseUrl } from '../../ai/config.js';

// Qwen3 às vezes devolve o raciocínio entre <think>…</think> mesmo com think:false: nunca vai ao estudante.
// Com template que já abre <think> no prompt, o texto chega como "raciocínio…</think> resposta": corta até o </think>.
export const stripThink = (s) => {
  let t = String(s || '');
  if (!t.includes('<think>') && t.includes('</think>')) t = t.slice(t.lastIndexOf('</think>') + 8);
  return t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/^\s+/, '');
};

/** @param {{ baseUrl?: string, model?: string, fetchImpl?: typeof fetch }} [opts] */
export function ollamaProvider({ baseUrl, model, fetchImpl = globalThis.fetch } = {}) {
  const base = (baseUrl || aiConfig().ollamaBaseUrl).replace(/\/$/, '').replace(/\/v1$/, '');
  if (!model) throw new Error('defina MENTOR_MODEL (ex.: qwen3:4b)');
  assertAllowedBaseUrl(base);

  const toOllama = (system, messages) => [
    { role: 'system', content: system },
    ...messages.flatMap((m) => {
      if (m.role === 'tool') return m.resultados.map((r) => ({ role: 'tool', tool_name: r.nome, content: r.conteudo }));
      if (m.role === 'assistant' && m.chamadas?.length) {
        return [{ role: 'assistant', content: m.content || '', tool_calls: m.chamadas.map((c) => ({ function: { name: c.nome, arguments: c.input } })) }];
      }
      return [{ role: m.role, content: m.content }];
    }),
  ];

  const explain = async (res) => {
    const body = await res.text().catch(() => '');
    if (res.status === 404 && /not found|pull/i.test(body)) return new Error(`modelo "${model}" não está instalado no Ollama (rode: ollama pull ${model})`);
    return new Error(`erro do Ollama (${res.status})${body ? `: ${body.slice(0, 160)}` : ''}`);
  };

  return {
    id: 'ollama',
    nome: `Ollama (${model})`,
    modelo: model,
    baseUrl: base,
    disponivel: true,
    streaming: true,
    // Modelos locais pequenos: o orquestrador usa o modo compacto (ver orchestrator.js).
    compacto: true,
    async chat({ system, messages, tools, signal, onDelta }) {
      const cfg = aiConfig();
      const timeout = AbortSignal.timeout(providerTimeoutMs());
      let res;
      try {
        res = await fetchImpl(`${base}/api/chat`, {
          method: 'POST',
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
          headers: { 'Content-Type': 'application/json', ...cfg.ollamaHeaders },
          body: JSON.stringify({
            model,
            messages: toOllama(system, messages),
            tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.descricao, parameters: t.entrada } })),
            stream: Boolean(onDelta),
            think: cfg.think,
            keep_alive: cfg.keepAlive,
            // Temperatura baixa: respostas sobre regras oficiais precisam ser estáveis, não criativas.
            options: { num_ctx: cfg.maxContextTokens, num_predict: cfg.maxOutputTokens, temperature: cfg.temperature, top_p: 0.9, use_mmap: cfg.useMmap },
          }),
        });
      } catch (err) {
        if (err.name === 'TimeoutError') throw new Error(`o Ollama não respondeu em ${Math.round(providerTimeoutMs() / 1000)} s`);
        if (err.name === 'AbortError') throw err;
        throw new Error(`Ollama fora do ar em ${base} (${err.cause?.code || err.message})`);
      }
      if (!res.ok) throw await explain(res);

      /** @type {any} */
      let final = null;
      let texto = '';
      const calls = [];
      if (onDelta) {
        // NDJSON: um objeto por linha; o último traz done:true e as contagens.
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let emitted = '';
        let finished = false;
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) { finished = true; break; }
            buf += dec.decode(value, { stream: true });
            // Linha sem fim (servidor com defeito): não deixa o buffer crescer sem limite na memória.
            if (buf.length > 1_000_000) throw new Error('resposta do Ollama malformada (linha grande demais)');
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, nl).trim();
              buf = buf.slice(nl + 1);
              if (!line) continue;
              let obj;
              try { obj = JSON.parse(line); } catch { continue; }
              if (obj.error) throw new Error(`erro do Ollama: ${String(obj.error).slice(0, 160)}`);
              if (obj.message?.content) {
                texto += obj.message.content;
                // Só entrega o que já está fora de um bloco <think>.
                const visible = stripThink(texto);
                // Texto antes de um </think> que ainda pode chegar não é entregue: só depois de 200 caracteres
                // sem raciocínio aberto é que o fluxo começa (modelos com template correto nunca abrem <think>).
                const pending = /<think>(?![\s\S]*<\/think>)/.test(texto) || (!texto.includes('</think>') && texto.length < 200 && /^\s*(okay|ok,|let me|the user|hmm)/i.test(texto));
                if (visible.length > emitted.length && !pending) { onDelta(visible.slice(emitted.length)); emitted = visible; }
              }
              if (obj.message?.tool_calls) calls.push(...obj.message.tool_calls);
              if (obj.done) final = obj;
            }
          }
        } finally {
          // Erro no meio do fluxo (obj.error, exceção no onDelta): fecha a conexão com o Ollama. Sem isso o
          // socket ficava aberto e o modelo continuava gerando para ninguém, segurando a vaga da GPU.
          if (!finished) await reader.cancel().catch(() => {});
        }
      } else {
        try { final = await res.json(); } catch { throw new Error('resposta do Ollama não é JSON'); }
        texto = final?.message?.content || '';
        calls.push(...(final?.message?.tool_calls || []));
      }
      if (!final) throw new Error('o Ollama encerrou a resposta antes do fim');

      const chamadas = calls.map((c, i) => {
        let input = c.function?.arguments;
        if (typeof input === 'string') { try { input = JSON.parse(input); } catch { input = { __invalido: true }; } }
        if (!input || typeof input !== 'object' || Array.isArray(input)) input = { __invalido: true };
        return { id: c.id || `call_${i}_${Date.now().toString(36)}`, nome: c.function?.name, input };
      });
      const ns = (v) => (Number.isFinite(v) ? Math.round(v / 1e6) : null);
      return {
        texto: stripThink(texto),
        chamadas,
        parada: chamadas.length ? 'tool_use' : final.done_reason || 'stop',
        bruto: null,
        uso: { entrada: final.prompt_eval_count || 0, saida: final.eval_count || 0 },
        tempos: { totalMs: ns(final.total_duration), cargaMs: ns(final.load_duration), geracaoMs: ns(final.eval_duration) },
      };
    },
  };
}
