import { useId, useState } from 'react'

const MEANING = {
  token: 'A small piece of text: a word, part of a word, or a symbol. AI models read these instead of letters.',
  block: 'One processing step. Every question goes through all of them in order, and each one adjusts the numbers a little.',
  attention: 'How the AI looks back at earlier words to find the ones that matter for the current word.',
  head: 'One of several “readers” inside a block. Each looks back at the words in its own way.',
  'feed-forward': 'The part of a block that works on one word at a time, using patterns learned in training.',
  vector: 'A long list of numbers that stands for a word’s meaning at this point.',
  embedding: 'The starting list of numbers for a word, looked up in a table.',
  pass: 'One trip through all the blocks. Each trip produces one token of the answer.',
} as const

/** A word with a plain meaning that opens on tap. Its nearest positioned ancestor sets the width. */
export function Term({ k, children }: { k: keyof typeof MEANING; children?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} onBlur={() => setOpen(false)} className="border-b border-dotted border-signal text-inherit">{children ?? k}</button>
      {open && <span id={id} role="note" className="absolute inset-x-0 top-full z-20 mt-1 block border border-signal bg-raised px-3 py-2 text-[13px] font-normal text-text">{MEANING[k]}</span>}
    </>
  )
}
