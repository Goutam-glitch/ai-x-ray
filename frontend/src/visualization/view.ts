import { frameAt, type Segment } from '../animations/schedule'
import { MODEL } from '../services/models'
import type { Trace } from '../services/trace'
import { BLOCK, blockDepth, D_BLOCKS } from './layout'

export interface ViewState { trace: Trace | null; segments: Segment[]; playhead: number; block: number | null; peek: number; status: { kind: string } }
const layerAt = (front: number) => Math.min(MODEL.layers - 1, Math.max(0, Math.floor((front - D_BLOCKS) / BLOCK)))

/** The one block drawn in full: the opened one, or the one the signal is in. */
export function detailBlock(s: ViewState): number | null {
  if (s.block !== null) return s.block
  if (!s.trace?.passes.length || !s.segments.length || s.status.kind === 'writing') return null
  const f = frameAt(s.playhead, s.segments, s.trace)
  return f.stage === 'transformer' ? layerAt(f.front) : f.stage === 'attention' ? s.peek : null
}
/** The depth the camera travels with, or null for the whole model. Later passes are too quick to follow. */
export function followDepth(s: ViewState): number | null {
  const b = detailBlock(s)
  if (s.block !== null) return blockDepth(s.block) + 0.95
  if (!s.trace?.passes.length || !s.segments.length || s.status.kind === 'writing') return null
  const f = frameAt(s.playhead, s.segments, s.trace)
  if (f.stage === 'attention') return blockDepth(b!) + 0.95
  return f.stage === 'tokens' || f.stage === 'embeddings' || f.stage === 'transformer' ? Math.max(0.6, f.front) : null
}
