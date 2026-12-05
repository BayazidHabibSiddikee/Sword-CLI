import { Router } from 'express'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

const router = Router()

function getMcpPath() {
  return join(process.cwd(), '.sword', 'mcp.json')
}

function readMcpConfig(): { mcpServers: Record<string, { command: string; args?: string[] }> } {
  const p = getMcpPath()
  if (!existsSync(p)) return { mcpServers: {} }
  try {
    const data = JSON.parse(readFileSync(p, 'utf8'))
    return { mcpServers: data?.mcpServers ?? {} }
  } catch {
    return { mcpServers: {} }
  }
}

function writeMcpConfig(cfg: { mcpServers: Record<string, { command: string; args?: string[] }> }) {
  const p = getMcpPath()
  mkdirSync(join(process.cwd(), '.sword'), { recursive: true })
  writeFileSync(p, JSON.stringify(cfg, null, 2) + '\n', 'utf8')
}

router.get('/', (_req, res) => {
  const cfg = readMcpConfig()
  const servers = Object.entries(cfg.mcpServers).map(([name, s]) => ({
    name,
    command: s.command,
    args: s.args ?? [],
  }))
  res.json({ servers })
})

router.post('/', (req, res) => {
  const { name, command, args } = req.body ?? {}
  if (!name || !command) {
    return res.status(400).json({ error: 'name and command are required' })
  }
  const cleanName = String(name).trim().replace(/[^a-zA-Z0-9_-]/g, '')
  if (!cleanName) return res.status(400).json({ error: 'invalid server name' })
  const cfg = readMcpConfig()
  const parsedArgs = Array.isArray(args)
    ? args.map(String)
    : typeof args === 'string' && args.trim()
      ? args.trim().split(/\s+/)
      : []
  cfg.mcpServers[cleanName] = { command: String(command).trim(), args: parsedArgs }
  writeMcpConfig(cfg)
  res.json({ ok: true, name: cleanName })
})

router.delete('/:name', (req, res) => {
  const cfg = readMcpConfig()
  delete cfg.mcpServers[req.params.name]
  writeMcpConfig(cfg)
  res.json({ ok: true })
})

export default router
