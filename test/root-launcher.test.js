import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';

const root = fileURLToPath(new URL('../', import.meta.url)).replace(/[\\/]+$/, '');
const npmArgs = ['run', '--silent', 'sword', '--'];
const npmCli = join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
async function sword(args, env = {}) {
  // Call npm's JS entry point directly on Windows. Spawning npm.cmd through a
  // shell splits arguments containing spaces unless they are re-quoted manually.
  const executable = process.platform === 'win32' ? process.execPath : 'npm';
  const commandArgs = process.platform === 'win32' ? [npmCli, ...npmArgs, ...args] : [...npmArgs, ...args];
  const child = spawn(executable, commandArgs, {
    cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
    shell: false
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await once(child, 'close');
  return { code, stdout, stderr };
}
test('root npm run sword forwards --help to the CLI', async () => {
  const result = await sword(['--help']);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Usage: sword/);
  assert.match(result.stdout, /--mode\s+MODE/);
});
test('root launcher preserves project cwd and forwards task arguments', async t => {
  let received, saved;
  const session = { id: '00000000-0000-4000-8000-000000000001', messages: [], revision: 0, workdir: root.replace(/\/$/, ''), mode: 'marketing-video', model: 'fixture' };
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.setHeader('Content-Type', 'application/json');
    if (req.url.startsWith('/api/sword/')) {
      if (req.method === 'PUT') saved = JSON.parse(body);
      res.end(JSON.stringify({ success: true, data: req.url.includes('/context') ? { context: 'Project memory' } : { session } }));
      return;
    }
    // Model discovery issues GET /v1/models with an empty body.
    if (!body && !req.url.startsWith('/api/sword/')) {
      res.end(JSON.stringify({ object: 'list', data: [] })); return;
    }
    received = JSON.parse(body);
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Launcher works' } }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const result = await sword(['--mode', 'marketing-video', '--prompt', 'Plan a campaign', '--json'], {
    OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
    SWORD_API_PORT: String(server.address().port),
    SWORD_BACKEND_PORT: String(server.address().port),
    SWORD_WEB_PORT: String(server.address().port),
    OPENAI_API_KEY: '', OPENAI_MODEL: 'fixture'
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).response, 'Launcher works');
  assert.ok(received.messages[0].content.includes(`Project directory: ${root.replace(/\/$/, '')}\n`));
  assert.match(received.messages[0].content, /marketing-video/);
  assert.equal(received.messages.at(-1).content, 'Plan a campaign');
  assert.equal(saved?.messages.at(-1).content, 'Launcher works', 'default launch must persist a web-visible session');
});
