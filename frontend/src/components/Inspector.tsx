import { useState } from 'react'
import { useFrameState } from '../hooks/useFrameState'
import { useStore } from '../services/store'
import { STAGES, type StageId, type Step, type Trace } from '../services/trace'
import type { NetNode } from '../visualization/layout'
import { Rows, Tag, tagMeaning } from './Common'
import { Tokens } from './Tokens'

const TEXT: Record<StageId, { what: string; op: string }> = {
  input: { what: 'Your question arrives as plain text. The model cannot read letters, so nothing has been understood yet.', op: 'read string' },
  tokens: { what: 'A tokenizer cuts the text into pieces from a fixed vocabulary and swaps each piece for its number. A dot marks a space.', op: 'ids = bpe(text)' },
  embeddings: { what: 'Each token number selects one row from a learned table. A position vector is added so word order is not lost.', op: 'x = wte[id] + wpe[pos]' },
  transformer: { what: 'Every block runs the same two steps. Attention mixes information between tokens, then a feed-forward network works on each token alone. Both add their result to the residual stream.', op: 'x += attn(norm(x)); x += ffn(norm(x))' },
  attention: { what: 'Each head decides how much each token reads from the tokens before it. It can never look ahead.', op: 'softmax(QKᵀ / √d) · V' },
  prediction: { what: 'The last position is scored against every vocabulary entry. One token is chosen, added to the text, and the model runs again.', op: 'p = softmax(x · Wᵀ)' },
  response: { what: 'The chosen tokens are joined back into readable text.', op: 'text = decode(ids)' },
  explain: { what: 'The answer is checked against the input and any sources. This is not the model’s private reasoning.', op: 'compare answer, input, sources' },
}

function CausalMask({ trace }: { trace: Trace }) {
  const [row, setRow] = useState(Math.min(trace.tokens.length, 16) - 1)
  const toks = trace.tokens.slice(0, 16)
  const cell = Math.min(20, 270 / toks.length)
  return (
    <div className="grid gap-3">
      <p className="text-sm text-soft">Pick a token to see which tokens it is allowed to read.</p>
      <Tokens tokens={toks} active={row} onPick={(i) => { setRow(i); useStore.setState({ attentionRow: i, selected: null }) }} />
      <svg width={cell * toks.length} height={cell * toks.length} role="img" aria-label={`Token ${row + 1} can read tokens 1 to ${row + 1}`}>
        {toks.flatMap((_, r) => toks.map((__, c) => (
          <rect key={`${r}-${c}`} x={c * cell} y={r * cell} width={cell - 2} height={cell - 2}
            className={c > r ? 'fill-raised' : r === row ? 'fill-signal' : 'fill-edge'} />
        )))}
      </svg>
      <p className="text-sm text-soft">
        This grid is the causal mask: {row + 1} of {toks.length} {toks.length === 1 ? 'position' : 'positions'} readable. It shows permission, not strength. Real weights per layer and head arrive in Phase 5, and even those are not a full explanation of why a model answered as it did.
      </p>
    </div>
  )
}

export function Candidates({ step }: { step: Step }) {
  return (
    <ul className="grid gap-1.5">
      {step.candidates.map((c) => (
        <li key={c.text} className="num grid grid-cols-[6.5rem_1fr_3rem] items-center gap-2 text-[13px]">
          <span className={c.text === step.chosen ? 'text-text' : 'text-dim'}>{c.text.replace(/ /g, '·')}</span>
          <span className="h-2 bg-raised"><span className={`block h-full ${c.text === step.chosen ? 'bg-sample' : 'bg-edge'}`} style={{ width: `${c.p * 100}%` }} /></span>
          <span className="text-right">{Math.round(c.p * 100)}%</span>
        </li>
      ))}
    </ul>
  )
}

function NeedsModel({ what }: { what: string }) {
  const sample = useStore((s) => s.loadSample)
  return (
    <div className="border border-line p-3 text-sm">
      <p>{what}</p>
      <p className="mt-1 text-soft">Nothing is shown here because no model has run on your question.</p>
      <button className="btn mt-3" onClick={sample}>Open the sample run</button>
    </div>
  )
}

