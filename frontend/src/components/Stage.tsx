import { lazy, Suspense } from 'react'
import { useFrameState } from '../hooks/useFrameState'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { outputTokens } from '../services/trace'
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
    <div className={`shrink-0 overflow-y-auto border-t border-line bg-ink px-4 py-3 ${trace.source ? 'max-h-48 gap-6 md:grid md:grid-cols-[1.4fr_1fr]' : 'max-h-40'}`}>
      <div>
      <p className="text-[13px] text-dim">{trace.example ? 'Example, recorded earlier with this same model: ' : ''}{trace.question}</p>
      <p className="mt-1 whitespace-pre-wrap text-lg leading-snug">{live ? trace.answer : <>{trace.given}{out.map((t, i) => <span key={i} className={i < generated ? '' : 'text-dim'}>{t.text}</span>)}</>}</p>
      {trace.given && <p className="mt-1 text-[13px] text-dim">{outputTokens(trace) ? <>The app wrote “{trace.given}”. The model wrote the rest.</> : 'The app worked this out itself, so it is exact. The model did not calculate it.'}</p>}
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

const pill = (on: boolean) => `border bg-ink/80 px-2.5 py-1 text-sm ${on ? 'border-signal text-signal' : 'border-edge text-soft hover:text-text'}`

export function Stage() {
  const { trace, view, setView, openBlock, block, tour, follow } = useStore()
  const f = useFrameState()
  const gl = hasWebGL()
  const flat = !gl || view === '2d'
  return (
    <main className="relative flex min-h-[26rem] min-w-0 flex-col">
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0">
          {flat ? <Network2D /> : <Boundary fallback={<Network2D />}><Suspense fallback={<p className="p-5 pt-16 text-sm text-soft">Loading the 3D view…</p>}><NetworkScene /></Suspense></Boundary>}
        </div>
        <div className="pointer-events-none absolute inset-x-4 top-3 flex flex-wrap items-start justify-between gap-3">
          <p role="status" className="bg-ink/80 pr-2 text-lg">{f.op}</p>
          <div className="pointer-events-auto flex flex-wrap gap-1.5">
            <label className="sr-only" htmlFor="block">Open a block</label>
            <select id="block" value={block ?? ''} onChange={(e) => openBlock(e.target.value === '' ? null : Number(e.target.value))} className={pill(block !== null)}>
              <option value="">Open a block</option>
              {Array.from({ length: MODEL.layers }, (_, l) => <option key={l} value={l}>Block {l + 1}</option>)}
            </select>
            {!flat && <button className={pill(follow)} aria-pressed={follow} onClick={() => useStore.setState({ follow: !follow })}>Follow camera</button>}
            {gl && <button className={pill(false)} onClick={() => setView(flat ? '3d' : '2d')}>{flat ? 'Show 3D' : 'Show 2D'}</button>}
          </div>
        </div>
        {!flat && (
          <div className="pointer-events-none absolute bottom-2 left-4 right-4 text-[13px] text-soft">
            <PictureCredit />
            <p className="flex flex-wrap gap-x-5"><span><i className="mr-1.5 inline-block size-2.5 bg-signal" />Attention: looks at other words</span><span><i className="mr-1.5 inline-block size-2.5 bg-think" />Feed-forward: works on each word</span><span className="text-dim">{trace?.passes.length ? 'Taller means a bigger change. Recorded data, slowed down.' : 'Ask a question to fill this with real data.'}</span></p>
          </div>
        )}
      </div>
      <Tour />
      {(tour === null || tour === 4) && <Answer generated={f.generated} />}
    </main>
  )
}
