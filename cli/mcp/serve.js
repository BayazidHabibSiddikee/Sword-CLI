#!/usr/bin/env node
/**
 * serve.js — Standalone stdio MCP Server for Sword-CLI.
 * Exposes Sword-CLI's Hybrid RAG (rag.db) and Skills (~/.agents/skills) over MCP.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { homedir } from 'os';
import { RagEngine } from '../brain/rag.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const DB_PATH = join(__dirname, '..', 'brain', 'rag.db');
const SKILLS_DIR = join(homedir(), '.agents', 'skills');

export async function startMcpServer() {
  const server = new Server(
    { name: 'sword-cli', version: '1.0.0' },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: 'rag_search',
        description: 'Search Sword-CLI Hybrid RAG (BM25 + FTS5 + TF-IDF) across indexed skills and project docs.',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Search query' },
            topK: { type: 'number', description: 'Number of results (default 5)' },
          },
          required: ['query'],
        },
      },
      {
        name: 'list_skills',
        description: 'List all available local skills in ~/.agents/skills.',
        inputSchema: { type: 'object', properties: {} },
      },
      {
        name: 'load_skill',
        description: 'Load the full SKILL.md instructions for a named skill.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Skill directory name' },
          },
          required: ['name'],
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;

    if (name === 'rag_search') {
      const rag = new RagEngine(DB_PATH);
      const results = rag.search(String(args.query || ''), Number(args.topK || 5));
      return { content: [{ type: 'text', text: JSON.stringify(results, null, 2) }] };
    }

    if (name === 'list_skills') {
      const skills = existsSync(SKILLS_DIR)
        ? readdirSync(SKILLS_DIR, { withFileTypes: true })
            .filter(d => d.isDirectory() && existsSync(join(SKILLS_DIR, d.name, 'SKILL.md')))
            .map(d => d.name)
        : [];
      return { content: [{ type: 'text', text: JSON.stringify(skills, null, 2) }] };
    }

    if (name === 'load_skill') {
      const skillName = String(args.name || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const skillPath = join(SKILLS_DIR, skillName, 'SKILL.md');
      if (!existsSync(skillPath)) {
        return { content: [{ type: 'text', text: `Skill not found: ${skillName}` }], isError: true };
      }
      return { content: [{ type: 'text', text: readFileSync(skillPath, 'utf8') }] };
    }

    return { content: [{ type: 'text', text: `Unknown tool: ${name}` }], isError: true };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startMcpServer().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
