// Ambient type declaration for better-sqlite3-multiple-ciphers.
// The package ships types at index.d.ts but its package.json "exports" map
// hides them from bundler-mode moduleResolution. This shim re-exports the
// compatible better-sqlite3 types so TypeScript can typecheck db/index.ts.
declare module 'better-sqlite3-multiple-ciphers' {
  export { default } from 'better-sqlite3';
  export * from 'better-sqlite3';
}
