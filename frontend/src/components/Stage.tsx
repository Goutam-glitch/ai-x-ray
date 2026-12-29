import { lazy, Suspense } from 'react'
import { useFrameState } from '../hooks/useFrameState'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { MAX_ROWS } from '../visualization/layout'
import { Network2D } from '../visualization/Network2D'
import { hasWebGL } from '../visualization/webgl'
import { Boundary } from './Common'
import { PictureCredit } from './PictureCredit'
import { Tour } from './Tour'
const NetworkScene = lazy(() => import('../visualization/NetworkScene').then((m) => ({ default: m.NetworkScene })))

/** The full answer, with the tokens chosen by this point of the replay in white. */
function Answer({ generated }: { generated: number }) {
  const { trace, status } = useStore()
  if (status.kind === 'loading' || status.kind === 'preparing')
    return (
      <div className="shrink-0 border-t border-signal bg-raised px-4 py-3">
        <p>{status.kind === 'loading' ? `Downloading the AI model: ${Math.round(status.share * 100)}%` : 'Starting the AI model…'}</p>
        <p className="mt-1 text-sm text-soft">Your question will be answered automatically. Keep this tab open.</p>
      </div>
    )
  if (!trace?.passes.length) return null
  const live = status.kind === 'writing'
  const out = trace.tokens.slice(trace.promptLength)
  return (
    <div className={`shrink-0 overflow-y-auto border-t border-line bg-ink px-4 py-3 ${trace.source ? 'max-h-44 gap-6 md:grid md:grid-cols-[1.4fr_1fr]' : 'max-h-32'}`}>
      <div>
      <p className="text-[13px] text-dim">{trace.example ? 'Example, recorded earlier with this same model: ' : ''}{trace.question}</p>
      <p className="mt-1 whitespace-pre-wrap">{live ? trace.answer : <>{trace.given}{out.map((t, i) => <span key={i} className={i < generated ? '' : 'text-dim'}>{t.text}</span>)}</>}</p>
      {trace.given && <p className="mt-1 text-[13px] text-dim">The app wrote “{trace.given}”. The model wrote the rest.</p>}
      {trace.ended === 'limit' && <p className="mt-1 text-[13px] text-dim">Cut off at the {out.length}-token limit.</p>}
      {!trace.source && !trace.given && <p className="mt-1 text-[13px] text-sample">Not checked against any source. It may be wrong.</p>}
      </div>
      {trace.source && (
        <aside className="border-l border-signal pl-3 text-[13px] max-md:mt-3">
          <p className="text-soft">The AI read this first. If the two disagree, trust this one: <a className="text-signal underline" href={trace.source.url} target="_blank" rel="noreferrer">{trace.source.title}, Wikipedia</a></p>
          <p className="mt-1">{trace.source.text}</p>
        </aside>
      )}
    </div>
  )
}

export function Stage() {
  const { trace, view, setView, openBlock, block, tour } = useStore()
  const f = useFrameState()
  const gl = hasWebGL()
  const words = trace ? trace.asked[1] - trace.asked[0] : 0
  return (
    <main className="relative flex min-h-[26rem] min-w-0 flex-col">
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          {gl && view === '3d'
            ? <Boundary fallback={<Network2D />}><Suspense fallback={<p className="p-5 pt-16 text-sm text-soft">Loading the 3D view…</p>}><NetworkScene /></Suspense></Boundary>
            : <Network2D />}
        </div>
        <div className="pointer-events-none absolute inset-x-4 top-3 flex items-start justify-between gap-3">
          <div className="bg-ink pr-2"><p role="status" className="text-[15px]">{f.op}</p>
            <p className="text-[13px] text-dim">{trace?.passes.length ? gl && view === '3d' ? 'Bigger, brighter dots were more active. Real data, slowed down.' : 'Real data from this run, slowed down.' : 'Structure of the model. Click any block after you ask a question.'}</p></div>
          {gl && <div className="pointer-events-auto flex">{(['3d', '2d'] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => setView(v)} className={`border bg-ink px-2.5 py-1 text-sm uppercase ${view === v ? 'border-signal text-signal' : 'border-line text-soft hover:text-text'}`}>{v}</button>
          ))}</div>}
        </div>
        {gl && view === '3d' && <PictureCredit />}
      </div>
      <Tour />
      {(tour === null || tour === 4) && <Answer generated={f.generated} />}
      <div className={`flex-wrap items-center gap-1 border-t ${tour === null ? 'flex' : 'hidden'} border-line px-4 py-2`}>
        <button aria-pressed={block === null} onClick={() => openBlock(null)} className={`mr-1 border px-2 py-0.5 text-sm ${block === null ? 'border-signal' : 'border-line text-soft hover:text-text'}`}>All blocks</button>
        {Array.from({ length: MODEL.layers }, (_, l) => (
          <button key={l} aria-label={`Block ${l + 1}`} aria-pressed={block === l} onClick={() => openBlock(l)} className={`num min-w-6 border px-1 py-0.5 text-xs ${block === l ? 'border-signal text-signal' : 'border-line text-soft hover:text-text'}`}>{l + 1}</button>
        ))}
        {gl && view === '3d' && words > MAX_ROWS - 2 && <span className="ml-auto text-[13px] text-dim">Drawing your first {MAX_ROWS - 2} of {words} tokens</span>}
      </div>
    </main>
  )
}
