#!/usr/bin/env node
/**
 * index-skills-rag.js — Index ~/.agents/skills/* and project docs into Sword-CLI's Hybrid RAG (rag.db).
 *
 * Usage:
 *   node scripts/index-skills-rag.js
 *   node scripts/index-skills-rag.js --query "KiCad DRC clearance"
 */

import { readdirSync, readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { homedir } from 'os';
import { fileURLToPath } from 'url';
import { RagEngine } from '../cli/brain/rag.js';
import { ragDatabasePath } from '../cli/brain/rag-path.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const DB_PATH = ragDatabasePath();
const SKILLS_DIR = join(homedir(), '.agents', 'skills');

function collectDocuments() {
  const docs = [];

  // 1. Index all ~/.agents/skills/*/SKILL.md
  if (existsSync(SKILLS_DIR)) {
    for (const entry of readdirSync(SKILLS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillPath = join(SKILLS_DIR, entry.name, 'SKILL.md');
      if (!existsSync(skillPath)) continue;
      const content = readFileSync(skillPath, 'utf8');
      docs.push({
        id: `skill:${entry.name}`,
        title: `Skill: ${entry.name}`,
        content,
        category: 'skill',
      });
    }
  }

  // 2. Index core project documentation
  for (const docName of ['README.md', 'PROJECT.md', 'CONTRIBUTING.md']) {
    const docPath = join(ROOT, docName);
    if (!existsSync(docPath)) continue;
    docs.push({
      id: `doc:${docName}`,
      title: `Project Doc: ${docName}`,
      content: readFileSync(docPath, 'utf8'),
      category: 'doc',
    });
  }

  return docs;
}

const args = process.argv.slice(2);
const queryIdx = args.indexOf('--query');
const rag = new RagEngine(DB_PATH);

if (queryIdx !== -1 && args[queryIdx + 1]) {
  const q = args[queryIdx + 1];
  const results = rag.search(q, 5);
  console.log(JSON.stringify(results, null, 2));
} else {
  const docs = collectDocuments();
  let indexed = 0;
  for (const doc of docs) {
    rag.insertKnowledge(doc.category, doc.title, doc.content, doc.id);
    indexed++;
  }
  console.log(`Indexed ${indexed} skills & documents into ${DB_PATH}`);
}
