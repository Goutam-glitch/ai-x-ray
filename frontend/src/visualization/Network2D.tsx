import { useFrameState } from '../hooks/useFrameState'
import { percent } from '../components/Common'
import { frameAt } from '../animations/schedule'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { chosen, guesses, label } from '../services/trace'
import { blockDepth } from './layout'

/** The run as a list: one row per block with its best guess so far. Works without WebGL. */
export function Network2D() {
  const { trace, block, openBlock } = useStore()
  const { pass } = useFrameState()
  const reached = useStore((s) => (s.trace && s.segments.length ? Math.floor((frameAt(s.playhead, s.segments, s.trace).front - blockDepth(0)) / (blockDepth(1) - blockDepth(0))) : -1))
  const p = trace?.passes[pass]
  return (
    <div className="h-full overflow-auto px-4 pb-4 pt-16">
      <p className="mb-2 text-sm text-soft">{p ? 'Each block’s best guess for the next token. Click a block to look inside.' : 'Ask a question to see what each block contributes.'}</p>
      <ol>
        {Array.from({ length: MODEL.layers }, (_, l) => {
          const g = p && l <= reached ? guesses(p, l + 1)[0] : null
          const final = g && p && g.id === chosen(p).id
          return (
            <li key={l}>
              <button onClick={() => openBlock(block === l ? null : l)} aria-pressed={block === l}
                className={`num grid w-full grid-cols-[4.5rem_minmax(0,9rem)_1fr_3rem] items-center gap-3 border-b px-2 py-1 text-left text-[13px] ${block === l ? 'border-signal bg-raised' : 'border-line hover:bg-raised'}`}>
                <span className={l === reached ? 'text-signal' : 'text-soft'}>Block {l + 1}</span>
                <span className={`truncate ${final ? 'text-signal' : ''}`}>{g ? label(g) : ''}</span>
                <span className="h-1.5 bg-raised">{g && <span className={`block h-full ${final ? 'bg-signal' : 'bg-edge'}`} style={{ width: `${g.p * 100}%` }} />}</span>
                <span className="text-right">{g ? percent(g.p) : ''}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
