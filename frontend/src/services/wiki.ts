import { isAboutAI } from './about'
import { solveSum } from './sums'

export interface Source {
  title: string; url: string; site: 'Wikipedia' | 'Wikidata' | 'Wiktionary' | 'Open-Meteo'
  /** What the model reads. */
  text: string
  /** The sentence or value shown as the main answer. */
  best: string
  /** A single value from a database, shown as it is. */
  exact?: boolean
}
/** `sure` is false when no sentence clearly answers the question. Then the page only supplies pictures. */
export interface Page extends Source { person: boolean; sure: boolean }

const SKIP = new Set('a an the is are was were be been do does did what whats who whos when where why how which can could would should tell me about of in on at to for and or explain describe please i my your you it its bro give show write make one some short sentence poem story list many much get got form forms formed work works happen happens occur occurs'.split(' '))
export const keywords = (q: string) => q.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w && !SKIP.has(w.toLowerCase())).slice(0, 10)

/** Questions with nothing to look up: sums, greetings and questions about the AI. */
export const hasTopic = (q: string) => solveSum(q) === null && !isAboutAI(q) && keywords(q).length > 0
/** Asks for a fact, rather than for something to be written or translated. */
export const isFactual = (q: string) => hasTopic(q) && !/^\s*(please\s+)?(can you\s+)?(write|translate|make|create|compose|imagine|rewrite|summari[sz]e|give me)\b/i.test(q)

