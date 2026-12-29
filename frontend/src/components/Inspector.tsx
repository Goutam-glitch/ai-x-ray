import { useState, type ReactNode } from 'react'
import { useFrameState } from '../hooks/useFrameState'
import { MODEL as m } from '../services/models'
import { useStore } from '../services/store'
import { chosen, guesses, label, outputTokens, settledAt, STAGES, type StageId, type Trace } from '../services/trace'
import { AttentionView, BlockPanel } from './BlockPanel'
import { Guesses, Rows } from './Common'
import { Term } from './Term'
import { Tokens } from './Tokens'

const SIMPLE: Record<StageId, ReactNode> = {
  input: 'You typed a question. To the AI this is only text for now.',
  tokens: <>The text is cut into small pieces called <Term k="token">tokens</Term>. Each piece has a fixed number. A dot marks a space.</>,
  embeddings: <>Each token is swapped for a list of numbers, its <Term k="embedding" />. Similar words get similar numbers. Click a token to see its numbers.</>,
  transformer: <>The numbers go through {m.layers} <Term k="block">blocks</Term>. Each one adjusts them a little. The word shown on a block is what the AI would say if it stopped there.</>,
  attention: <>With <Term k="attention" />, each word looks back at earlier words to find what matters.</>,
  prediction: <>The AI gives every word it knows a chance and picks the best one. Then it makes another <Term k="pass" /> through all the blocks for the next word.</>,
  response: 'The chosen pieces are joined into the answer.',
  explain: 'See which of your words mattered most and where the AI was unsure.',
}
const TEXT: Record<StageId, { what: string; op: string }> = {
  input: { what: 'Your question arrives as plain text. The model cannot read letters, so nothing has been understood yet.', op: 'read string' },
  tokens: { what: 'A tokenizer cuts the text into pieces from a fixed vocabulary and swaps each piece for its number. A dot marks a space.', op: 'ids = tokenize(text)' },
  embeddings: { what: 'Each token number selects one row from a learned table. From here on the model works only with these numbers.', op: 'x = table[id]' },
  transformer: { what: 'Every question goes through every block. What changes is what each block does with it. Click a block to see.', op: 'x += attn(norm(x)); x += ffn(norm(x))' },
  attention: { what: 'Each head decides how much a token reads from the tokens before it. It can never look ahead.', op: 'softmax(QKᵀ / √d) · V' },
  prediction: { what: 'The newest position is scored against the whole vocabulary. The top token is added to the text and the model runs again.', op: 'next = argmax(softmax(x · tableᵀ))' },
  response: { what: 'The chosen tokens are joined back into readable text.', op: 'text = decode(ids)' },
  explain: { what: 'What the recorded run can and cannot tell you about this answer.', op: 'summarize(run)' },
}

/** All 576 numbers of one input vector as a grid. Blue is positive, white is negative. */
function Vector({ trace }: { trace: Trace }) {
  const [i, setI] = useState(0)
  const words = trace.tokens.slice(...trace.asked)
  const at = trace.asked[0] + Math.min(i, words.length - 1)
  const v = trace.emb.subarray(at * m.hidden, (at + 1) * m.hidden)
  const max = v.reduce((a, x) => Math.max(a, Math.abs(x)), 1e-9)
  return (
    <div className="grid gap-3">
      <Tokens tokens={words} active={i} onPick={setI} />
      <svg viewBox={`0 0 32 ${m.hidden / 32}`} role="img" aria-label={`The ${m.hidden} numbers for ${label(trace.tokens[at])}`} className="w-full bg-raised">
        {Array.from(v, (x, n) => <rect key={n} x={n % 32} y={Math.floor(n / 32)} width="0.9" height="0.9" className={x > 0 ? 'fill-signal' : 'fill-text'} opacity={Math.abs(x) / max} />)}
      </svg>
      <p className="num text-[13px] text-soft">[{Array.from(v.slice(0, 5), (x) => x.toFixed(3)).join(', ')}, …]</p>
    </div>
  )
}

