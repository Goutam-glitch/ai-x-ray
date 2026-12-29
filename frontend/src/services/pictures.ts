import { MODEL } from './models'
import { keywords, type Page } from './wiki'

/** A freely licensed picture. It illustrates the topic; the model never sees it. */
export interface Picture { title: string; credit: string; page: string; image: HTMLImageElement }
interface Found { title: string; credit: string; page: string; src: string }
const WANT = 8

const plain = (html = '') => new DOMParser().parseFromString(html, 'text/html').body.textContent?.replace(/\s+/g, ' ').trim() ?? ''
const JUNK = /logo|icon|flag|map|signature|coat of arms|symbol|banner|stub|button/i

type Info = { mime: string; width: number; height: number; thumburl?: string; descriptionurl: string; extmetadata?: Record<string, { value: string }> }
export function usable(title: string, i: Info | undefined): boolean {
  const licence = i?.extmetadata?.LicenseShortName?.value ?? ''
  return !!i?.thumburl && /jpeg|png|webp/.test(i.mime) && i.width >= 250 && i.height >= 200 && !JUNK.test(title)
    && !!licence && !/fair use|non-free/i.test(licence) && !i.extmetadata?.NonFree
}

async function fromWikipedia(title: string): Promise<Found[]> {
  const q = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'images', titles: title, gimlimit: '40', prop: 'imageinfo',
    iiprop: 'url|mime|size|extmetadata', iiurlwidth: '480', iiextmetadatafilter: 'LicenseShortName|Artist|NonFree',
  })
  const r = await fetch(`https://en.wikipedia.org/w/api.php?${q}`, { signal: AbortSignal.timeout(8000) })
  const pages = Object.values(((await r.json()).query?.pages ?? {}) as Record<string, { title: string; imageinfo?: Info[] }>)
  return pages.filter((p) => usable(p.title, p.imageinfo?.[0])).map((p) => {
    const i = p.imageinfo![0]
    const name = p.title.replace(/^File:|\.\w+$/g, '')
    return { title: name, credit: `${plain(i.extmetadata?.Artist?.value).slice(0, 60) || 'Wikimedia'}, ${i.extmetadata!.LicenseShortName.value}`, page: i.descriptionurl, src: i.thumburl! }
  }).sort((a, b) => Number(b.title.startsWith(title)) - Number(a.title.startsWith(title)))
}
/** Openverse searches openly licensed pictures, Wikimedia Commons included, and filters adult content. */
async function fromOpenverse(query: string): Promise<Found[]> {
  const r = await fetch(`https://api.openverse.org/v1/images/?${new URLSearchParams({ q: query, page_size: '12', mature: 'false' })}`, { signal: AbortSignal.timeout(8000) })
  if (!r.ok) return []
  const list = (await r.json()).results as { title: string; creator?: string; license: string; license_version: string; foreign_landing_url: string; thumbnail: string; mature?: boolean; unstable__sensitivity?: unknown[] }[]
  return list.filter((p) => !p.mature && !p.unstable__sensitivity?.length && !JUNK.test(p.title ?? ''))
    .map((p) => ({ title: p.title || query, credit: `${p.creator ?? 'Unknown'}, CC ${p.license.toUpperCase()} ${p.license_version}`, page: p.foreign_landing_url, src: p.thumbnail }))
}
const load = (f: Found) => new Promise<Picture | null>((done) => {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.onload = () => done({ ...f, image })
  image.onerror = () => done(null)
  setTimeout(() => done(null), 10_000)
  image.src = f.src
})

/** For a person, only pictures from their own page are used, so nobody is shown under the wrong name. */
export async function findPictures(question: string, page: Page | null): Promise<Picture[]> {
  const found = page ? await fromWikipedia(page.title).catch(() => []) : []
  if (found.length < 5 && !page?.person && !/^\s*who\b/i.test(question)) found.push(...(await fromOpenverse(page?.title ?? keywords(question).slice(0, 4).join(' ')).catch(() => [])))
  return (await Promise.all(found.slice(0, WANT).map(load))).filter((p) => p !== null)
}

/** Slow enough to look at, and well under the flash rate that can trigger seizures. */
export const SLOT = 1.2
/** Which picture belongs to a moment, and how far into its turn it is. A pure function of time, like the rest of playback. */
export function pictureAt(time: number, count: number): { index: number; since: number; from: number } | null {
  if (!count || time < 0) return null
  const slot = Math.floor(time / SLOT)
  return { index: slot % count, since: time - slot * SLOT, from: slot * SLOT }
}
/** While the model is still writing there is no timeline yet, so progress picks the picture. */
export const livePicture = (passes: number, count: number) => (count ? { index: Math.floor(passes / 12) % count, layer: (Math.floor(passes / 12) * 7 + 4) % MODEL.layers } : null)
