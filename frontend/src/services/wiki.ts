import { isAboutAI } from './runtime'

export interface Source { title: string; url: string; text: string }
export interface Page extends Source { person: boolean }

const SKIP = new Set('a an the is are was were be been do does did what whats who whos when where why how which can could would should tell me about of in on at to for and or explain describe please i my your you it its bro give show write make one some short sentence poem story list many much'.split(' '))
export const keywords = (q: string) => q.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w && !SKIP.has(w.toLowerCase())).slice(0, 10)

const SUM = /^[\s\d+\-*/x×÷().=^%?]*(what('?s| is)|calculate|solve)?[\s\d+\-*/x×÷().=^%?]+$/i
/** Questions with nothing to look up: sums, greetings and questions about the AI. */
export const hasTopic = (q: string) => !SUM.test(q) && !isAboutAI(q) && keywords(q).length > 0
/** Asks for a fact, rather than for something to be written or translated. */
export const isFactual = (q: string) => hasTopic(q) && !/^\s*(please\s+)?(can you\s+)?(write|translate|make|create|compose|imagine|rewrite|summari[sz]e|give me)\b/i.test(q)

/** The best matching Wikipedia introduction, or null when the match looks unrelated. */
export async function lookUp(question: string): Promise<Page | null> {
  const words = keywords(question)
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: words.join(' '), gsrlimit: '1', redirects: '1',
    prop: 'extracts|info|categories', exintro: '1', explaintext: '1', inprop: 'url', clcategories: 'Category:Living people',
  })
  const r = await fetch(`https://en.wikipedia.org/w/api.php?${q}`, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(String(r.status))
  const page = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, { title: string; fullurl: string; extract?: string; categories?: unknown[] }>)[0]
  const text = page?.extract?.replace(/\s+/g, ' ').trim()
  if (!text || !related(words, `${page.title} ${text}`)) return null
  return { title: page.title, url: page.fullurl, text: trim(text, 420), person: !!page.categories?.length || /^[^.]{0,120}\((born|c\. \d|\d[^)]*\d{4})/.test(text) || /^\s*who\b/i.test(question) }
}
export function related(words: string[], text: string): boolean {
  const t = text.toLowerCase()
  return words.filter((w) => t.includes(w.toLowerCase().replace(/s$/, ''))).length >= Math.ceil(words.length / 2)
}
/** Cuts at the end of a sentence where possible. */
export function trim(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = cut.lastIndexOf('. ')
  return end > max * 0.4 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…'
}
