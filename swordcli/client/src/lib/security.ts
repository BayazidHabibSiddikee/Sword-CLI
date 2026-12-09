import { apiFetch } from './api'

export type SecurityScanner = 'semgrep' | 'gitleaks' | 'trivy'

export interface SecurityToolCapability {
  name: string
  purpose: string
  detected: boolean
  version: string | null
  executionAllowed: boolean
  policy: string
  reason: string | null
}

export interface SecurityFinding {
  id?: number
  scan_id?: string
  tool: SecurityScanner
  rule_id: string
  severity: string
  title: string
  file_path: string
  line_start: number | null
  line_end: number | null
  evidence: string
}

export interface SecurityScan {
  id: string
  tool: SecurityScanner
  workdir: string
  status: 'running' | 'succeeded' | 'failed'
  findings_count: number
  error: string | null
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  created_at: string
}

export async function getSecurityTools(): Promise<{ tools: SecurityToolCapability[]; sandbox: string }> {
  const response = await apiFetch<{ data: { tools: SecurityToolCapability[]; sandbox: string } }>('/api/security/tools')
  return response.data
}

export async function listSecurityScans(): Promise<SecurityScan[]> {
  const response = await apiFetch<{ data: { scans: SecurityScan[] } }>('/api/security/scans')
  return response.data.scans
}

export async function getSecurityScan(id: string): Promise<{ scan: SecurityScan; findings: SecurityFinding[] }> {
  const response = await apiFetch<{ data: { scan: SecurityScan; findings: SecurityFinding[] } }>(
    `/api/security/scans/${encodeURIComponent(id)}`,
  )
  return response.data
}

export async function runSecurityScan(body: {
  tool: SecurityScanner
  workdir: string
  approved: true
}): Promise<{ scan: SecurityScan; findings: SecurityFinding[] }> {
  const response = await apiFetch<{ data: { scan: SecurityScan; findings: SecurityFinding[] } }>('/api/security/scans', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  return response.data
}
