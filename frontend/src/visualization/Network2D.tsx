import { useShallow } from 'zustand/react/shallow'
import type { ModelSpec } from '../services/models'
import type { Token } from '../services/trace'
import { frameAt } from '../animations/schedule'
import { useStore } from '../services/store'
import { blockX, OFF, X_BLOCKS, X_EMBED, xFinalNorm, xLogits } from './layout'

/** The same operations at the same depths as the 3D view, drawn as a flat schematic. */
export function Network2D({ model, tokens }: { model: ModelSpec; tokens: Token[] }) {
  const { front, close, focus } = useStore(useShallow((s) => {
    const f = s.trace ? frameAt(s.playhead, s.segments, s.trace) : null
    return { front: Math.round((f?.front ?? -1) * 20) / 20, close: !!f?.attentionCloseUp, focus: s.focusLayer }
  }))
  const setFocus = useStore((s) => s.focus)
  const box = (x: number, label: string, key: string, hot = false) => {
    const on = hot || (!close && front >= x - 0.1 && front < x + 0.45)
    const past = front >= x
    return (
      <span key={key} className={`border px-2 py-1 text-xs ${on ? 'border-signal bg-signal text-ink' : past ? 'border-edge text-text' : 'border-line text-dim'}`}>{label}</span>
    )
  }
  return (
    <div className="h-full overflow-auto p-5 pt-16">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {box(0, `${tokens.length || 'No'} tokens`, 't')}{box(X_EMBED, `Embedding, ${model.hidden} numbers each`, 'e')}
      </div>
      <ol className="grid gap-2">
        {Array.from({ length: model.layers }, (_, l) => {
          const x = blockX(l)
          return (
            <li key={l}>
              <button onClick={() => setFocus(focus === l ? null : l)} aria-pressed={focus === l}
                className={`flex w-full flex-wrap items-center gap-2 border p-2 text-left ${focus === l ? 'border-signal' : 'border-line hover:border-edge'}`}>
                <span className="w-16 text-sm">Block {l + 1}</span>
                {box(x + OFF.ln1, 'Norm', 'n1')}
                {box(x + OFF.attn, `Attention, ${model.heads} heads`, 'a', close && (focus ?? 0) === l)}
                {box(x + OFF.add1, 'Add', 'a1')}{box(x + OFF.ln2, 'Norm', 'n2')}
                {box(x + OFF.ffn, `Feed-forward, ${model.ffn}`, 'f')}{box(x + OFF.add2, 'Add', 'a2')}
              </button>
            </li>
          )
        })}
      </ol>
      <div className="mt-4 flex flex-wrap gap-2">
        {box(xFinalNorm(model.layers), 'Final norm', 'fn')}{box(xLogits(model.layers), `${model.vocab.toLocaleString('en')} vocabulary scores`, 'v')}
      </div>
      <progress className="sr-only" aria-label="Depth reached" max={xLogits(model.layers) - X_BLOCKS} value={Math.max(0, front - X_BLOCKS)} />
    </div>
  )
}
