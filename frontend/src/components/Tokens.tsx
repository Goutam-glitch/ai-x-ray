import type { Token } from '../services/trace'

const visible = (s: string) => s.replace(/ /g, '·').replace(/\n/g, '↵')
export function Tokens({ tokens, shown = tokens.length, active, onPick }: {
  tokens: Token[]; shown?: number; active?: number; onPick?: (i: number) => void
}) {
  return (
    <ol className="flex flex-wrap gap-1">
      {tokens.slice(0, shown).map((t, i) => {
        const body = <><span className="block text-[13px]">{visible(t.text)}</span><span className="block text-[11px] text-dim">{t.id}</span></>
        const cls = `num block border px-1.5 py-0.5 text-left ${active === i ? 'border-signal' : 'border-line'}`
        return (
          <li key={i} title={`Characters ${t.start} to ${t.end}`}>
            {onPick ? <button className={`${cls} hover:border-soft`} aria-pressed={active === i} onClick={() => onPick(i)}>{body}</button> : <span className={cls}>{body}</span>}
          </li>
        )
      })}
    </ol>
  )
}
