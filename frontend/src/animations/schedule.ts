import type { StageId, Trace } from '../services/trace'
import { X_BLOCKS, X_EMBED, blockX, xLogits } from '../visualization/layout'

export interface Segment { stage: StageId; start: number; end: number }
export interface Frame {
  stage: StageId
  /** Depth the signal has reached. */
  front: number
  /** Tokens revealed by the tokenizer animation. */
  shownTokens: number
  /** Output tokens finished so far. */
  generated: number
  /** Later passes compute only the newest position, as with a key/value cache. */
  lastRowOnly: boolean
  attentionCloseUp: boolean
}
const PASS = 0.9

/** Playback times are chosen for viewing. They are not measurements of the model. */
export function buildSchedule(trace: Trace): Segment[] {
  const parts: [StageId, number][] = [
    ['input', 0.9],
    ['tokens', Math.min(2.4, 0.8 + trace.tokens.length * 0.15)],
    ['embeddings', 1.4],
    ['transformer', trace.model.layers * 1.2],
    ['attention', 2.4],
    ['prediction', trace.steps.length ? trace.steps.length * PASS : 1.4],
  ]
  if (trace.answer !== null) parts.push(['response', 1.2], ['explain', 0.8])
  let t = 0
  return parts.map(([stage, d]) => ({ stage, start: t, end: (t += d) }))
}
export const duration = (s: Segment[]) => s[s.length - 1].end

const lerp = (a: number, b: number, k: number) => a + (b - a) * k

/** Pure function of time, so pause, replay and scrubbing always show the same picture. */
export function frameAt(t: number, segs: Segment[], trace: Trace): Frame {
  const seg = segs.find((s) => t < s.end) ?? segs[segs.length - 1]
  const k = Math.min(1, Math.max(0, (t - seg.start) / (seg.end - seg.start)))
  const n = trace.model.layers
  const end = xLogits(n) + 0.3
  const f: Frame = {
    stage: seg.stage, front: end, shownTokens: trace.tokens.length,
    generated: 0, lastRowOnly: false, attentionCloseUp: false,
  }
  switch (seg.stage) {
    case 'input': return { ...f, front: -1, shownTokens: 0 }
    case 'tokens': return { ...f, front: lerp(-0.6, 0.3, k), shownTokens: Math.ceil(k * trace.tokens.length) }
    case 'embeddings': return { ...f, front: lerp(0.3, X_BLOCKS, k) }
    case 'transformer': return { ...f, front: lerp(X_BLOCKS, blockX(n), k) }
    case 'attention': return { ...f, front: blockX(n), attentionCloseUp: true }
    case 'prediction': {
      if (!trace.steps.length) return { ...f, front: lerp(blockX(n), end, k) }
      const p = k * trace.steps.length
      const i = Math.min(trace.steps.length - 1, Math.floor(p))
      const within = k === 1 ? 1 : p - i
      // The first token needs only the end of the pass that already ran.
      return { ...f, front: lerp(i === 0 ? blockX(n) : X_EMBED - 0.8, end, within), generated: k === 1 ? trace.steps.length : i, lastRowOnly: i > 0 }
    }
    default: return { ...f, generated: trace.steps.length }
  }
}
