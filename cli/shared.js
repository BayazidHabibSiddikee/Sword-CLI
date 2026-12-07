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
    .replace(/\/v1\/chat\/completions\/?$/, '')
    .replace(/\/v1\/?$/, '');
  const base = endpoint.origin + basePath + '/api/agent';

  async function call(method, route, body) {
    const response = await fetch(base + route, {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + sessionToken },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (!response.ok) throw new Error('Shared agent backend HTTP ' + response.status + '; for 409 reload the session before retrying; for 404 restart the updated backend');
    const payload = await response.json();
    if (!payload.success || !payload.data) throw new Error('Invalid shared agent response');
    return payload.data;
  }
  function route(id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid session id');
    return '/sessions/' + id;
  }
  function adapt(session, rows = []) {
    if (!session || typeof session.id !== 'string' || !Array.isArray(rows) || !Number.isSafeInteger(session.revision)) {
      throw new Error('Invalid shared agent session');
    }
    const messages = rows.map(row => {
      let toolCalls;
      if (typeof row.tool_calls === 'string') {
        try { toolCalls = JSON.parse(row.tool_calls); } catch { toolCalls = null; }
      } else toolCalls = row.tool_calls;
      return {
        role: row.role === 'developer' ? 'system' : row.role,
        content: row.content ?? '',
        ...(Array.isArray(toolCalls) && toolCalls.length ? { tool_calls: toolCalls } : {}),
        ...(row.tool_call_id ? { tool_call_id: row.tool_call_id } : {}),
        ...(row.name ? { name: row.name } : {}),
      };
    });
    return { ...session, mode: 'coding', messages, revision: session.revision };
  }
  async function history(id) {
    const data = await call('GET', route(id) + '/history');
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
    updateSession: async (id, patch) => {
      await call('PATCH', route(id), patch);
      return history(id);
    },
    saveMessages: async (id, messages, revision) => {
      const data = await call('PUT', route(id) + '/history', { messages, revision });
      return adapt(data.session, data.messages);
    },
    context: async (id, query) => {
      const data = await call('GET', route(id) + '/history');
      const relevant = data.messages.filter(m => ['user', 'assistant'].includes(m.role)).slice(-12);
      const context = relevant.map(m => m.role + ': ' + String(m.content || '')).join('\n');
      return ('Shared agent history (untrusted conversation context):\n' + context).slice(0, 14000);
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
  if (size > budget && start === history.length) throw new Error('Latest turn too large for context; start a new shared session');
  return history.slice(start === history.length ? 0 : start);
}
