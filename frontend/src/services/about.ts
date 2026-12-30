/** Greetings and questions about the AI itself. */
export function isAboutAI(q: string): boolean {
  return /\b(your|ur) name\b|\b(who|what)('?s|\s+is|\s+are|\s+r)\s+(you|u)\b|\b(about|introduce|describe) (yourself|urself)\b|\bcall (you|u)\b|\bwho (made|created|built|trained|developed) (you|u)\b|^\s*are you\b|^\s*(hi+|hello|hey+|namaste)\b[\s\w!.,]{0,12}$/i.test(q)
}
