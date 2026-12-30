import { useEffect } from 'react'
import { save } from '../services/device'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'

const STEPS: { title: string; text: string; show: () => void }[] = [
  { title: 'This is an AI model, opened up', text: 'You are looking at a real answer, recorded earlier. The question was cut into small pieces called tokens. AI reads those, not letters.', show: () => useStore.getState().goTo('tokens') },
  { title: 'Words become numbers', text: 'Each token is swapped for a long list of numbers. From here on, the AI only does maths on them.', show: () => useStore.getState().goTo('embeddings') },
  { title: `The numbers go through ${MODEL.layers} blocks`, text: 'The big word is what the AI would say next if it stopped at this block. Watch it change from nonsense to the real answer.', show: () => { const s = useStore.getState(); s.goTo('transformer'); s.seek(s.segments[3].start); useStore.setState({ playing: !matchMedia('(prefers-reduced-motion: reduce)').matches }) } },
  { title: 'Look inside one block', text: 'The panel shows whether this block changed the guess, and which words it looked back at. You can click any block.', show: () => useStore.getState().openBlock(MODEL.layers - 5) },
  { title: 'Pick a word, then repeat', text: 'The AI takes its best guess, adds it to the answer and goes through every block again. Now ask your own question below.', show: () => useStore.getState().goTo('prediction') },
]

export function Tour() {
  const step = useStore((s) => s.tour)
  const setTour = useStore((s) => s.setTour)
  useEffect(() => { if (step !== null) STEPS[step].show() }, [step])
  if (step === null) return null
  const last = step === STEPS.length - 1
  const close = () => { save('toured', true); setTour(null); useStore.getState().openBlock(null) }
  return (
    <section aria-label="Guided tour" className="shrink-0 border-t border-signal bg-raised px-4 py-3">
      <div className="flex items-baseline justify-between gap-3"><h2 className="font-semibold">{STEPS[step].title}</h2><span className="num text-[13px] text-soft">{step + 1}/{STEPS.length}</span></div>
      <p className="mt-1 max-w-[70ch] text-sm">{STEPS[step].text}<span className="lg:hidden"> On a small screen, the panel is further down the page.</span></p>
      <div className="mt-3 flex gap-2">
        {step > 0 && <button className="btn" onClick={() => setTour(step - 1)}>Back</button>}
        <button className="btn-primary !py-1.5" onClick={() => (last ? close() : setTour(step + 1))}>{last ? 'Finish' : 'Next'}</button>
        {!last && <button className="px-2 text-sm text-soft hover:text-text" onClick={close}>Skip</button>}
      </div>
    </section>
  )
}
