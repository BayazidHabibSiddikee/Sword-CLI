import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { engineeringSkills } from '../scripts/engineering-skill-list.mjs';

test('engineering CLI archive contains and loads its selected skill resources', async () => {
  const temp = mkdtempSync(join(tmpdir(), 'sword-engineering-app-test-'));
  try {
    const root = join(import.meta.dirname, '..');
    execFileSync(process.execPath, [join(root, 'scripts', 'build-engineering-app.mjs'), temp]);
    const archive = readdirSync(temp).find(name => /^sword-engineering-cli-.*\.tgz$/.test(name));
    assert.ok(archive);
    const paths = execFileSync('tar', ['-tzf', join(temp, archive)], { encoding: 'utf8' })
      .trim().split(/\r?\n/).map(path => path.replaceAll('\\', '/'));
    const bundled = paths.filter(path => /^package\/cli\/skills\/[^/]+\/SKILL\.md$/.test(path))
      .map(path => path.split('/')[3]).sort();
    assert.deepEqual(bundled, [...engineeringSkills, 'sword-tool-guide'].sort());
    assert.ok(!paths.some(path => /(?:^|\/)node_modules\/|\.db(?:-|$)|\.key$|\.pem$|(?:^|\/)\.env(?:\.|$)/.test(path)));
    execFileSync('tar', ['-xzf', join(temp, archive), '-C', temp]);
    const manifest = JSON.parse(readFileSync(join(temp, 'package', 'package.json'), 'utf8'));
    assert.equal(manifest.bin.sword, 'sword.mjs');
    const labStatus = execFileSync(process.execPath, [join(temp, 'package', 'sword.mjs'), 'lab', 'status'], {
      cwd: temp, env: { ...process.env, HOME: temp }, encoding: 'utf8', timeout: 15000,
    });
    for (const adapter of ['kicad', 'arduino', 'esptool', 'ngspice', 'ros2', 'freecad', 'serial']) assert.match(labStatus, new RegExp(adapter));
    symlinkSync(join(root, 'node_modules'), join(temp, 'package', 'node_modules'), 'dir');
    const env = { ...process.env, HOME: temp };
    const help = execFileSync(process.execPath, [join(temp, 'package', 'cli', 'flow.js'), '--help'], { cwd: temp, env, encoding: 'utf8' });
    assert.match(help, /SwordCLI/);
    const moduleUrl = pathToFileURL(join(temp, 'package', 'cli', 'tools.js')).href;
    const script = `const {createTools} = await import(${JSON.stringify(moduleUrl)});
      const run = createTools({cwd: process.cwd()});
      const skill = await run('load_skill', {skill_name:'mechatronics-robotics-engineering-suite'});
      const resource = await run('read_engineering_skill_resource', {skill_name:skill.name,path:'scripts/pid_check.py'});
      console.log(JSON.stringify({skill, resource}));`;
    const loaded = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: temp, env, encoding: 'utf8' }));
    assert.equal(loaded.skill.loaded, true);
    assert.match(loaded.resource.content, /Second-order control loop/);
    let system = '';
    const server = createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.setHeader('Content-Type', 'application/json');
      if (!body) { res.end(JSON.stringify({ object: 'list', data: [] })); return; }
      system = JSON.parse(body).messages.find(message => message.role === 'system')?.content || '';
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'mock response' } }] }));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      // npm's Windows shim launches node with this same package entry point;
      // an extensionless POSIX symlink is not a runnable Windows executable.
      const child = spawn(process.execPath, [join(temp, 'package', 'cli', 'flow.js'), '--local', '--mode', 'robotics', '--prompt', 'robotics PID', '--json'], {
        cwd: temp, env: { ...env, OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, OPENAI_API_KEY: '', OPENAI_MODEL: 'test' },
      });
      let stdout = '', stderr = '';
      child.stdout.on('data', data => { stdout += data; });
      child.stderr.on('data', data => { stderr += data; });
      const [code] = await once(child, 'close');
      assert.equal(code, 0, stderr);
      assert.equal(JSON.parse(stdout).response, 'mock response');
      assert.match(system, /Robotics Mode/);
      assert.match(system, /mechatronics-robotics-engineering-suite/);
    } finally { server.close(); }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('defensive CLI archive includes the Kali defensive toolkit and excludes engineering skills', () => {
  const temp = mkdtempSync(join(tmpdir(), 'sword-defensive-app-test-'));
  try {
    const root = join(import.meta.dirname, '..');
    execFileSync(process.execPath, [join(root, 'scripts', 'build-engineering-app.mjs'), '--defensive', temp]);
    const archive = readdirSync(temp).find(name => /^sword-defensive-cli-.*\.tgz$/.test(name));
    assert.ok(archive);
    const paths = execFileSync('tar', ['-tzf', join(temp, archive)], { encoding: 'utf8' })
      .trim().split(/\r?\n/).map(path => path.replaceAll('\\', '/'));
    assert.ok(paths.includes('package/cli/skills/kali-defensive-toolkit/SKILL.md'));
    assert.ok(paths.includes('package/cli/skills/kali-defensive-toolkit/catalog.json'));
    assert.ok(paths.includes('package/cli/skills/defensive-environment-review/SKILL.md'));
    assert.ok(paths.includes('package/cli/skills/defensive-tool-guide/SKILL.md'));
    assert.ok(!paths.includes('package/cli/skills/kicad-engineer/SKILL.md'));
    assert.ok(!paths.includes('package/cli/lab/adapter-base.js'));
    assert.ok(!paths.includes('package/sword.mjs'));
    assert.ok(!paths.includes('package/bin/sword'));
    execFileSync('tar', ['-xzf', join(temp, archive), '-C', temp]);
    symlinkSync(join(root, 'node_modules'), join(temp, 'package', 'node_modules'), 'dir');
    const moduleUrl = pathToFileURL(join(temp, 'package', 'cli', 'tools.js')).href;
    const script = `const {createTools} = await import(${JSON.stringify(moduleUrl)});
      const run = createTools({cwd: process.cwd()});
      const result = await run('search_kali_tools', {query:'testssl.sh', limit:5});
      console.log(JSON.stringify(result));`;
    const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: temp, env: { ...process.env, HOME: temp }, encoding: 'utf8',
    }));
    assert.equal(result.total_catalog_entries, 778);
    assert.ok(result.matches.some(item => item.name === 'testssl.sh' || item.commands.includes('testssl')));
  } finally { rmSync(temp, { recursive: true, force: true }); }
});
