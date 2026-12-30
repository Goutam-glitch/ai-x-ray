/** Turns "how old is he?" into a full question using the last topic. Returns null when nothing refers back. */
export function resolve(question: string, topic: string | null): string | null {
  if (!topic || /\b(is it (raining|hot|cold)|time is it|it('s| is) raining|does it take)\b/i.test(question)) return null
  if (/\b[A-Z][a-z]{2,}/.test(question.replace(/^\s*\S+/, ''))) return null
  const full = question
    .replace(/\b(his|its|their)\b/gi, `${topic}'s`).replace(/\bher\b(?=\s+[a-z])/gi, `${topic}'s`)
    .replace(/\b(he|she|him|her|they|them|it)\b/gi, topic)
  return full === question ? null : full
}
