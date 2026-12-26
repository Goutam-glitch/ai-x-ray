import { useShallow } from 'zustand/react/shallow'
import { frameAt } from '../animations/schedule'
import { useStore } from '../services/store'
import { opAt } from '../visualization/layout'

/** Re-renders only when a displayed value changes, not on every animation frame. */
export function useFrameState() {
  return useStore(useShallow((s) => {
    if (!s.trace) return { stage: null, op: 'Ready', shownTokens: 0, generated: 0 }
    const f = frameAt(s.playhead, s.segments, s.trace)
    return {
      stage: f.stage,
      op: f.stage === 'input' ? 'Input received' : f.stage === 'tokens' ? 'Splitting text into tokens'
        : f.attentionCloseUp ? 'Close-up: attention in the pass that just ran'
        : f.stage === 'response' || f.stage === 'explain' ? 'Run complete' : opAt(f.front, s.trace.model),
      shownTokens: f.shownTokens, generated: f.generated,
    }
  }))
}
