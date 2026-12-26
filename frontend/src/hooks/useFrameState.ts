import { useShallow } from 'zustand/react/shallow'
import { frameAt } from '../animations/schedule'
import { useStore } from '../services/store'
import { opAt } from '../visualization/layout'

/** Re-renders only when a displayed value changes, not on every animation frame. */
export function useFrameState() {
  return useStore(useShallow((s) => {
    if (!s.trace || !s.segments.length) return { stage: null, op: 'Ready', shownTokens: 0, generated: 0, pass: 0 }
    const f = frameAt(s.playhead, s.segments, s.trace)
    const op = s.status.kind === 'writing' ? `Model running, pass ${s.trace.passes.length}`
      : f.stage === 'input' ? 'Question received' : f.stage === 'tokens' ? 'Splitting text into tokens'
      : f.stage === 'attention' ? 'What each token read'
      : f.stage === 'prediction' ? `Pass ${f.pass + 1} of ${s.trace.passes.length}: ${opAt(f.front)}`
      : f.stage === 'response' || f.stage === 'explain' ? 'Run complete' : `Pass 1 of ${s.trace.passes.length}: ${opAt(f.front)}`
    return { stage: f.stage, op, shownTokens: f.shownTokens, generated: f.generated, pass: f.pass }
  }))
}
