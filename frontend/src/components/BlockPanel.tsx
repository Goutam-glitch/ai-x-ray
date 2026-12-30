import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { attention, chosen, guesses, label, readingPos, updates, type Trace } from '../services/trace'
import { Bars, Guesses, percent } from './Common'
import { Term } from './Term'

/** What one position read in one block: per head, then source by source. */
export function AttentionView({ trace, pass, block }: { trace: Trace; pass: number; block: number }) {
  const { head, pos, openBlock, simple } = useStore()
  const newest = readingPos(trace, pass)
  const at = Math.min(pos ?? newest, newest)
  const pick = (h: number | null, p: number | null) => useStore.setState({ head: h, pos: p })
  const choices = [...Array.from({ length: trace.asked[1] - trace.asked[0] }, (_, i) => trace.asked[0] + i), newest]
  const heads = Array.from({ length: MODEL.heads }, (_, h) => {
    const w = attention(trace, block, h, at)
    let best = 0
    w.forEach((x, i) => { if (x > w[best]) best = i })
    return { h, w, best }
  })
  const weights = head !== null ? heads[head].w : heads[0].w.map((_, i) => heads.reduce((a, x) => a + x.w[i], 0) / heads.length)
  const top = Array.from(weights, (p, i) => ({ i, p })).sort((a, b) => b.p - a.p).slice(0, 6)
  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm"><span className="text-soft">{simple ? 'Word doing the looking' : 'Token doing the reading'}</span>
        <select className="num w-full min-w-0 border border-edge bg-raised px-2 py-1 text-[13px]" value={at} onChange={(e) => pick(head, Number(e.target.value))}>
          {choices.map((p) => <option key={p} value={p}>{p === newest ? `${label(trace.tokens[p])} (newest, picks the next word)` : label(trace.tokens[p])}</option>)}
        </select></label>
      {!simple && <div className="grid grid-cols-3 gap-1">
        {heads.map(({ h, w, best }) => (
          <button key={h} aria-pressed={head === h} onClick={() => pick(head === h ? null : h, at === newest ? null : at)}
            className={`border px-1.5 py-1 text-left ${head === h ? 'border-signal' : 'border-line hover:border-soft'}`}>
            <span className="block text-[11px] text-dim">Head {h + 1}</span>
            <span className="num block truncate text-[13px]">{label(trace.tokens[best])}</span>
            <span className="num block text-[11px] text-soft">{Math.round(w[best] * 100)}%</span>
          </button>
        ))}
      </div>}
      <p className="text-sm text-soft">{simple && head === null ? 'It looked back most at:' : head === null ? `Average of all ${MODEL.heads} heads:` : `Head ${head + 1} read most from:`}</p>
      <Bars items={top.map(({ i, p }) => ({ key: i, text: `${label(trace.tokens[i])}${i === 0 ? ' (first)' : ''}`, p, on: i >= trace.asked[0] && i < trace.asked[1] }))} />
      <p className="text-[13px] text-dim">Blue marks your words. A high share for the first token usually means “nothing useful to look at here”. This shows where it looked, not why it answered as it did.</p>
      {useStore.getState().block === null && <button className="btn" onClick={() => openBlock(block)}>Look inside block {block + 1}</button>}
    </div>
  )
}

const share = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`

export function BlockPanel({ trace, pass, block }: { trace: Trace; pass: number; block: number }) {
  const { openBlock, pos, simple } = useStore()
  const p = trace.passes[pass]
  const newest = readingPos(trace, pass)
  const at = Math.min(pos ?? newest, newest)
  const u = updates(trace, block, at)
  const before = guesses(p, block)
  const after = guesses(p, block + 1)
  const final = chosen(p)
  const same = before[0].id === after[0].id
  const next = trace.tokens[newest + 1]
  return (
    <div>
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-panel px-4 py-3">
        <h2 className="flex-1 text-base font-semibold">Block {block + 1} <span className="font-normal text-soft">of {MODEL.layers}</span></h2>
        <button className="btn !px-2 !py-0.5" disabled={block === 0} aria-label="Previous block" onClick={() => openBlock(block - 1, null, pos)}>‹</button>
        <button className="btn !px-2 !py-0.5" disabled={block === MODEL.layers - 1} aria-label="Next block" onClick={() => openBlock(block + 1, null, pos)}>›</button>
        <button className="btn !px-2 !py-0.5" onClick={() => openBlock(null)}>Close</button>
      </div>
      <section className="grid gap-3 border-b border-line p-4">
        <h3 className="text-sm font-semibold">{simple ? 'What would the AI say next?' : 'Best guess for the next token'}</h3>
        <p className="text-sm text-soft">
          {same
            ? <>This block kept <b className="num font-normal text-text">{label(after[0])}</b> on top, moving it from {percent(before[0].p)} to {percent(after[0].p)}.</>
            : <>This block changed the top guess from <b className="num font-normal text-text">{label(before[0])}</b> to <b className="num font-normal text-text">{label(after[0])}</b>.</>}
          {' '}The model finally chose <b className="num font-normal text-signal">{next ? label(next) : label(final)}</b>.
        </p>
        <Guesses list={after} final={final.id} />
        <p className="text-[13px] text-dim">Read by running the model’s output layer early. Guesses in the first blocks are often nonsense.</p>
      </section>
      <section className="grid gap-2 border-b border-line p-4">
        <h3 className="text-sm font-semibold">What it did to <span className="num font-normal text-signal">{label(trace.tokens[at])}</span></h3>
        <ol className="grid gap-2 text-sm">
          <li className="relative"><b className="font-medium">1. <Term k="attention">Attention</Term></b> {simple ? <>looked back at earlier words and changed this one by {share(u.attn, u.before)}.</> : <>read other tokens and added a change {share(u.attn, u.before)} the size of the incoming vector.</>}</li>
          <li className="relative"><b className="font-medium">2. <Term k="feed-forward">Feed-forward</Term></b> {simple ? <>worked on this word alone and changed it by {share(u.ffn, u.before)}.</> : <>processed this token alone and added a change of {share(u.ffn, u.before)}.</>}</li>
        </ol>
        {!simple && <p className="num text-[13px] text-soft">vector length {u.before.toFixed(1)} → {u.after.toFixed(1)}</p>}
      </section>
      <section className="p-4"><h3 className="mb-3 text-sm font-semibold">{simple ? 'Which words it looked at' : 'What it read'}</h3><AttentionView trace={trace} pass={pass} block={block} /></section>
    </div>
  )
}
