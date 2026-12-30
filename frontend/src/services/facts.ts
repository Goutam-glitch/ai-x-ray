import type { Source } from './wiki'

/** Exact answers from open databases. The value is shown as it is, never rewritten by the model. */
export interface Fact { source: Source; topic: string | null }
const get = async (url: string, params: Record<string, string>) => {
  const r = await fetch(`${url}?${new URLSearchParams(params)}`, { signal: AbortSignal.timeout(8000) })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

// ---------- word meanings
export function wordAsked(q: string): string | null {
  const m = q.match(/\bwhat does (?:the word )?["'“]?([a-z-]+)["'”]? mean/i) ?? q.match(/\b(?:meaning|definition) of (?:the word )?["'“]?([a-z-]+)["'”]?\s*\??$/i) ?? q.match(/^\s*define ["'“]?([a-z-]+)["'”]?\s*\??$/i) ?? q.match(/^\s*([a-z-]+) meaning\s*\??$/i)
  return m ? m[1].toLowerCase() : null
}
async function meaning(word: string): Promise<Fact | null> {
  const j = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`, {})
  const list = (j ?? []).flatMap((e: { meanings: { partOfSpeech: string; definitions: { definition: string }[] }[] }) => e.meanings) as { partOfSpeech: string; definitions: { definition: string }[] }[]
  if (!list.length) return null
  const lines = list.slice(0, 2).flatMap((m) => m.definitions.slice(0, list.length > 1 ? 1 : 2).map((d) => `(${m.partOfSpeech}) ${d.definition}`))
  const best = `${word}: ${lines.join(' ')}`
  return { topic: null, source: { title: word, url: j[0].sourceUrls?.[0] ?? `https://en.wiktionary.org/wiki/${word}`, site: 'Wiktionary', text: best, best, exact: true } }
}

// ---------- weather
const SKY: Record<number, string> = { 0: 'clear sky', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'light showers', 81: 'showers', 82: 'violent showers', 95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with heavy hail' }
/** The place in a weather question. '' means weather was asked about without a place. */
export function placeAsked(q: string): string | null {
  if (!/\b(weather|temperature|raining|how (hot|cold))\b/i.test(q) || /\b(temperature|weather) (of|on) (the )?(sun|moon|mars|venus|boiling|earth|space)\b|climate|record|highest|average|boil|melt|body/i.test(q)) return null
  const strip = (s: string) => s.replace(/\b(right now|now|today|currently|tomorrow|please|bro|like)\b/gi, '').replace(/[^\p{L}\p{M}\s-]/gu, '').replace(/\s+/g, ' ').trim()
  const m = q.match(/\b(?:in|at|of|for)\s+(.+)$/i)
  return strip(m ? m[1] : q.replace(/\b(what('?s| is)|the|weather|temperature|is it|how|hot|cold|raining|is|tell me|report)\b/gi, ''))
}
async function weather(place: string): Promise<Fact | null> {
  if (!place) return null
  const p = (await get('https://geocoding-api.open-meteo.com/v1/search', { name: place, count: '1', language: 'en' }))?.results?.[0]
  if (!p) return null
  const w = (await get('https://api.open-meteo.com/v1/forecast', { latitude: String(p.latitude), longitude: String(p.longitude), timezone: 'auto', current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m' }))?.current
  if (!w) return null
  const where = [p.name, p.admin1, p.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', ')
  const best = `It is ${Math.round(w.temperature_2m)}°C with ${SKY[w.weather_code] ?? 'mixed weather'} in ${where}. Humidity is ${w.relative_humidity_2m}% and wind is ${Math.round(w.wind_speed_10m)} km/h (${w.time.slice(11)} local time).`
  return { topic: p.name, source: { title: `Weather for ${p.name}`, url: 'https://open-meteo.com/', site: 'Open-Meteo', text: best, best, exact: true } }
}

// ---------- single facts from Wikidata
type Kind = 'number' | 'date' | 'age' | 'item' | 'items'
interface Ask { of: string; props: string[]; kind: Kind; say: (name: string, value: string) => string }
const PATTERNS: [RegExp, Omit<Ask, 'of'>][] = [
  [/\bpopulation (?:of|in) (.+)|how many people (?:live )?in (.+)|^(.+?)(?:'s)? population$/i, { props: ['P1082'], kind: 'number', say: (n, v) => `The population of ${n} is ${v}.` }],
  [/\bcapital(?: city)? of (.+)|^(.+?)(?:'s)? capital(?: city)?$/i, { props: ['P36'], kind: 'item', say: (n, v) => `The capital of ${n} is ${v}.` }],
  [/\bcurrency (?:of|in) (.+)/i, { props: ['P38'], kind: 'item', say: (n, v) => `The currency of ${n} is the ${v}.` }],
  [/\bprime minister of (.+)|\bchief minister of (.+)/i, { props: ['P6'], kind: 'item', say: (n, v) => `${v} leads the government of ${n}.` }],
  [/\bpresident of (.+)/i, { props: ['P35'], kind: 'item', say: (n, v) => `The head of state of ${n} is ${v}.` }],
  [/\bceo of (.+)/i, { props: ['P169'], kind: 'item', say: (n, v) => `The chief executive of ${n} is ${v}.` }],
  [/\bwho (?:wrote|is the author of) (.+)|\bauthor of (.+)/i, { props: ['P50'], kind: 'item', say: (n, v) => `${n} was written by ${v}.` }],
  [/\bwho (?:first )?(?:invented|discovered) (.+)|\b(?:inventor|discoverer) of (.+)/i, { props: ['P61'], kind: 'items', say: (n, v) => `${n}: credited to ${v}.` }],
  [/\bwho (?:founded|started|created) (.+)|\bfounders? of (.+)/i, { props: ['P112'], kind: 'items', say: (n, v) => `${n} was founded by ${v}.` }],
  [/\bhow (?:tall|high) is (.+)|\bheight of (.+)/i, { props: ['P2048', 'P2044'], kind: 'number', say: (n, v) => `${n} is ${v} high.` }],
  [/\barea of (.+)/i, { props: ['P2046'], kind: 'number', say: (n, v) => `The area of ${n} is ${v}.` }],
  [/\bhow old is (.+)|\bage of (.+)|^(.+?)(?:'s)? age$/i, { props: ['P569'], kind: 'age', say: (n, v) => `${n} is ${v}.` }],
  [/\bwhen was (.+) born|\b(?:date of birth|birthday|birth date) of (.+)|^(.+?)(?:'s)? (?:birthday|date of birth)$/i, { props: ['P569'], kind: 'date', say: (n, v) => `${n} was born on ${v}.` }],
  [/\bwhen did (.+) die\b/i, { props: ['P570'], kind: 'date', say: (n, v) => `${n} died on ${v}.` }],
  [/\bwhen was (.+) (?:founded|established|built|created|started)/i, { props: ['P571'], kind: 'date', say: (n, v) => `${n} dates from ${v}.` }],
]
export function factAsked(question: string): Ask | null {
  const q = question.trim().replace(/[?.!\s]+$/, '').replace(/\b(bro|please|now|currently|today)\b/gi, '').replace(/^\s*(what('?s| is| are)|tell me)\s+(the\s+)?/i, '').replace(/\s+/g, ' ').trim()
  for (const [re, ask] of PATTERNS) {
    const m = question.replace(/[?.!\s]+$/, '').match(re) ?? q.match(re)
    const of = m?.slice(1).find(Boolean)?.replace(/^(the|a)\s+/i, '').replace(/\b(bro|please|now|currently|today|in the world)\b/gi, '').trim()
    if (of && of.split(' ').length <= 6) return { of, ...ask }
  }
  return null
}
const UNITS: Record<string, string> = { Q11573: ' metres', Q828224: ' km', Q174728: ' cm', Q712226: ' km²', Q25343: ' m²', Q3710: ' feet', Q199: '' }
interface Claim { rank: string; mainsnak: { datavalue?: { value: any } }; qualifiers?: Record<string, { datavalue?: { value: any } }[]> }
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export function readDate(v: { time: string; precision: number }): string | null {
  const m = v.time.match(/^\+(\d{4})-(\d\d)-(\d\d)/)
  if (!m || v.precision < 9) return null
  return v.precision === 9 || m[2] === '00' ? m[1] : v.precision === 10 || m[3] === '00' ? `${MONTHS[+m[2] - 1]} ${m[1]}` : `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`
}
/** The one value to trust: preferred if marked, still valid, and the newest. null when the record is ambiguous. */
export function pickClaim(claims: Claim[], many: boolean): Claim | null {
  const ok = claims.filter((c) => c.rank !== 'deprecated' && c.mainsnak.datavalue && !c.qualifiers?.P582)
  const top = ok.some((c) => c.rank === 'preferred') ? ok.filter((c) => c.rank === 'preferred') : ok
  const when = (c: Claim) => c.qualifiers?.P585?.[0]?.datavalue?.value?.time ?? ''
  const dated = [...top].sort((a, b) => when(b).localeCompare(when(a)))
  return !dated.length || (dated.length > 1 && !(many && when(dated[0]))) ? null : dated[0]
}
async function wikidata(ask: Ask, today = new Date()): Promise<Fact | null> {
  const j = await get('https://en.wikipedia.org/w/api.php', { origin: '*', format: 'json', action: 'query', redirects: '1', generator: 'search', gsrsearch: ask.of, gsrlimit: '1', prop: 'pageprops', ppprop: 'wikibase_item|disambiguation' })
  const page = Object.values((j?.query?.pages ?? {}) as Record<string, { title: string; pageprops?: Record<string, string> }>)[0]
  const id = page?.pageprops?.wikibase_item
  if (!id || page.pageprops!.disambiguation !== undefined || !ask.of.toLowerCase().split(' ').some((w) => w.length > 2 && page.title.toLowerCase().includes(w))) return null
  const all = (await get('https://www.wikidata.org/w/api.php', { origin: '*', format: 'json', action: 'wbgetentities', ids: id, props: 'claims' }))?.entities?.[id]?.claims as Record<string, Claim[]> | undefined
  const named = ask.kind === 'items' ? (all?.[ask.props[0]] ?? []).filter((c) => c.rank !== 'deprecated' && c.mainsnak.datavalue).map((c) => c.mainsnak.datavalue!.value.id as string).slice(0, 6) : []
  if (named.length) {
    const e = (await get('https://www.wikidata.org/w/api.php', { origin: '*', format: 'json', action: 'wbgetentities', ids: named.join('|'), props: 'labels', languages: 'en' }))?.entities
    const names = named.map((n) => e?.[n]?.labels?.en?.value).filter(Boolean) as string[]
    if (!names.length) return null
    const best = ask.say(page.title, names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0])
    return { topic: page.title, source: { title: page.title, url: `https://www.wikidata.org/wiki/${id}`, site: 'Wikidata', text: best, best, exact: true } }
  }
  if (ask.kind === 'items') return null
  const claim = ask.props.map((p) => pickClaim(all?.[p] ?? [], ask.kind === 'number')).find(Boolean)
  if (!claim) return null
  const v = claim.mainsnak.datavalue!.value
  let value: string | null = null
  let note = ''
  if (ask.kind === 'item') value = (await get('https://www.wikidata.org/w/api.php', { origin: '*', format: 'json', action: 'wbgetentities', ids: v.id, props: 'labels', languages: 'en' }))?.entities?.[v.id]?.labels?.en?.value ?? null
  else if (ask.kind === 'number') {
    const unit = v.unit === '1' ? '' : UNITS[v.unit.split('/').pop()]
    if (unit === undefined) return null
    value = Number(v.amount).toLocaleString('en', { maximumFractionDigits: 2 }) + unit
    const at = claim.qualifiers?.P585?.[0]?.datavalue?.value
    const date = at && readDate(at)
    if (date) note = ` This figure is from ${date}.`
  } else if (ask.kind === 'date') value = readDate(v)
  else {
    if (all!.P570?.length || v.precision < 11) return null
    const [y, m, d] = v.time.slice(1, 11).split('-').map(Number)
    value = `${today.getFullYear() - y - (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d) ? 1 : 0)} years old`
    note = ` Born on ${readDate(v)}.`
  }
  if (!value) return null
  const best = ask.say(page.title, value) + note
  return { topic: page.title, source: { title: page.title, url: `https://www.wikidata.org/wiki/${id}`, site: 'Wikidata', text: best, best, exact: true } }
}

/** Tries the one database that fits the question. null means none does, or it had no clear answer. */
export async function exactFact(q: string): Promise<Fact | null> {
  const word = wordAsked(q)
  if (word) return meaning(word)
  const place = placeAsked(q)
  if (place !== null) return weather(place)
  const ask = factAsked(q)
  return ask && wikidata(ask)
}
