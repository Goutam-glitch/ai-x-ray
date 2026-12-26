import { useEffect, useRef, useState } from 'react'
import { duration } from '../animations/schedule'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { STAGES } from '../services/trace'

function Timeline() {
  const { segments, seek, status } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const total = segments.length ? duration(segments) : 1
  // Written straight to the DOM: this changes every frame and must not re-render React.
  useEffect(() => {
    const sync = () => {
      const t = useStore.getState().playhead
      if (input.current) input.current.value = String(t)
      if (fill.current) fill.current.style.transform = `scaleX(${t / total})`
    }
    sync()
    return useStore.subscribe(sync)
  }, [total])
  return (
    <div className="relative h-8 min-w-0 flex-1">
      <div className="absolute inset-x-0 top-0 h-2 bg-raised"><div ref={fill} className="h-full origin-left bg-signal" style={{ transform: 'scaleX(0)' }} /></div>
      {segments.map((s) => (
        <span key={s.stage} className="absolute top-0 h-3 border-l border-soft pl-1 pt-3 text-[11px] leading-4 text-dim max-sm:text-transparent" style={{ left: `${(s.start / total) * 100}%` }}>
          <span className="num">{STAGES.find((x) => x.id === s.stage)!.n}</span>
        </span>
      ))}
      <input ref={input} type="range" min={0} max={total} step={0.01} defaultValue={0} disabled={!segments.length || status.kind !== 'idle'} aria-label="Processing timeline"
        onChange={(e) => {
          // Read first: pausing triggers sync(), which rewrites this input's value.
          const t = Number(e.target.value)
          useStore.setState({ playing: false, pos: null })
          seek(t)
        }}
        className="absolute inset-x-0 -top-1.5 h-5 w-full cursor-pointer opacity-0 focus-visible:opacity-40" />
    </div>
  )
}

export function Dock() {
  const { ask, stop, status, error, segments, playing, toggle, replay } = useStore()
  const [q, setQ] = useState('')
  const idle = status.kind === 'idle'
  const can = idle && segments.length > 0
  const text = status.kind === 'loading' ? `Getting the model ready, ${Math.round(status.share * 100)}% of ${MODEL.megabytes} MB. This is only needed the first time.`
    : status.kind === 'preparing' ? 'Starting the model. This takes a few seconds.'
    : status.kind === 'searching' ? 'Looking on Wikipedia' : status.kind === 'reading' ? 'Reading your question' : status.kind === 'writing' ? 'Writing the answer' : null
  return (
    <footer className="border-t border-line bg-panel px-4 pb-4 pt-3">
      <div className="mb-3 flex items-start gap-3">
        <button className="btn w-20 shrink-0" disabled={!can} onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
        <button className="btn shrink-0" disabled={!can} onClick={replay}>Replay</button>
        <div className="min-w-0 flex-1 pt-2.5"><Timeline /></div>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); ask(q) }}>
        <label className="sr-only" htmlFor="q">Your question</label>
        <input id="q" value={q} onChange={(e) => setQ(e.target.value)} maxLength={600} autoComplete="off" placeholder="Ask something short, such as: What is your name?"
          className="min-w-0 flex-1 border border-edge bg-ink px-3 py-2 placeholder:text-dim" />
        {status.kind === 'writing' ? <button type="button" className="btn shrink-0" onClick={stop}>Stop</button>
          : <button className="btn-primary shrink-0" disabled={!idle || !q.trim()}>{idle ? 'Ask' : status.kind === 'loading' ? `${Math.round(status.share * 100)}%` : 'Wait'}</button>}
      </form>
      {text && (
        <div role="status" className="mt-2 text-sm text-soft">{text}
          {status.kind === 'loading' && <div className="mt-1 h-1 bg-raised"><div className="h-full bg-signal" style={{ width: `${status.share * 100}%` }} /></div>}</div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-sample">{error}</p>}
    </footer>
  )
}
