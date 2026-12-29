import { useFrameState } from '../hooks/useFrameState'
import { MODEL, MODELS, switchModel } from '../services/models'
import { useStore } from '../services/store'
import { STAGES } from '../services/trace'

export function Sidebar() {
  const { segments, sessions, goTo, ask, clearSessions, status, block, facts, photos, lite, simple, setOption } = useStore()
  const { stage } = useFrameState()
  const idle = status.kind === 'idle'
  return (
    <aside aria-label="Model and pipeline" className="min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:border-r">
      <section className="border-b border-line p-4">
        <label className="block text-sm font-semibold" htmlFor="model">Model</label>
        <select id="model" value={MODEL.id} disabled={!idle} onChange={(e) => switchModel(e.target.value)} className="mt-1.5 w-full border border-edge bg-raised px-2 py-1.5 text-sm">
          {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}, {m.megabytes} MB</option>)}
        </select>
        <p className="mt-2 text-[13px] text-soft">{MODEL.about} It downloads once, with your first question, and runs on your device.</p>
      </section>
      <section className="grid gap-2 border-b border-line p-4 text-sm">
        <h2 className="font-semibold">Options</h2>
        {([['simple', simple, 'Simple words', ''], ['facts', facts, 'Check facts on Wikipedia', 'Gives the AI a short passage to read before it answers.'], ['photos', photos, 'Show pictures', 'Pictures of your topic in the 3D view. Off in light mode.'], ['lite', lite, 'Light mode', 'For phones and older laptops: 2D view and shorter answers.']] as const).map(([k, on, name, note]) => (
          <label key={k} className="flex cursor-pointer items-start gap-2.5"><input type="checkbox" className="mt-1 accent-signal" checked={on} onChange={(e) => setOption(k, e.target.checked)} />
            <span>{name}{note && <span className="block text-[13px] text-soft">{note}</span>}</span></label>
        ))}
        <p className="text-[13px] text-dim">Facts and pictures send the main words of your question to Wikipedia and Openverse. Turn both off to keep questions on your device.</p>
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
