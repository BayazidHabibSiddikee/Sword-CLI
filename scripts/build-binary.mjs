#!/usr/bin/env node
/**
 * build-binary.mjs — Bundle Sword-CLI into dist/sword.cjs without touching source files.
 * Keeps native addons (better-sqlite3) external so development & npm test stay unaffected.
 */

import { mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DIST = join(ROOT, 'dist');

mkdirSync(DIST, { recursive: true });

await build({
  entryPoints: [join(ROOT, 'cli', 'flow.js')],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  minify: true,
  outfile: join(DIST, 'sword.mjs'),
  loader: { '.db': 'file' },
  external: ['better-sqlite3', 'playwright', 'playwright-core', 'ffaivideo', 'nodemailer', 'imap', 'mailparser'],
  banner: { js: '#!/usr/bin/env node' },
});

console.log(`Built ${join(DIST, 'sword.mjs')} (ready for distribution or Node SEA packaging)`);