type Hit = { index: number; title: string; fullurl: string; extract?: string; categories?: unknown[]; pageprops?: { disambiguation?: string } }
const query = async (params: Record<string, string>) => {
  const url = `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', origin: '*', redirects: '1', explaintext: '1', ...params })}`
  const go = () => fetch(url, { signal: AbortSignal.timeout(7000) })
  const r = await go().catch(go)
  if (!r.ok) throw new Error(String(r.status))
  return Object.values(((await r.json()).query?.pages ?? {}) as Record<string, Hit>)
}
const stem = (w: string) => w.toLowerCase().replace(/(?<=\w{4})ing$|(?<=(s|x|ch|sh))es$|(?<=\w{2}[^s])s$/, '')
/** Matches from the start of a word, so "bon" is not found in "carbon". */
const contains = (text: string, w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu').test(text)
/** How well a page fits: its title and introduction should cover the question, and say the kind of thing asked for. */
export function fit(question: string, hit: { index: number; title: string; extract?: string }): number {
  const words = keywords(question).map(stem)
  const title = hit.title.toLowerCase()
  const intro = (hit.extract ?? '').toLowerCase()
  const cover = (t: string) => words.filter((w) => contains(t, w)).length / Math.max(1, words.length)
  const asksProcess = /\b(why|how (do|does|did|is|are|can))\b/i.test(question)
  const cue = asksProcess && /\b(process|because|due to|caused?|result of|reason|by which|scatter)/.test(intro) ? 0.7 : 0
  // For "why" and "how", a page merely named after the words is usually about the thing, not the explanation.
  return cover(`${title} ${intro}`) * 2 + cover(title) * (asksProcess ? 0.2 : 1.2) + (asksProcess ? 0 : title === words.join(' ') ? 0.5 : 0) + cue + 0.6 / hit.index - (/^(list|index|outline) of|disambiguation|\((film|song|album|band|tv series|novel|video game)/.test(title) ? 1 : 0)
}
/**
 * The best matching page, or null when nothing looks related. Sentences from several pages compete,
 * because the page named after the topic often is not the one that answers the question.
 */
export async function lookUp(question: string): Promise<Page | null> {
  const words = keywords(question)
  const hits = (await query({ generator: 'search', gsrsearch: /\b(why|how)\b/i.test(question) ? question.replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ') : words.join(' '), gsrlimit: '8', prop: 'extracts|info|categories|pageprops', exintro: '1', exlimit: '8', inprop: 'url', clcategories: 'Category:Living people', cllimit: '20', ppprop: 'disambiguation' }))
    .filter((h) => h.extract && h.pageprops?.disambiguation === undefined && !/^(lists?|index|outline|timeline) of|controversy|express$|fiction/i.test(h.title) && related(words, `${h.title} ${h.extract}`))
    .sort((a, b) => fit(question, b) - fit(question, a))
  if (!hits.length) return null
  const simple = isSimple(question, hits[0].title)
  let hit = hits[0]
  let article = hit.extract!
  if (!simple) {
    const full = (await query({ titles: hit.title, prop: 'extracts' }).catch(() => []))[0]?.extract
    const options = hits.slice(0, 6).map((h, rank) => ({ h, article: rank === 0 && full ? full : h.extract!, rank }))
      .map((o) => ({ ...o, v: passage(o.article, question, o.h.title).score - o.rank * 0.4 }))
    ;({ h: hit, article } = options.sort((a, b) => b.v - a.v)[0])
  }
  const { text, best, sure } = passage(article, question, hit.title)
  const intro = hit.extract!.replace(/\s+/g, ' ').trim()
  return { title: hit.title, url: hit.fullurl, site: 'Wikipedia', text, best, sure, person: !!hit.categories?.length || /^[^.]{0,120}\((born|c\. \d|\d[^)]*\d{4})/.test(intro) || /^\s*who\b/i.test(question) }
}
export function related(words: string[], text: string): boolean {
  const t = text.toLowerCase()
  return words.filter((w) => contains(t, stem(w))).length >= Math.ceil(words.length / 2)
}
/** What an answering sentence should contain, by kind of question. */
const CUES: [RegExp, RegExp][] = [
  [/\b(when|which year|what (year|date))\b/i, /\b(1\d{3}|20\d{2})\b/],
  [/\bhow (many|much|tall|big|long|high|far|fast|deep|heavy)\b|\b(speed|distance|height|length|weight|cost|temperature|population) of\b/i, /\d/],
  [/\bwhy\b|\bcauses?\b|\bhow (do|does|did|is|are|can|to)\b/i, /\b(because|due to|caused? by|causes?|results? (from|of|in)|reason|by (means|\w+ing)|process|occurs? when|formed (by|when))\b/i],
  [/\bwhere\b/i, /\b(in|near|located|situated)\b/i],
  [/\bwho (won|win)\b|\bwinner\b/i, /\b(won|defeat(ed|ing)|beat(ing)?|champions?|winners?|victory)\b/i],
  [/\bwho (invented|discovered|created|founded|made|built)\b/i, /\bby\b[^,.;]*\p{Lu}\p{L}+ \p{Lu}\p{L}+|\bcredited (with|as)|\p{Lu}\p{L}+ (first )?(invented|discovered|founded|created|built|patented|made)\b/u],
]
const cuesFor = (q: string) => CUES.filter(([ask]) => ask.test(q)).map(([, s]) => s)
/** "Who is X" and "what is X" are answered by the first sentence of the page about X. */
export const isSimple = (q: string, title: string) => /^\s*(who|what)('?s| is| are| was| were)\s/i.test(q) && !cuesFor(q).length && keywords(q).every((w) => title.toLowerCase().includes(stem(w)))

export function sentences(article: string): string[] {
  const body = article.split(/\n=+ (See also|References|External links|Notes|Further reading)/)[0].replace(/^=+.*=+$/gm, '').replace(/\s+/g, ' ').trim()
  const all = (body.match(/.+?[.!?](?=\s+[\p{Lu}\d"]|$)/gu) ?? [body]).map((s) => s.trim()).slice(0, 400)
  // Join pieces split after an initial or a short abbreviation.
  return all.reduce<string[]>((a, s) => { if (a.length && /(\b\p{Lu}|\b(Dr|Mr|Mrs|Ms|St|No|vs|c|approx|lit|Shri))\.$/u.test(a[a.length - 1])) a[a.length - 1] += ` ${s}`; else a.push(s); return a }, [])
}
/** What the model reads (the opening sentence plus the best matching ones, in order) and the single best sentence. */
export function passage(article: string, question: string, title = '', max = 460): { text: string; best: string; score: number; sure: boolean } {
  const list = sentences(article)
  const words = keywords(question).map(stem)
  const cues = cuesFor(question)
  const name = title.toLowerCase()
  const process = /\bhow (do|does|did)\b/i.test(question)
  // "largest planet" must appear as asked, so "largest terrestrial planet" does not pass.
  const phrase = question.toLowerCase().match(/\b\w{3,}est \p{L}+/u)?.[0]
  const counted = question.match(/\bhow many (\w+)/i)?.[1]
  const rate = (s: string, i: number) => {
    const t = s.toLowerCase()
    // Words in the page title count in part, since sentences often leave the subject out.
    const cover = words.reduce((a, w) => a + (contains(t, w) ? 1 : contains(name, w) ? 0.75 : 0), 0) / Math.max(1, words.length)
    const cue = cues.length ? cues.filter((c) => c.test(s)).length / cues.length : 0
    const count = counted && new RegExp(`\\b(\\d[\\d,]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\s+(\\w+\\s+){0,2}${stem(counted)}(s|es)?\\b`, 'i').test(s) ? 1.5 : 0
    return { s, i, cue, cover, v: cover * 3 + cue * 1.6 + count + 1 / (1 + i / 4) - (s.length > 360 ? 1 : 0) - (/\b(whether|allegedly|disputed|fictional|novel|story)\b/i.test(s) ? 1.5 : 0)
      // "Second largest" does not answer "largest", and a full date beats a year.
      - (/\w+est\b|\bmost\b/i.test(question) && !/\bsecond|third\b/i.test(question) && /\b(second|third|fourth|fifth)[ -](\w+est|most)\b/i.test(s) ? 2 : 0)
      + (phrase && contains(t, phrase) ? 1.5 : 0)
      + (/\bwhen\b/i.test(question) && /\b\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/.test(s) ? 1 : 0), count }
  }
  const ranked = list.map(rate).filter((x) => x.i === 0 || x.s.length >= 15).sort((a, b) => b.v - a.v)
  const top = isSimple(question, title) ? rate(list[0], 0) : ranked[0]
  const picked = new Set([0, top.i])
  let size = [...picked].reduce((a, i) => a + list[i].length, 0)
  for (const { i, s } of ranked) {
    if (picked.size >= 4) break
    if (picked.has(i) || size + s.length > max) continue
    picked.add(i); size += s.length + 1
  }
  const best = trim(top.s, 360)
  // The chosen sentence must reach the model even when the opening one is long.
  const joined = [...picked].sort((a, b) => a - b).map((i) => list[i]).join(' ')
  return { text: joined.length <= max + 200 ? joined : trim(best, max), best, score: top.v, sure: isSimple(question, title) || ((!phrase || contains(top.s, phrase)) && (counted ? top.count > 0 && top.cover >= 0.5
    // Articles discuss many people around an invention, so a sentence alone is not proof.
    : !/\bwho (first )?(invented|discovered)\b/i.test(question) && top.cover >= (process ? 0.95 : 0.7) && (!cues.length || top.cue > 0))) }
}
/** Cuts at the end of a sentence where possible. */
export function trim(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const end = cut.lastIndexOf('. ')
  return end > max * 0.4 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(' ')) + '…'
}
