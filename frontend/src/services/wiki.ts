import { isAboutAI } from './runtime'
import { solveSum } from './sums'

export interface Source { title: string; url: string; text: string }
export interface Page extends Source { person: boolean }

const SKIP = new Set('a an the is are was were be been do does did what whats who whos when where why how which can could would should tell me about of in on at to for and or explain describe please i my your you it its bro give show write make one some short sentence poem story list many much'.split(' '))
export const keywords = (q: string) => q.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w && !SKIP.has(w.toLowerCase())).slice(0, 10)

/** Questions with nothing to look up: sums, greetings and questions about the AI. */
export const hasTopic = (q: string) => solveSum(q) === null && !isAboutAI(q) && keywords(q).length > 0
/** Asks for a fact, rather than for something to be written or translated. */
export const isFactual = (q: string) => hasTopic(q) && !/^\s*(please\s+)?(can you\s+)?(write|translate|make|create|compose|imagine|rewrite|summari[sz]e|give me)\b/i.test(q)

/** The best matching Wikipedia introduction, or null when the match looks unrelated. */
export async function lookUp(question: string): Promise<Page | null> {
  const words = keywords(question)
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: words.join(' '), gsrlimit: '1', redirects: '1',
    prop: 'extracts|info|categories', explaintext: '1', inprop: 'url', clcategories: 'Category:Living people',
  })
  const r = await fetch(`https://en.wikipedia.org/w/api.php?${q}`, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw new Error(String(r.status))
  const page = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, { title: string; fullurl: string; extract?: string; categories?: unknown[] }>)[0]
  const text = page?.extract ? passage(page.extract, question) : ''
  if (!text || !related(words, `${page.title} ${page.extract}`)) return null
  return { title: page.title, url: page.fullurl, text, person: !!page.categories?.length || /^[^.]{0,120}\((born|c\. \d|\d[^)]*\d{4})/.test(text) || /^\s*who\b/i.test(question) }
}
export function related(words: string[], text: string): boolean {
  const t = text.toLowerCase()
  return words.filter((w) => t.includes(w.toLowerCase().replace(/s$/, ''))).length >= Math.ceil(words.length / 2)
}
const CUES: [RegExp, RegExp][] = [
  [/\b(when|year|date|old|age|born|die[ds]?)\b/i, /\b(1\d{3}|20\d{2})\b/],
  [/\b(how (many|much|tall|big|long|high|far)|population|height|cost)\b/i, /\d/],
  [/\bwhy|cause|reason\b/i, /\b(because|due to|caused?|result|reason)\b/i],
  [/\bwhere\b/i, /\b(in|near|located|city|state|country)\b/i],
]
/** The opening sentence, plus the sentences that best match the question, in their original order. */
export function passage(article: string, question: string, max = 460): string {
  const body = article.split(/\n=+ (See also|References|External links|Notes|Further reading)/)[0].replace(/^=+.*=+$/gm, '').replace(/\s+/g, ' ').trim()
  const all = (body.match(/.+?[.!?](?=\s+[\p{Lu}\d"]|$)/gu) ?? [body]).map((s) => s.trim()).slice(0, 400)
  // Join pieces split after an initial or a short abbreviation.
  const list = all.reduce<string[]>((a, s) => { if (a.length && /(\b\p{Lu}|\b(Dr|Mr|Mrs|Ms|St|No|vs|c|approx|Shri))\.$/u.test(a[a.length - 1])) a[a.length - 1] += ` ${s}`; else a.push(s); return a }, [])
  const words = keywords(question).map((w) => w.toLowerCase().replace(/(ing|es|s)$/, ''))
  const cues = CUES.filter(([q]) => q.test(question)).map(([, s]) => s)
  const score = (s: string, i: number) => {
    const t = s.toLowerCase()
    return words.filter((w) => t.includes(w)).length + cues.filter((c) => c.test(s)).length + 1.2 / (1 + i / 4)
  }
  const picked = new Set([0])
  let size = list[0].length
  for (const { i, s } of list.map((s, i) => ({ s, i, v: score(s, i) })).slice(1).sort((a, b) => b.v - a.v)) {
    if (picked.size >= 4) break
    if (s.length < 25 || size + s.length > max) continue
    picked.add(i); size += s.length + 1
  }
  return trim([...picked].sort((a, b) => a - b).map((i) => list[i]).join(' '), max)
}
/** Cuts at the end of a sentence where possible. */
export function trim(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = cut.lastIndexOf('. ')
  return end > max * 0.4 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…'
}
