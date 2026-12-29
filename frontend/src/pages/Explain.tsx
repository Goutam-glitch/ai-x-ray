import type { ReactNode } from 'react'
import { Bars, Brand, percent, Rows } from '../components/Common'
import { Tokens } from '../components/Tokens'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { attention, chosen, guesses, label, outputTokens, passOf, settledAt, type Trace } from '../services/trace'

const Block = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <section className="grid gap-x-8 gap-y-3 border-t border-line py-6 md:grid-cols-[15rem_1fr]">
    <div><h2 className="font-semibold">{title}</h2>{note && <p className="mt-1 text-sm text-soft">{note}</p>}</div><div className="max-w-[68ch]">{children}</div>
  </section>
)

/** Attention from every answer position to each of the user's tokens, averaged over blocks and heads. */
function wordsRead(t: Trace) {
  const from = Array.from({ length: t.passes.length }, (_, i) => t.promptLength - 1 + i)
  const sum = new Float64Array(t.asked[1] - t.asked[0])
  for (const pos of from) if (passOf(t, pos) < t.passes.length)
    for (let l = 0; l < MODEL.layers; l++) for (let h = 0; h < MODEL.heads; h++) {
      const w = attention(t, l, h, pos)
      for (let i = 0; i < sum.length; i++) sum[i] += w[t.asked[0] + i]
    }
  const total = sum.reduce((a, b) => a + b, 0) || 1
  return Array.from(sum, (x, i) => ({ key: i, text: label(t.tokens[t.asked[0] + i]), p: x / total, on: true })).sort((a, b) => b.p - a.p).slice(0, 8)
}

function Report({ trace }: { trace: Trace }) {
  const steps = trace.passes.slice(0, outputTokens(trace))
  const unsure = steps.map((p, i) => ({ i, g: guesses(p, MODEL.layers) })).filter((x) => x.g[0].p < 0.5).sort((a, b) => a.g[0].p - b.g[0].p).slice(0, 6)
  return (
    <>
      <p className="text-soft">{trace.question}</p>
      <h1 className="mb-8 mt-2 max-w-[48ch] whitespace-pre-wrap text-2xl font-medium leading-snug">{trace.answer || 'The model returned an empty answer.'}</h1>
      {trace.ended === 'limit' && <p className="-mt-5 mb-8 text-sm text-soft">Cut off at the token limit, so it may end mid-sentence.</p>}
      <Block title="Your words, by attention" note="Which of your tokens the answer read most."><Bars items={wordsRead(trace)} />
        <p className="mt-3 text-sm text-soft">Share of the attention given to your question, averaged over every block, head and output token. It shows where the model looked, not what caused the answer.</p></Block>
      <Block title="Where it was unsure" note="Tokens whose top choice had less than half the probability.">
        {unsure.length === 0 ? <p>Every token had a top choice above 50%. That means the wording was predictable. It does not mean the answer is true.</p> : (
          <ul className="grid gap-2">{unsure.map(({ i, g }) => (
            <li key={i} className="num text-[13px]"><span className="text-signal">{label(g[0])}</span> {percent(g[0].p)}<span className="text-soft">, ahead of {g.slice(1, 4).map((x) => `${label(x)} ${percent(x.p)}`).join(', ')}</span></li>
          ))}</ul>)}
      </Block>
      <Block title="When each token was settled" note={`The block after which the final choice stayed on top, out of ${MODEL.layers}.`}>
        <ul className="grid gap-1">{steps.map((p, i) => {
          const d = settledAt(p)
          return <li key={i} className="num grid grid-cols-[7rem_1fr_2rem] items-center gap-2 text-[13px]"><span className="truncate">{label(chosen(p))}</span><span className="h-1.5 bg-raised"><span className="block h-full bg-signal" style={{ width: `${(d / MODEL.layers) * 100}%` }} /></span><span className="text-right">{d}</span></li>
        })}</ul>
      </Block>
      <Block title="What the model received"><Tokens tokens={trace.tokens.slice(...trace.asked)} /></Block>
      <Block title="Evidence and sources">{trace.source ? <>
        <p><a className="text-signal underline" href={trace.source.url} target="_blank" rel="noreferrer">{trace.source.title}, Wikipedia</a></p>
        <blockquote className="mt-2 border-l border-edge pl-3 text-soft">{trace.source.text}</blockquote>
        <p className="mt-3">The model was given this passage to read (CC BY-SA). It may be the wrong article, and a small model can misread it, so compare the two yourself.</p></>
        : <p>None. The model answered from its training alone. Turn on “Check facts on Wikipedia” in the workspace to give it a passage to read.</p>}</Block>
      <Block title="Confidence"><p>No score is shown. Token probability measures how likely a word is, not whether a statement is true.</p></Block>
      <Block title="Model limits"><Rows items={[['Model', MODEL.name], ['Parameters', MODEL.params]]} />
        <p className="mt-3 text-soft">Leading assistants are many times larger. Expect wrong facts, weak arithmetic and little skill outside English.</p></Block>
      <Block title="What this page is not"><p>It does not reveal reasoning. It reports measurements from one run.</p></Block>
    </>
  )
}

export default function Explain() {
  const trace = useStore((s) => s.trace)
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between border-b border-line px-5 py-2.5"><Brand /><a className="text-sm text-soft hover:text-text" href="#/workspace">Back to workspace</a></header>
      <main className="mx-auto max-w-5xl px-5 py-10">
        {trace?.ended ? <Report trace={trace} /> : (
          <><h1 className="text-3xl font-medium">{trace ? 'The model is still writing' : 'No run to explain yet'}</h1><p className="my-3 text-soft">{trace ? 'Come back when the answer is finished.' : 'Ask a question in the workspace first.'}</p>
            <a className="btn-primary inline-block" href="#/workspace">Open workspace</a></>
        )}
      </main>
    </div>
  )
}
