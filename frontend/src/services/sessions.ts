const KEY = 'ai-x-ray.sessions'
export interface Session { question: string; at: number }

/** Questions stay in this browser. Storage can be blocked or full, so failures are harmless. */
export function loadSessions(): Session[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v)
      ? v.filter((x): x is Session => typeof x?.question === 'string' && typeof x?.at === 'number').slice(0, 12)
      : []
  } catch { return [] }
}
export function saveSessions(s: Session[]) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* kept in memory only */ }
}
