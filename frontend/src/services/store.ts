import { create } from 'zustand'
import { buildSchedule, duration, type Segment } from '../animations/schedule'
import type { FromWorker, ToWorker } from './model.worker'
import { loadSessions, saveSessions, type Session } from './sessions'
import type { StageId, Trace } from './trace'

export type Status = { kind: 'idle' } | { kind: 'loading'; share: number } | { kind: 'preparing' } | { kind: 'reading' } | { kind: 'writing' }
interface State {
  trace: Trace | null
  segments: Segment[]
  playhead: number
  playing: boolean
  status: Status
  error: string | null
  /** Open block, highlighted head and picked token position. null means none, all heads, and newest. */
  block: number | null
  head: number | null
  pos: number | null
  view: '3d' | '2d'
  sessions: Session[]
  ask(q: string): void
  stop(): void
  seek(t: number): void
  toggle(): void
  replay(): void
  goTo(stage: StageId): void
  openBlock(b: number | null, head?: number | null, pos?: number | null): void
  setView(v: '3d' | '2d'): void
  clearSessions(): void
}
const ERRORS = {
  long: 'That question is too long for this small model. Shorten it and try again.',
  download: 'The model could not be downloaded or started. Check your connection and free memory, then try again.',
  run: 'The model stopped with an error. Try again, or reload the page if it repeats.',
}
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches
let worker: Worker | null = null
let loaded = false

export const useStore = create<State>((set, get) => {
  let question = ''
  const receive = ({ data: m }: MessageEvent<FromWorker>) => {
    const t = get().trace
    switch (m.type) {
      case 'progress': return set({ status: { kind: 'loading', share: m.loaded / m.total } })
      case 'preparing': return set({ status: { kind: 'preparing' } })
      case 'start':
        loaded = true
        return set({
          trace: { id: crypto.randomUUID(), question, createdAt: Date.now(), ...m.data, passes: [], answer: '', ended: null },
          status: { kind: 'writing' }, segments: [], playhead: 0, playing: false, block: null, head: null, pos: null,
        })
      case 'pass': {
        if (!t) return
        const trace = { ...t, passes: [...t.passes, m.pass], tokens: m.token ? [...t.tokens, m.token] : t.tokens, answer: m.answer }
        const segments = buildSchedule(trace)
        // While the model writes, stay on the newest pass.
        return set({ trace, segments, playhead: duration(segments) })
      }
      case 'end': {
        if (!t) return
        const still = reducedMotion()
        const sessions = [{ question, at: Date.now() }, ...get().sessions.filter((s) => s.question !== question)].slice(0, 12)
        saveSessions(sessions)
        return set({ trace: { ...t, ended: m.reason }, status: { kind: 'idle' }, sessions, ...(still ? {} : { playhead: 0, playing: true }) })
      }
      case 'error': return set({ status: { kind: 'idle' }, error: ERRORS[m.reason] })
    }
  }
  return {
    trace: null, segments: [], playhead: 0, playing: false, status: { kind: 'idle' }, error: null,
    block: null, head: null, pos: null, view: '3d', sessions: loadSessions(),
    ask(q) {
      if (!q.trim() || get().status.kind !== 'idle') return
      question = q.trim()
      set({ error: null, playing: false, status: loaded ? { kind: 'reading' } : { kind: 'loading', share: 0 } })
      if (!worker) {
        worker = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' })
        worker.onmessage = receive
        worker.onerror = () => { worker?.terminate(); worker = null; loaded = false; set({ status: { kind: 'idle' }, error: ERRORS.download }) }
      }
      const base = new URL('model/', new URL(import.meta.env.BASE_URL, location.href.split('#')[0])).href
      worker.postMessage({ type: 'run', question, base } satisfies ToWorker)
    },
    stop() { worker?.postMessage({ type: 'stop' } satisfies ToWorker) },
    seek(t) {
      const { segments } = get()
      if (!segments.length) return
      const end = duration(segments)
      set(t >= end ? { playhead: end, playing: false } : { playhead: Math.max(0, t) })
    },
    toggle() {
      const { playing, playhead, segments, status } = get()
      if (!segments.length || status.kind !== 'idle') return
      set(!playing && playhead >= duration(segments) ? { playhead: 0, playing: true } : { playing: !playing })
    },
    replay() { if (get().segments.length && get().status.kind === 'idle') set({ playhead: 0, playing: true, block: null, head: null, pos: null }) },
    goTo(stage) {
      const seg = get().segments.find((s) => s.stage === stage)
      if (seg) set({ playhead: stage === 'prediction' ? seg.start + 0.01 : seg.end - 0.02, playing: false, block: null, head: null, pos: null })
    },
    openBlock: (block, head = null, pos = null) => set(block === null ? { block, head: null, pos: null } : { block, head, pos, playing: false }),
    setView: (view) => set({ view }),
    clearSessions() { saveSessions([]); set({ sessions: [] }) },
  }
})