function StageData({ stage, trace, shown, pass, generated }: { stage: StageId; trace: Trace; shown: number; pass: number; generated: number }) {
  const out = outputTokens(trace)
  const ms = trace.passes.reduce((a, p) => a + p.ms, 0)
  const later = trace.passes.slice(1)
  const rate = later.length ? (later.length * 1000) / later.reduce((a, p) => a + p.ms, 0) : null
  const block = useStore((s) => s.block) ?? Math.floor(m.layers / 2)
  const [near, setNear] = useState(block)
  switch (stage) {
    case 'input': return <Rows items={[['Characters', [...trace.question].length], ['Received', new Date(trace.createdAt).toLocaleTimeString()]]} />
    case 'tokens': return (
      <div className="grid gap-3"><Tokens tokens={trace.tokens.slice(...trace.asked)} shown={shown} />
        <Rows items={[['Your tokens', trace.asked[1] - trace.asked[0]], ['With chat wrapper', trace.promptLength], ['Time taken', `${trace.tokenizeMs.toFixed(1)} ms`], ['Vocabulary', m.vocab.toLocaleString('en')]]} />
        <details className="text-sm text-soft"><summary>Show the wrapper</summary><p className="my-2">These extra tokens go around every question. They tell the model how to reply. When you ask who it is, they also give it its name and the start of its reply.</p><Tokens tokens={trace.tokens.slice(0, trace.promptLength)} /></details></div>
    )
    case 'embeddings': return <Vector key={trace.id} trace={trace} />
    case 'transformer': return <Rows items={[['Blocks', m.layers], ['Heads per block', m.heads], ['Vector size', m.hidden], ['Feed-forward units', m.ffn.toLocaleString('en')], ['Parameters', m.params], ['First pass', `${Math.round(trace.passes[0].ms)} ms`]]} />
    case 'attention': return (
      <div className="grid gap-3"><label className="flex items-center gap-3 text-sm"><span className="num w-16">Block {near + 1}</span>
        <input type="range" className="flex-1 accent-signal" min={0} max={m.layers - 1} value={near} onChange={(e) => setNear(Number(e.target.value))} /></label>
        <AttentionView trace={trace} pass={pass} block={near} /></div>
    )
    case 'prediction': {
      const p = trace.passes[pass]
      const c = chosen(p)
      const settled = settledAt(p)
      return <div className="grid gap-3"><Guesses list={guesses(p, m.layers)} final={c.id} />
        <Rows items={[['Pass', `${pass + 1} of ${trace.passes.length}`], ['Chosen', label(c)], ['Time', `${Math.round(p.ms)} ms`], ['Settled after', settled === 0 ? 'the embedding' : `block ${settled}`]]} />
        {p.choice > 0 && <p className="text-sm text-soft">The top guess would have repeated an earlier phrase, so the next one was used.</p>}
        {label(c).startsWith('<end') && <p className="text-sm text-soft">This token means “finished”, so the model stopped here.</p>}</div>
    }
    default: return (
      <div className="grid gap-3"><p className="whitespace-pre-wrap">{trace.answer}</p>
        <Rows items={[['Output tokens', generated || out], ['Passes', trace.passes.length], ['Model time', `${(ms / 1000).toFixed(1)} s`], ['Speed', rate ? `${rate.toFixed(1)} tokens/s` : 'one pass only']]} />
        <a className="btn justify-self-start" href="#/explain">Open explanation</a></div>
    )
  }
}

export function Inspector() {
  const trace = useStore((s) => s.trace)
  const block = useStore((s) => s.block)
  const simple = useStore((s) => s.simple)
  const f = useFrameState()
  const ready = trace && trace.passes.length > 0 && f.stage
  return (
    <aside aria-label="Technical information" className="min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:border-l">
      {ready && block !== null ? <BlockPanel trace={trace} pass={f.pass} block={block} />
        : ready ? (
          <section className="grid gap-4 p-4">
            <div>
              <h2 className="text-base font-semibold">{STAGES.find((s) => s.id === f.stage)!.name}</h2>
              <div className="relative mt-2 text-sm text-soft">{simple ? SIMPLE[f.stage!] : TEXT[f.stage!].what}</div>
              {!simple && <code className="num mt-3 block border-l border-signal pl-3 text-[13px]">{TEXT[f.stage!].op}</code>}
            </div>
            <StageData stage={f.stage!} trace={trace} shown={f.shownTokens} pass={f.pass} generated={f.generated} />
          </section>
        ) : (
          <section className="p-4"><h2 className="text-base font-semibold">Nothing recorded yet</h2>
            <p className="mt-2 text-sm text-soft">Ask a question. The model answers it here in your browser, and every block it passes through is recorded so you can open it.</p>
            {block !== null && <p className="mt-3 text-sm">Block {block + 1} has nothing to show until then.</p>}</section>
        )}
    </aside>
  )
}
