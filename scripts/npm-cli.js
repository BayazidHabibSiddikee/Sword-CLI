import { existsSync } from 'node:fs';

/** Invoke npm through its JavaScript entry point when running under npm.
 * Windows exposes npm as a .cmd shim, which cannot be spawned directly without
 * a shell. Using npm_execpath preserves argument boundaries and avoids a shell.
 */
export function npmInvocation(args) {
  const npmCli = process.env.npm_execpath;
  if (npmCli && existsSync(npmCli)) {
    return { command: process.execPath, args: [npmCli, ...args] };
  }
  if (process.platform === 'win32') {
    throw new Error('Cannot locate npm-cli.js. Run this command through npm so npm_execpath is available.');
  }
  return { command: 'npm', args };
}
