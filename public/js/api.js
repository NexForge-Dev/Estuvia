// Cliente da API. O cabeçalho X-Requested-With é exigido pelo servidor (proteção CSRF).

// Pré-carregamento: a tela seguinte pode pedir seus dados antes do clique (passar o mouse, tocar no link).
// Cada resposta pré-carregada é usada uma vez só, vale por pouco tempo e é descartada a qualquer gravação
// (POST/PUT/PATCH/DELETE), então nunca mostra algo anterior a uma mudança feita nesta aba.
const PREFETCH_MS = 15000;
const warm = new Map(); // url -> { at, promise }
const mutateHooks = new Set();
const isMutation = (method, url) => method !== 'GET' && url !== '/track'; // /track só registra uso
function dropWarm() {
  warm.clear();
  for (const fn of mutateHooks) fn();
}
function takeWarm(url) {
  const w = warm.get(url);
  if (!w) return null;
  warm.delete(url);
  return Date.now() - w.at < PREFETCH_MS ? w.promise : null;
}

async function parse(res, url = '') {
  const data = await res.json().catch(() => ({}));
  // Sessão expirada (8 h) ou revogada com a aba aberta: avisa o app, que leva para o login. As rotas de
  // /auth respondem 401 por senha errada no login e não contam. Senha errada em outras telas é 403.
  if (res.status === 401 && !url.startsWith('/auth/') && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('estuvia:sessao-expirada'));
  }
  if (!res.ok) {
    const err = new Error(data.error || 'Não foi possível concluir. Tente novamente.');
    err.status = res.status;
    err.confirmacao = data.confirmacao || null;
    throw err;
  }
  return data;
}

// 428: o servidor pede confirmação reforçada (risco, troca de rota) ou uma referência escrita (admissão, matrícula paga,
// visto aprovado). Pergunta aqui, num só lugar, e reenvia com { confirmo, evidencia }. Cancelar não grava nada.
function askConfirmation(c) {
  if (typeof window === 'undefined') return null;
  if (c.tipo === 'evidencia') {
    const ref = window.prompt(`${c.texto}\n\n${c.rotulo}:`);
    if (ref === null) return null;
    return { confirmo: true, evidencia: ref.trim() };
  }
  return window.confirm(`${c.texto}\n\nConfirmar?`) ? { confirmo: true } : null;
}

async function request(method, url, body) {
  const mutation = isMutation(method, url);
  if (mutation) dropWarm();
  const send = (b) => fetch(`/api${url}`, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia' },
    body: b === undefined ? undefined : JSON.stringify(b),
  }).then((res) => parse(res, url));
  try {
    try {
      return await send(body);
    } catch (err) {
      if (err.status !== 428 || !err.confirmacao) throw err;
      const extra = askConfirmation(err.confirmacao);
      if (!extra) { const e = new Error('Nada foi registrado.'); e.status = 428; e.cancelado = true; throw e; }
      return await send({ ...(body || {}), ...extra });
    }
  } finally {
    if (mutation) dropWarm(); // o que foi pedido durante a gravação pode ter lido o estado anterior
  }
}

export const api = {
  get: (url) => takeWarm(url) || request('GET', url),
  // Pede agora e guarda para o próximo api.get(url). Erros ficam para quem consumir.
  prefetch(url) {
    const w = warm.get(url);
    if (w && Date.now() - w.at < PREFETCH_MS) return;
    const promise = request('GET', url);
    promise.catch(() => {});
    warm.set(url, { at: Date.now(), promise });
  },
  // Avisa quem guarda cópias próprias (ex.: jornadas em app.js) que uma gravação aconteceu.
  onMutate(fn) { mutateHooks.add(fn); },
  // Respostas que o js/preboot.js já pediu enquanto os módulos ainda baixavam (GETs da abertura).
  adopt(url, response) {
    if (!response) return;
    const promise = Promise.resolve(response).then((r) => parse(r, url));
    promise.catch(() => {});
    warm.set(url, { at: Date.now(), promise });
  },
  post: (url, body = {}) => request('POST', url, body),
  put: (url, body) => request('PUT', url, body),
  patch: (url, body) => request('PATCH', url, body),
  del: (url, body) => request('DELETE', url, body),

  // Envia um áudio WAV (transcrição de voz do Mentor) e devolve o JSON.
  async audio(url, blob) {
    const res = await fetch(`/api${url}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'audio/wav', 'X-Requested-With': 'travessia' },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Não consegui transcrever agora.');
    return data;
  },

  // SSE genérico (Mentor): entrega cada evento a onEvent(tipo, dados) e devolve os dados do evento "final".
  // Linhas de comentário (": ping") só mantêm a conexão viva e são ignoradas.
  async stream(url, payload, onEvent) {
    const res = await fetch(`/api${url}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      const err = new Error(data.error || 'Não foi possível concluir. Tente novamente.');
      err.status = res.status;
      throw err;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let final = null;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const event = /^event: (.+)$/m.exec(chunk)?.[1];
        if (!event) continue;
        let data = {};
        try { data = JSON.parse(/^data: (.+)$/m.exec(chunk)?.[1] || '{}'); } catch { continue; }
        if (event === 'final') final = data;
        else if (event === 'error') throw new Error(data.error || 'Não consegui responder agora.');
        else onEvent?.(event, data);
      }
    }
    if (!final) throw new Error('A conexão caiu antes da resposta. Tente novamente.');
    return final;
  },

  // Lê a resposta do assistente como Server-Sent Events via fetch (permite POST + cookie).
  async ask(payload, { onDelta, onReplace, onDone }) {
    const res = await fetch('/api/assistant/ask', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'travessia' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'O assistente não respondeu.');
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const chunk = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const event = /^event: (.+)$/m.exec(chunk)?.[1];
        const data = JSON.parse(/^data: (.+)$/m.exec(chunk)?.[1] || '{}');
        if (event === 'delta') onDelta?.(data.text);
        else if (event === 'replace') onReplace?.(data.text);
        else if (event === 'done') onDone?.(data);
      }
    }
  },
};
