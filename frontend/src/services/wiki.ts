export interface Source { title: string; url: string; text: string }

const SKIP = new Set('a an the is are was were be been do does did what whats who whos when where why how which can could would should tell me about of in on at to for and or explain describe please i my your you it its'.split(' '))

/** Finds one Wikipedia introduction. Only called when the visitor turned this on. */
export async function lookUp(question: string): Promise<Source | null> {
  const words = question.replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w && !SKIP.has(w.toLowerCase())).slice(0, 10)
  if (!words.length) return null
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: words.join(' '), gsrlimit: '1',
    prop: 'extracts|info', exintro: '1', explaintext: '1', inprop: 'url',
  })
  const r = await fetch(`https://en.wikipedia.org/w/api.php?${q}`, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(String(r.status))
  const page = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, { title: string; fullurl: string; extract?: string }>)[0]
  const text = page?.extract?.replace(/\s+/g, ' ').trim()
  return text ? { title: page.title, url: page.fullurl, text: trim(text, 420) } : null
}
/** Cuts at the end of a sentence where possible. */
export function trim(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = cut.lastIndexOf('. ')
  return end > max * 0.4 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…'
}
