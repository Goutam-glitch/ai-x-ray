const plain = (s: string) => s.toLowerCase().replace(/(?<=\d),(?=\d)/g, '')
/**
 * Finds numbers and names in the answer that appear neither in the source nor in the question.
 * It cannot tell whether a number is used correctly, so an unmarked answer can still be wrong.
 */
export function unsupported(answer: string, reference: string): [number, number][] {
  const ref = plain(reference)
  const has = (w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${plain(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(ref)
  const out: [number, number][] = []
  for (const m of answer.matchAll(/\d[\d,]*(?:\.\d+)?|\p{Lu}[\p{L}\p{M}'’-]+/gu)) {
    const w = m[0].replace(/['’]s$/, '').replace(/,$/, '')
    const number = /^\d/.test(w)
    const first = /(^|[.!?:]\s+|\n\s*)$/.test(answer.slice(0, m.index))
    if ((number || !first) && !has(w) && !(w.length > 4 && ref.includes(plain(w)))) out.push([m.index, m.index + w.length])
  }
  return out
}
