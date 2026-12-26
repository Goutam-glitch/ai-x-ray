import { useFrameState } from '../hooks/useFrameState'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { STAGES } from '../services/trace'

export function Sidebar() {
  const { segments, sessions, goTo, ask, clearSessions, status, block } = useStore()
  const { stage } = useFrameState()
  const idle = status.kind === 'idle'
  return (
    <aside aria-label="Model and pipeline" className="min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:border-r">
      <section className="border-b border-line p-4">
        <h2 className="text-sm font-semibold">{MODEL.name}</h2>
        <p className="mt-1 text-[13px] text-soft">Runs on your device. The first question downloads {MODEL.download}, then your browser keeps it. It is a very small model and often gets facts wrong.</p>
      </section>
      <nav aria-label="Processing stages" className="border-b border-line py-3">
        <h2 className="px-4 pb-1.5 text-sm font-semibold">Pipeline</h2>
        <ol>
          {STAGES.map((s) => {
            const on = s.id === stage && block === null
            return (
              <li key={s.id}>
                <button disabled={!idle || !segments.length} onClick={() => goTo(s.id)} aria-current={on ? 'step' : undefined}
                  className={`flex w-full items-center gap-3 border-l-2 px-4 py-1.5 text-left text-sm disabled:text-dim ${on ? 'border-signal bg-raised' : 'border-transparent enabled:hover:bg-raised'}`}>
                  <span className="num text-xs text-dim">{s.n}</span>{s.name}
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
          <li key={s.at}><button disabled={!idle} onClick={() => ask(s.question)} className="w-full truncate py-1 text-left text-sm text-soft hover:text-text">{s.question}</button></li>
        ))}</ul>
      </section>
    </aside>
  )
}
