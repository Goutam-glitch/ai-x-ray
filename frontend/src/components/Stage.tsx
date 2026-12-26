import { lazy, Suspense } from 'react'
import { useFrameState } from '../hooks/useFrameState'
import { DEFAULT_MODEL } from '../services/models'
import { useStore } from '../services/store'
import type { Token } from '../services/trace'
import { MAX_ROWS } from '../visualization/layout'
import { Network2D } from '../visualization/Network2D'
import { hasWebGL } from '../visualization/webgl'
import { Boundary } from './Common'
const NetworkScene = lazy(() => import('../visualization/NetworkScene').then((m) => ({ default: m.NetworkScene })))

const NONE: Token[] = []
export function Stage() {
  const { trace, view, setView, focus, focusLayer } = useStore()
  const f = useFrameState()
  const model = trace?.model ?? DEFAULT_MODEL
  const tokens = trace?.tokens ?? NONE
  const gl = hasWebGL()
  const flat = <Network2D model={model} tokens={tokens} />
  const said = trace?.steps.slice(0, f.generated).map((s) => s.chosen).join('')
  return (
    <main className="relative flex min-h-[26rem] min-w-0 flex-col">
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          {gl && view === '3d'
            ? <Boundary fallback={flat}><Suspense fallback={<p className="p-5 pt-14 text-sm text-soft">Loading the 3D view…</p>}><NetworkScene model={model} tokens={tokens} /></Suspense></Boundary>
            : flat}
        </div>
        <div className="pointer-events-none absolute inset-x-4 top-3 flex items-start justify-between gap-3">
          <div><p role="status" className="text-[15px]">{f.op}</p>
            <p className="text-[13px] text-dim">Educational simulation of {model.name}. No recorded activations.</p></div>
          {gl && <div className="pointer-events-auto flex">{(['3d', '2d'] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className={`border px-2.5 py-1 text-sm uppercase ${view === v ? 'border-signal text-signal' : 'border-line text-soft hover:text-text'}`}>{v}</button>
          ))}</div>}
        </div>
        {said && <p className="absolute inset-x-4 bottom-3 max-w-xl border border-line bg-ink p-3"><span className="mr-2 text-[13px] text-sample">Sample</span>{said}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-1 border-t border-line px-4 py-2">
        <span className="mr-2 text-sm text-soft">Focus</span>
        <button aria-pressed={focusLayer === null} onClick={() => focus(null)} className={`border px-2 py-0.5 text-sm ${focusLayer === null ? 'border-signal' : 'border-line text-soft'}`}>Whole network</button>
        {Array.from({ length: model.layers }, (_, l) => (
          <button key={l} aria-label={`Block ${l + 1}`} aria-pressed={focusLayer === l} onClick={() => focus(l)} className={`num border px-2 py-0.5 text-sm ${focusLayer === l ? 'border-signal' : 'border-line text-soft hover:text-text'}`}>{l + 1}</button>
        ))}
        {tokens.length > MAX_ROWS && <span className="ml-auto text-[13px] text-dim">Drawing the first {MAX_ROWS} of {tokens.length} tokens</span>}
      </div>
    </main>
  )
}
