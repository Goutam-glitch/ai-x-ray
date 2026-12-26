import { useFrameState } from '../hooks/useFrameState'
import { MODELS } from '../services/models'
import { useStore } from '../services/store'
import { STAGES } from '../services/trace'
import { Tag } from './Common'

export function Sidebar() {
  const { trace, segments, sessions, goTo, ask, clearSessions, loadSample, busy } = useStore()
  const { stage } = useFrameState()
  const current = STAGES.findIndex((s) => s.id === stage)
  return (
    <aside aria-label="Model and pipeline" className="min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:border-r">
      <section className="border-b border-line p-4">
        <label className="mb-1.5 block text-sm font-semibold" htmlFor="model">Model</label>
        <select id="model" defaultValue={MODELS[0].id} className="w-full border border-edge bg-raised px-2 py-1.5 text-sm">
          {MODELS.map((m) => <option key={m.id} value={m.id} disabled={m.status === 'planned'}>{m.name}{m.status === 'planned' ? ' (planned)' : ''}</option>)}
        </select>
        <p className="mt-2 text-[13px] text-soft">{MODELS[0].note}</p>
      </section>
      <nav aria-label="Processing stages" className="border-b border-line py-3">
        <h2 className="px-4 pb-1.5 text-sm font-semibold">Pipeline</h2>
        <ol>
          {STAGES.map((s, i) => {
            const ready = segments.some((g) => g.stage === s.id)
            return (
              <li key={s.id}>
                <button disabled={!ready} onClick={() => goTo(s.id)} aria-current={i === current ? 'step' : undefined}
                  className={`flex w-full items-center gap-3 border-l-2 px-4 py-1.5 text-left text-sm ${i === current ? 'border-signal bg-raised' : 'border-transparent enabled:hover:bg-raised'} ${ready ? '' : 'text-dim'}`}>
                  <span className="num text-xs text-dim">{s.n}</span><span className="flex-1">{s.name}</span>
                  {trace && <Tag p={trace.provenance[s.id]} />}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>
      <section className="p-4">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Previous questions</h2>
          {sessions.length > 0 && <button className="text-[13px] text-soft hover:text-text" onClick={clearSessions}>Clear</button>}</div>
        {sessions.length === 0 && <p className="mt-1.5 text-[13px] text-soft">Questions you ask are kept in this browser only.</p>}
        <ul className="mt-1.5">{sessions.map((s) => (
          <li key={s.at}><button disabled={busy} onClick={() => ask(s.question)} className="w-full truncate py-1 text-left text-sm text-soft hover:text-text">{s.question}</button></li>
        ))}</ul>
        <button className="btn mt-3 w-full" disabled={busy} onClick={loadSample}>Open the sample run</button>
      </section>
    </aside>
  )
}
