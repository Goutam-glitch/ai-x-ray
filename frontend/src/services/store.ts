import { create } from 'zustand'
import { buildSchedule, duration, type Segment } from '../animations/schedule'
import type { NetNode } from '../visualization/layout'
import { sampleEngine, structureEngine } from './engines'
import { DEFAULT_MODEL } from './models'
import { loadSessions, saveSessions, type Session } from './sessions'
import type { StageId, Trace } from './trace'

interface State {
  trace: Trace | null
  segments: Segment[]
  playhead: number
  playing: boolean
  busy: boolean
  error: string | null
  selected: NetNode | null
  focusLayer: number | null
  /** Token picked in the attention panel. */
  attentionRow: number | null
  view: '3d' | '2d'
  sessions: Session[]
  ask(q: string): Promise<void>
  loadSample(): Promise<void>
  seek(t: number): void
  toggle(): void
  replay(): void
  goTo(stage: StageId): void
  select(n: NetNode | null): void
  focus(layer: number | null): void
  setView(v: '3d' | '2d'): void
  clearSessions(): void
}
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export const useStore = create<State>((set, get) => {
  const start = async (make: () => Promise<Trace>) => {
    if (get().busy) return false
    set({ busy: true, error: null })
    try {
      const trace = await make()
      const segments = buildSchedule(trace)
      const still = reducedMotion()
      set({ trace, segments, playhead: still ? duration(segments) : 0, playing: !still, selected: null, focusLayer: null, attentionRow: null })
      return true
    } catch {
      set({ error: 'The tokenizer could not load. Check your connection and run the question again.' })
      return false
    } finally { set({ busy: false }) }
  }
  return {
    trace: null, segments: [], playhead: 0, playing: false, busy: false, error: null,
    selected: null, focusLayer: null, attentionRow: null, view: '3d', sessions: loadSessions(),
    async ask(q) {
      const question = q.trim()
      if (!question) return
      if (await start(() => structureEngine.run(question, DEFAULT_MODEL))) {
        const sessions = [{ question, at: Date.now() }, ...get().sessions.filter((s) => s.question !== question)].slice(0, 12)
        saveSessions(sessions)
        set({ sessions })
      }
    },
    async loadSample() { await start(() => sampleEngine.run('', DEFAULT_MODEL)) },
    seek(t) {
      const { segments } = get()
      if (!segments.length) return
      const end = duration(segments)
      set(t >= end ? { playhead: end, playing: false } : { playhead: Math.max(0, t) })
    },
    toggle() {
      const { playing, playhead, segments } = get()
      if (!segments.length) return
      set(!playing && playhead >= duration(segments) ? { playhead: 0, playing: true } : { playing: !playing })
    },
    replay() { if (get().trace) set({ playhead: 0, playing: true }) },
    goTo(stage) {
      const seg = get().segments.find((s) => s.stage === stage)
      // Land just inside the end of the stage, where its picture is complete.
      if (seg) set({ playhead: seg.end - 0.02, playing: false, selected: null })
    },
    select: (selected) => set({ selected }),
    focus: (focusLayer) => set({ focusLayer }),
    setView: (view) => set({ view }),
    clearSessions() { saveSessions([]); set({ sessions: [] }) },
  }
})
