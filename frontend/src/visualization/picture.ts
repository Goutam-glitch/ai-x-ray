import { frameAt, type Segment } from '../animations/schedule'
import { livePicture, pictureAt, SLOT, type Picture } from '../services/pictures'
import { MODEL } from '../services/models'
import type { Trace } from '../services/trace'
import { BLOCK, blockDepth, D_BLOCKS } from './layout'

interface State { pictures: Picture[]; trace: Trace | null; segments: Segment[]; playhead: number; playing: boolean; block: number | null; status: { kind: string } }

/** The picture to show now, where it floats and how far it has popped in. null when there is none. */
export function currentPicture(s: State): { index: number; depth: number; layer: number; pop: number; fade: number } | null {
  const n = s.pictures.length
  if (!n || !s.trace?.passes.length || !s.segments.length || s.block !== null) return null
  if (s.status.kind === 'writing') {
    const live = livePicture(s.trace.passes.length, n)!
    return { index: live.index, layer: live.layer, depth: blockDepth(live.layer) + BLOCK / 2, pop: 1, fade: 1 }
  }
  const now = pictureAt(s.playhead, n)!
  const stage = frameAt(s.playhead, s.segments, s.trace).stage
  if (stage === 'input' || stage === 'tokens' || stage === 'response' || stage === 'explain') return null
  // Anchored where the signal was when the picture appeared, so it does not slide around.
  const front = frameAt(now.from, s.segments, s.trace).front
  const layer = Math.min(MODEL.layers - 1, Math.max(0, Math.floor((front - D_BLOCKS) / BLOCK)))
  const ease = (x: number) => 1 - (1 - Math.min(1, x)) ** 3
  // Paused, a picture stays fully visible.
  const pop = s.playing ? 0.6 + 0.4 * ease(now.since / 0.25) : 1
  const fade = s.playing ? Math.min(ease(now.since / 0.2), Math.max(0, (SLOT - now.since) / 0.2), 1) : 1
  return { index: now.index, layer, depth: blockDepth(layer) + BLOCK / 2, pop, fade }
}
