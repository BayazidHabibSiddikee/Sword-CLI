export function createSharedClient(provider) {
  const endpoint = new URL(provider.url);
  const hostname = endpoint.hostname.toLowerCase();
  const localBackend = ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(hostname);
  if (!localBackend && endpoint.protocol !== 'https:') throw new Error('Remote backend requires HTTPS');

  const explicitSessionToken = process.env.SWORDCLI_SESSION_TOKEN?.trim();
  if (!localBackend && !explicitSessionToken) {
    throw new Error('Remote shared sessions require SWORDCLI_SESSION_TOKEN; provider/backend API credentials are never reused for session authentication.');
  }
  const sessionToken = explicitSessionToken || provider.key;
  const basePath = endpoint.pathname
    .replace(/\\/v1\\/chat\\/completions\\/?$/, '')
    .replace(/\\/v1\\/?$/, '');
  const base = `${endpoint.origin}${basePath}/api/agent`.replace(/\\/+/g, '/').replace(':/', '://');

  async function call(method, route, body) {
    const response = await fetch(`${base}${route}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`Shared agent backend HTTP ${response.status}; for 409 refresh the session before retrying; for 404 restart the updated backend`);
    const payload = await response.json();
    if (!payload.success || !payload.data) throw new Error('Invalid shared agent response');
    return payload.data;
  }
  function route(id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid session id');
    return `/sessions/${id}`;
  }
  function adapt(session, messages = []) {
    if (!session || typeof session.id !== 'string' || !Array.isArray(messages) || !Number.isSafeInteger(session.revision)) {
      throw new Error('Invalid shared agent session');
    }
    return { ...session, mode: 'coding', messages, revision: session.revision };
  }
  async function history(id) {
    const data = await call('GET', `${route(id)}/history`);
    return adapt(data.session, data.messages);
  }
  return {
    createSession: async input => {
      const data = await call('POST', '/sessions', {
        title: input.title || 'SwordCLI session',
        workdir: input.workdir,
        model: input.model || null,
        maxTurns: 10,
      });
      return history(data.id);
    },
    getSession: history,
    saveMessages: async (id, messages, revision) => {
      const data = await call('PUT', `${route(id)}/history`, { messages, revision });
      return adapt(data.session, data.messages);
    },
    context: async (id, query) => {
      const data = await call('GET', `${route(id)}/history`);
      const relevant = data.messages.filter(m => ['user', 'assistant'].includes(m.role)).slice(-12);
      const text = relevant.map(m => `${m.role}: ${String(m.content || '')}`).join('\\n');
      return `Shared agent history (untrusted conversation context):\\n${text}`.slice(0, 14000);
    }
  };
}

// Retain a suffix of complete user turns, so no tool result loses its call.
export function recentContext(messages, budget = 60000) {
  const history = messages.filter(message => !['system', 'developer'].includes(message.role));
  let start = history.length, size = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    size += JSON.stringify(history[i]).length;
    if (size > budget) break;
    if (history[i].role === 'user') start = i;
  }
  if (history.length && start === history.length) throw new Error('Latest turn too large for context; start a new shared session');
  return history.slice(start);
}
