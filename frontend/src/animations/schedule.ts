import { MODEL } from '../services/models'
import type { StageId, Trace } from '../services/trace'
import { blockDepth, D_BLOCKS, D_EMBED, D_END } from '../visualization/layout'

export interface Segment { stage: StageId; start: number; end: number }
export interface Frame {
  stage: StageId
  /** Depth the signal has reached. */
  front: number
  shownTokens: number
  /** Which recorded pass is on screen. */
  pass: number
  /** Output tokens chosen by now. */
  generated: number
}
const END = D_END + 0.4
const BLOCKS_END = blockDepth(MODEL.layers)
export const passSeconds = (n: number) => Math.min(1.1, Math.max(0.25, 26 / n))

/** One segment per stage. The timeline gets longer as the model makes more passes. */
export function buildSchedule(t: Trace): Segment[] {
  const parts: [StageId, number][] = [
    ['input', 0.8], ['tokens', Math.min(2.2, 0.8 + (t.asked[1] - t.asked[0]) * 0.15)], ['embeddings', 1],
    ['transformer', 13], ['attention', 2.5], ['prediction', t.passes.length * passSeconds(t.passes.length)],
    ['response', 0.8], ['explain', 0.6],
  ]
  let at = 0
  return parts.map(([stage, d]) => ({ stage, start: at, end: (at += d) }))
}
export const duration = (s: Segment[]) => s[s.length - 1].end
const lerp = (a: number, b: number, k: number) => a + (b - a) * k

/** Pure function of time, so pause, replay and scrubbing always show the same picture. */
export function frameAt(time: number, segs: Segment[], t: Trace): Frame {
  const seg = segs.find((s) => time < s.end) ?? segs[segs.length - 1]
  const k = Math.min(1, Math.max(0, (time - seg.start) / (seg.end - seg.start)))
  const asked = t.asked[1] - t.asked[0]
  const out = t.tokens.length - t.promptLength
  const n = t.passes.length
  const f: Frame = { stage: seg.stage, front: END, shownTokens: asked, pass: 0, generated: 0 }
  switch (seg.stage) {
    case 'input': return { ...f, front: -1, shownTokens: 0 }
    case 'tokens': return { ...f, front: lerp(-0.6, 0.3, k), shownTokens: Math.ceil(k * asked) }
    case 'embeddings': return { ...f, front: lerp(0.3, D_BLOCKS, k) }
    case 'transformer': return { ...f, front: lerp(D_BLOCKS, BLOCKS_END, k) }
    case 'attention': return { ...f, front: BLOCKS_END }
    case 'prediction': {
      const pass = Math.min(n - 1, Math.floor(k * n))
      const within = Math.min(1, k * n - pass)
      // The first choice only needs the end of the pass that already ran.
      const front = lerp(pass === 0 ? BLOCKS_END : D_EMBED, END, Math.min(1, within * 1.2))
      return { ...f, pass, front, generated: Math.min(out, within > 0.85 ? pass + 1 : pass) }
    }
    default: return { ...f, pass: n - 1, generated: out }
  }
}
