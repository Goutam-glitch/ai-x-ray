import { create } from 'zustand'
import { buildSchedule, duration, type Segment } from '../animations/schedule'
import { isLite, save, saved } from './device'
import { unpack } from './example'
import type { FromWorker, ToWorker } from './model.worker'
import { MAX_NEW, MAX_NEW_LITE, MODEL } from './models'
import { loadSessions, saveSessions, type Session } from './sessions'
import type { StageId, Trace } from './trace'
import { findPictures, type Picture } from './pictures'
import { exactFact } from './facts'
import { resolve } from './followup'
import { hasTopic, isFactual, lookUp, type Page, type Source } from './wiki'

export type Status = { kind: 'idle' } | { kind: 'loading'; share: number } | { kind: 'preparing' } | { kind: 'searching' } | { kind: 'reading' } | { kind: 'writing' }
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
  /** Block shown in the attention stage. */
  peek: number
  /** The camera travels with the signal until the visitor moves it. */
  follow: boolean
  settings: boolean
  details: boolean
  sessions: Session[]
  simple: boolean
  /** Look facts up on Wikipedia. */
  facts: boolean
  /** Float pictures of the topic in the 3D view. */
  photos: boolean
  pictures: Picture[]
  lite: boolean
  /** Tour step, or null when closed. */
  tour: number | null
  ask(q: string): Promise<void>
  stop(): void
  seek(t: number): void
  toggle(): void
  replay(): void
  goTo(stage: StageId): void
  openBlock(b: number | null, head?: number | null, pos?: number | null): void
  setView(v: '3d' | '2d'): void
  setOption(key: 'simple' | 'facts' | 'photos' | 'lite', on: boolean): void
  setTour(step: number | null): void
  loadExample(): Promise<void>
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
let run = 0
/** Set VITE_MODEL_HOST at build time to serve the model files from somewhere else. */
const modelBase = () => new URL(`${MODEL.id}/`, import.meta.env.VITE_MODEL_HOST || new URL('model/', new URL(import.meta.env.BASE_URL, location.href.split('#')[0]))).href

export const useStore = create<State>((set, get) => {
  let question = ''
  let source: Source | null = null
  /** Subject of the last answered question, so "how old is he?" works. */
  let topic: string | null = null
  let meant: string | null = null
  const closed = { block: null, head: null, pos: null }
  const receive = ({ data: m }: MessageEvent<FromWorker>) => {
    const t = get().trace
    switch (m.type) {
      case 'progress': return set({ status: { kind: 'loading', share: m.loaded / m.total } })
      case 'preparing': return set({ status: { kind: 'preparing' } })
      case 'start':
        loaded = true
        return set({
          trace: { id: crypto.randomUUID(), question, createdAt: Date.now(), ...m.data, passes: [], answer: '', ended: null, source, meant },
          status: { kind: 'writing' }, segments: [], playhead: 0, playing: false, tour: null, ...closed,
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
        const sessions = [{ question, at: Date.now() }, ...get().sessions.filter((s) => s.question !== question)].slice(0, 12)
        saveSessions(sessions)
        return set({ trace: { ...t, ended: m.reason }, status: { kind: 'idle' }, sessions, ...(reducedMotion() ? {} : { playhead: 0, playing: true }) })
      }
      case 'error': return set({ status: { kind: 'idle' }, error: ERRORS[m.reason] })
    }
  }
  const lite = saved('lite', isLite())
  return {
    trace: null, segments: [], playhead: 0, playing: false, status: { kind: 'idle' }, error: null, ...closed,
    view: lite ? '2d' : '3d', peek: Math.floor(MODEL.layers / 2), follow: true, settings: false, details: innerWidth >= 1280, sessions: loadSessions(), simple: saved('simple', true), facts: saved('facts', true), photos: saved('photos', true), pictures: [], lite, tour: null,
    async ask(q) {
      if (!q.trim() || get().status.kind !== 'idle') return
      question = q.trim()
      source = null
      const asked = ++run
      meant = resolve(question, topic)
      const full = meant ?? question
      set({ error: null, playing: false, tour: null, pictures: [], follow: true })
      const { facts, photos, lite } = get()
      const pictured = photos && !lite && hasTopic(full)
      const factual = facts && isFactual(full)
      if (factual || pictured) {
        set({ status: { kind: 'searching' } })
        let page: Page | null = null
        try {
          const fact = factual ? await exactFact(full).catch(() => null) : null
          if (fact) source = fact.source
          if (!fact || (pictured && fact.topic)) page = await lookUp(fact?.topic ?? full)
          topic = fact?.topic ?? page?.title ?? topic
        } catch { if (facts && !source) set({ error: 'Wikipedia could not be reached, so the model is answering on its own.' }) }
        if (page?.sure && factual && !source) source = { title: page.title, url: page.url, site: page.site, text: page.text, best: page.best }
        // Pictures arrive whenever they are ready. The answer never waits for them.
        if (pictured) void findPictures(full, page).then((pictures) => { if (asked === run) set({ pictures }) })
      }
      set({ status: loaded ? { kind: 'reading' } : { kind: 'loading', share: 0 } })
      if (!worker) {
        worker = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module', name: MODEL.id })
        worker.onmessage = receive
        worker.onerror = () => { worker?.terminate(); worker = null; loaded = false; set({ status: { kind: 'idle' }, error: ERRORS.download }) }
      }
      worker.postMessage({ type: 'run', question: full, base: modelBase(), source, limit: get().lite ? MAX_NEW_LITE : MAX_NEW } satisfies ToWorker)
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
    replay() { if (get().segments.length && get().status.kind === 'idle') set({ playhead: 0, playing: true, follow: true, ...closed }) },
    goTo(stage) {
      const seg = get().segments.find((s) => s.stage === stage)
      if (seg) set({ playhead: stage === 'prediction' ? seg.start + 0.01 : seg.end - 0.02, playing: false, follow: true, ...closed })
    },
    openBlock: (block, head = null, pos = null) => set(block === null ? closed : { block, head, pos, playing: false, follow: true, details: true }),
    setView: (view) => set({ view }),
    setOption(key, on) { save(key, on); set({ [key]: on, ...(key === 'lite' ? { view: on ? '2d' : '3d' } : {}) } as Partial<State>) },
    setTour: (tour) => set({ tour }),
    /** Shows a run recorded with this same model, so there is something to explore before any large download. */
    async loadExample() {
      if (get().trace) return
      try {
        const r = await fetch(`${modelBase()}example.bin`)
        if (!r.ok) return
        const trace = unpack(await r.arrayBuffer())
        if (get().trace || get().status.kind !== 'idle') return
        const segments = buildSchedule(trace)
        set({ trace, segments, playhead: segments[4].end - 0.02, playing: false, ...(saved('toured', false) ? {} : { tour: 0 }) })
      } catch { /* the workspace works without it */ }
    },
    clearSessions() { topic = null; saveSessions([]); set({ sessions: [] }) },
  }
})
