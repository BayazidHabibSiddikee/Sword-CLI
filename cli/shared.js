export function createSharedClient(provider) {
  const sessionToken = process.env.SWORDCLI_SESSION_TOKEN || provider.key;
  const endpoint = new URL(provider.url);
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname) && endpoint.protocol !== 'https:') {
    throw new Error('Remote backend requires HTTPS');
  }
  const root = endpoint.href.replace(/\/v1(?:\/chat\/completions)?\/?$/, '').replace(/\/+$/, '');
  const base = `${root}/api/agent`;

  async function call(method, route, body, signal) {
    const response = await fetch(`${base}${route}`, {
      method,
      redirect: 'error',
      signal: signal ?? AbortSignal.timeout(15000),
      headers: {
        'Content-Type': 'application/json',
        ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Shared agent HTTP ${response.status}${text ? `: ${text.slice(0, 200)}` : ''}`);
    }
    let payload;
    try { payload = JSON.parse(text); } catch { throw new Error('Invalid shared agent response'); }
    if (!payload.success || !payload.data) throw new Error(payload.error?.message || 'Invalid shared agent response');
    return payload.data;
  }

  function route(id) {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid session id');
    return `/sessions/${id}`;
  }

  function mapSession(data) {
    if (!data || !Array.isArray(data.recentMessages)) throw new Error('Invalid shared agent session');
    const messages = data.recentMessages
      .filter(message => ['user', 'assistant', 'tool'].includes(message.role))
      .map(message => ({
        role: message.role,
        content: message.content ?? '',
        ...(message.tool_call_id ? { tool_call_id: message.tool_call_id } : {}),
        ...(message.name ? { name: message.name } : {}),
        ...(message.tool_calls ? { tool_calls: JSON.parse(message.tool_calls) } : {}),
      }));
    return { ...data, messages };
  }

  return {
    createSession: async input => {
      const created = await call('POST', '/sessions', input);
      return mapSession(await call('GET', `${route(created.id)}?limit=5000`));
    },
    getSession: async id => mapSession(await call('GET', `${route(id)}?limit=5000`)),
    patchSession: async (id, body) => call('PATCH', route(id), body),
    clearMessages: async id => call('DELETE', `${route(id)}/messages`),
    sendMessage: async (id, content, signal, { approve, onToken, onEvent } = {}) => {
      const response = await fetch(`${base}${route(id)}/messages`, {
        method: 'POST',
        redirect: 'error',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({ content }),
      });
      if (!response.ok || !response.body) {
        const detail = await response.text().catch(() => '');
        throw new Error(`Shared agent HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`);
      }

      let text = '';
      let error = null;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const handleFrame = async frame => {
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          let event;
          try { event = JSON.parse(line.slice(6)); } catch { continue; }
          onEvent?.(event);
          if (event.type === 'token') {
            text += event.delta;
            onToken?.(event.delta);
          } else if (event.type === 'approval_required') {
            const allowed = await approve?.({
              ...event.arguments,
              tool: event.name,
            }) ?? false;
            await call('POST', `${route(id)}/approvals`, {
              requestId: event.requestId,
              toolCallId: event.id,
              approved: allowed,
            }, signal);
          } else if (event.type === 'done') {
            text = event.text ?? text;
          } else if (event.type === 'error') {
            error = new Error(event.hint ? `${event.error} (${event.hint})` : event.error);
          }
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep;
        while ((sep = buffer.indexOf('\n\n')) !== -1) {
          const frame = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          await handleFrame(frame);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) await handleFrame(buffer);
      if (error) throw error;
      return { text };
    },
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
