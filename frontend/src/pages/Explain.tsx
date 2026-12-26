import type { ReactNode } from 'react'
import { Brand, Rows, Tag } from '../components/Common'
import { Tokens } from '../components/Tokens'
import { useStore } from '../services/store'

const Block = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid gap-x-8 gap-y-2 border-t border-line py-6 md:grid-cols-[14rem_1fr]"><h2 className="font-semibold">{title}</h2><div className="max-w-[68ch]">{children}</div></section>
)
const List = ({ items }: { items: string[] }) => <ul className="grid gap-1.5">{items.map((x) => <li key={x}>{x}</li>)}</ul>

export default function Explain() {
  const { trace, loadSample } = useStore()
  const e = trace?.explanation
  return (
    <div className="min-h-dvh">
      <header className="flex items-center justify-between border-b border-line px-5 py-2.5"><Brand /><a className="text-sm text-soft hover:text-text" href="#/workspace">Back to workspace</a></header>
      <main className="mx-auto max-w-5xl px-5 py-10">
        {!trace ? (
          <><h1 className="text-3xl font-medium">No run to explain yet</h1><p className="my-3 text-soft">Trace a question in the workspace first, or look at the hand-written sample.</p>
            <div className="flex gap-2"><a className="btn-primary" href="#/workspace">Open workspace</a><button className="btn" onClick={loadSample}>Open the sample run</button></div></>
        ) : (
          <>
            <div className="mb-8">
              <p className="text-soft">{trace.question}</p>
              <h1 className="mt-2 max-w-[32ch] text-3xl font-medium leading-tight">{trace.answer ?? 'No answer was generated'}</h1>
              <div className="mt-4 flex items-start gap-3 text-sm text-soft"><Tag p={trace.provenance.response} />
                <p>{e ? 'Everything on this page except the token list was written by hand to show the layout. No model produced it.' : 'This version has no model weights, so there is no answer to explain. The sections below cover what is known.'}</p></div>
              {!e && <button className="btn mt-4" onClick={loadSample}>Open the sample run</button>}
            </div>
            <Block title="What the model received"><Tokens tokens={trace.tokens} /></Block>
            {e && <>
              <Block title="Important concepts"><dl className="grid gap-3">{e.concepts.map((c) => <div key={c.term}><dt className="font-medium">{c.term}</dt><dd className="text-soft">{c.note}</dd></div>)}</dl></Block>
              <Block title="Taken from the question"><List items={e.fromInput} /></Block>
              <Block title="Assumptions"><List items={e.assumptions} /></Block>
              <Block title="Unsupported or missing"><List items={e.unsupported} /></Block>
            </>}
            <Block title="Evidence and sources"><p>Retrieval is off, so no documents support this answer. Check important claims elsewhere.</p></Block>
            <Block title="Confidence"><p>Not shown. Token probability measures how likely a word is, not whether a statement is true, so it would mislead here.</p></Block>
            <Block title="Model limits"><Rows items={[['Model', trace.model.name], ['Parameters', trace.model.params], ['Context', `${trace.model.context.toLocaleString('en')} tokens`]]} />
              <p className="mt-3 text-soft">{trace.model.name} is small and continues text rather than following instructions. Expect wrong facts even once it is running.</p></Block>
            <Block title="What this page is not"><p>It does not reveal private reasoning. Attention and activations show where information moved, not why the model answered as it did.</p></Block>
          </>
        )}
      </main>
    </div>
  )
}
