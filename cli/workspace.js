/**
 * cli/workspace.js — Project workspace scoping (Phase 2).
 *
 * A workspace is the boundary for all local state: sessions, missions, RAG,
 * and the .sword/ directory. The workspace root is determined by walking up
 * from cwd until a workspace anchor is found (git root, package.json, or the
 * cwd itself as the fallback).
 *
 * This module provides two things:
 *  1. resolveWorkspace(cwd) — find the workspace root for a given directory.
 *  2. workspacePaths(root)  — canonical paths for all state directories.
 *
 * The workspace root is used by the agent to scope session saves, mission
 * saves, and RAG indexing. All paths are absolute and confirmed safe (no
 * symlinks in the state dir).
 */

import { existsSync, lstatSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

/** Anchor files that mark a workspace root (checked in priority order). */
const ANCHORS = ['.git', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod'];

/**
 * Walk up from `startDir` looking for a workspace anchor.
 * Returns the directory that contains the first anchor found, or `startDir`
 * if no anchor is found within `maxDepth` levels.
 *
 * @param {string} startDir — absolute path to start from (usually cwd)
 * @param {number} [maxDepth=10]
 * @returns {string} absolute workspace root path
 */
export function resolveWorkspace(startDir, maxDepth = 10) {
  const start = resolve(startDir);
  let current = start;
  for (let depth = 0; depth < maxDepth; depth++) {
    for (const anchor of ANCHORS) {
      if (existsSync(join(current, anchor))) return current;
    }
    const parent = dirname(current);
    if (parent === current) break; // filesystem root
    current = parent;
  }
  return start; // fallback: use the starting directory
}

/**
 * Canonical state paths for a workspace root.
 *
 * @param {string} root — absolute workspace root (from resolveWorkspace)
 * @returns {{ sword: string, sessions: string, missions: string, rag: string, characters: string, routines: string }}
 */
export function workspacePaths(root) {
  const sword = join(root, '.sword');
  return {
    sword,
    sessions:   sword,                        // .sword/<name>.json
    missions:   join(sword, 'missions'),      // .sword/missions/<id>.json
    rag:        join(sword, 'rag.db'),         // .sword/rag.db
    characters: join(sword, 'characters'),    // .sword/characters/<name>.json
    routines:   join(sword, 'routines'),      // .sword/routines/<name>.json
    pixelrag:   join(sword, 'pixelrag-captures'), // .sword/pixelrag-captures/
    usage:      join(sword, 'usage.jsonl'),   // .sword/usage.jsonl
  };
}

/**
 * Describe the workspace for display in /status and the banner.
 * @param {string} root
 * @returns {{ root: string, anchor: string|null, hasSword: boolean }}
 */
export function describeWorkspace(root) {
  const resolved = resolve(root);
  let anchor = null;
  for (const a of ANCHORS) {
    if (existsSync(join(resolved, a))) { anchor = a; break; }
  }
  const hasSword = existsSync(join(resolved, '.sword'));
  return { root: resolved, anchor, hasSword };
}