function StageData({ stage, trace, shown, generated }: { stage: StageId; trace: Trace; shown: number; generated: number }) {
  const m = trace.model
  switch (stage) {
    case 'input': return <Rows items={[['Characters', [...trace.question].length], ['Received', new Date(trace.createdAt).toLocaleTimeString()], ['Status', 'Accepted']]} />
    case 'tokens': return (
      <div className="grid gap-3"><Tokens tokens={trace.tokens} shown={shown} />
        <Rows items={[['Tokens', trace.tokens.length], ['Time taken', `${trace.tokenizeMs.toFixed(2)} ms`], ['Vocabulary', m.vocab.toLocaleString('en')], ['Tokenizer', 'GPT-2 BPE']]} /></div>
    )
    case 'embeddings': return (
      <div className="grid gap-3"><Rows items={[['Output shape', `${trace.tokens.length} × ${m.hidden}`], ['Numbers produced', (trace.tokens.length * m.hidden).toLocaleString('en')], ['Table size', `${m.vocab.toLocaleString('en')} × ${m.hidden}`]]} />
        <p className="text-sm text-soft">The vector values and their 3D map need model weights, so they are left out until Phase 4.</p></div>
    )
    case 'transformer': return <Rows items={[['Blocks', m.layers], ['Heads per block', m.heads], ['Width per head', m.hidden / m.heads], ['Residual width', m.hidden], ['Feed-forward width', m.ffn.toLocaleString('en')], ['Parameters', m.params]]} />
    case 'attention': return <CausalMask key={trace.id} trace={trace} />
    case 'prediction': {
      if (!trace.steps.length) return <NeedsModel what="Next-token probabilities need the model’s real output scores." />
      const i = Math.min(generated, trace.steps.length - 1)
      return <div className="grid gap-3"><p className="text-sm text-soft">Output token {i + 1} of {trace.steps.length}</p><Candidates step={trace.steps[i]} /></div>
    }
    default:
      if (trace.answer === null) return <NeedsModel what="There is no answer to show yet." />
      return <div className="grid gap-3"><p className="text-[17px]">{trace.answer}</p>
        <Rows items={[['Output tokens', trace.steps.length], ['Generation speed', 'Not measured']]} />
        <a className="btn justify-self-start" href="#/explain">Open explanation</a></div>
  }
}

const KIND: Record<NetNode['kind'], [string, string]> = {
  token: ['Token', 'One piece of your text, entering the network.'],
  embedding: ['Embedding', 'A group of values from this token’s vector.'],
  head: ['Attention head', 'Reads from this token and the ones before it, then writes what it found to the residual stream.'],
  ffn: ['Feed-forward units', 'Work on this token alone. No information moves between tokens here.'],
  norm: ['Layer norm', 'Rescales the vector so the next step receives values in a steady range.'],
  logit: ['Vocabulary scores', 'A group of vocabulary entries being scored as the possible next token.'],
}
function NodeDetails({ node, trace }: { node: NetNode; trace: Trace | null }) {
  const select = useStore((s) => s.select)
  const model = trace?.model
  const [title, text] = KIND[node.kind]
  const items: [string, string][] = []
  if (model && node.layer >= 0 && node.layer < model.layers) items.push(['Block', `${node.layer + 1} of ${model.layers}`])
  if (model && node.kind === 'head') items.push(['Head', `${node.unit + 1} of ${model.heads}`], ['Dimensions', `${model.hidden / model.heads}`])
  if (model && node.kind === 'ffn') items.push(['Drawn as', `16 nodes for ${model.ffn.toLocaleString('en')} units`])
  if (model && node.kind === 'embedding') items.push(['Drawn as', `12 nodes for ${model.hidden} values`])
  if (trace) items.push(['Position', `${node.row + 1}`], ['Token', JSON.stringify(trace.tokens[node.row]?.text ?? '')])
  items.push(['Activation', 'Needs model'])
  return (
    <section className="border-b border-line p-4">
      <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold">{title}</h2><button className="text-sm text-soft hover:text-text" onClick={() => select(null)}>Close</button></div>
      <p className="my-2 text-sm text-soft">{text}</p>
      <Rows items={items} />
    </section>
  )
}

export function Inspector() {
  const trace = useStore((s) => s.trace)
  const selected = useStore((s) => s.selected)
  const f = useFrameState()
  const stage = f.stage
  return (
    <aside aria-label="Technical information" className="min-h-0 overflow-y-auto border-line bg-panel max-lg:border-t lg:border-l">
      {selected && <NodeDetails node={selected} trace={trace} />}
      {trace && stage ? (
        <section className="grid gap-4 p-4">
          <div>
            <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold">{STAGES.find((s) => s.id === stage)!.name}</h2><Tag p={trace.provenance[stage]} /></div>
            <p className="mt-2 text-sm text-soft">{TEXT[stage].what}</p>
            <code className="num mt-3 block border-l border-signal pl-3 text-[13px]">{TEXT[stage].op}</code>
          </div>
          <StageData stage={stage} trace={trace} shown={f.shownTokens} generated={f.generated} />
          <p className="text-[13px] text-dim">{tagMeaning(trace.provenance[stage])}</p>
        </section>
      ) : (
        <section className="p-4"><h2 className="text-base font-semibold">Nothing running</h2>
          <p className="mt-2 text-sm text-soft">Ask a question to follow it through the network. Click any node to see what it does.</p></section>
      )}
    </aside>
  )
}
