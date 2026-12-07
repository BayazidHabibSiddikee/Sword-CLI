const busySessions = new Set<string>();

export function isAgentSessionBusy(id: string): boolean {
  return busySessions.has(id);
}

export function lockAgentSession(id: string): boolean {
  if (busySessions.has(id)) return false;
  busySessions.add(id);
  return true;
}

export function unlockAgentSession(id: string): void {
  busySessions.delete(id);
}
