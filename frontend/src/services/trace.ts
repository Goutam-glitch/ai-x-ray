import { MODEL, TOP } from './models'
import type { Source } from './wiki'

export type StageId = 'input' | 'tokens' | 'embeddings' | 'transformer' | 'attention' | 'prediction' | 'response' | 'explain'
export const STAGES: { id: StageId; n: string; name: string }[] = [
  { id: 'input', n: '01', name: 'User input' },
  { id: 'tokens', n: '02', name: 'Tokenization' },
  { id: 'embeddings', n: '03', name: 'Embeddings' },
  { id: 'transformer', n: '04', name: 'Transformer blocks' },
  { id: 'attention', n: '05', name: 'Attention' },
  { id: 'prediction', n: '06', name: 'Next token' },
  { id: 'response', n: '07', name: 'Response' },
  { id: 'explain', n: '08', name: 'Explanation' },
]

export interface Token { id: number; text: string }

/** Everything recorded from one run through the network. Pass 0 reads the prompt, later passes read one token each. */
export interface Pass {
  /** Position of the first token this pass read, and how many it read. */
  from: number
  size: number
  ms: number
  /** [layer, head, size, from + size] */
  attn: Float32Array
  /** Vector lengths. resid is [layer + 1, size]; the updates are [layer, size]. */
  resid: Float32Array
  dAttn: Float32Array
  dFfn: Float32Array
  /** [layer, size, FFN_GROUPS] mean absolute activity */
  ffn: Float32Array
  /** Top guesses for the last position after 0..layers blocks, [layer + 1, TOP]. The last row is the real output. */
  lensId: Int32Array
  lensP: Float32Array
  lensText: string[]
  /** Which guess was used. Above 0 when better-ranked ones would have repeated an earlier phrase. */
  choice: number
}
export interface Trace {
  id: string
  question: string
  createdAt: number
  tokenizeMs: number
  /** Prompt tokens followed by the generated ones. */
  tokens: Token[]
  promptLength: number
  /** Positions of the user's own words: [start, end). The rest is the chat wrapper. */
  asked: [number, number]
  /** Input vectors, [promptLength, hidden] */
  emb: Float32Array
  passes: Pass[]
  answer: string
  /** Start of the answer that the app wrote, not the model. Empty for normal questions. */
  given: string
  /** null while generating */
  ended: 'complete' | 'limit' | 'stopped' | null
  source: Source | null
  /** The full question the model got, when yours referred back to the last one. */
  meant?: string | null
  /** True for the ready-made run that ships with the site. */
  example?: boolean
}

const L = MODEL.layers
const H = MODEL.heads
export const passOf = (t: Trace, pos: number) => (pos < t.promptLength ? 0 : pos - t.promptLength + 1)
/** The position whose output chooses the next token in a pass. */
export const readingPos = (t: Trace, pass: number) => t.promptLength - 1 + pass

/** How much one position read from each earlier position, for one head. Sums to 1. */
export function attention(t: Trace, layer: number, head: number, pos: number): Float32Array {
  const p = t.passes[passOf(t, pos)]
  const T = p.from + p.size
  const at = ((layer * H + head) * p.size + (pos - p.from)) * T
  return p.attn.subarray(at, at + pos + 1)
}
export interface Guess { id: number; text: string; p: number }
/** Guesses after `depth` blocks. depth = MODEL.layers is the model's output. */
export function guesses(p: Pass, depth: number): Guess[] {
  return Array.from({ length: TOP }, (_, i) => ({ id: p.lensId[depth * TOP + i], text: p.lensText[depth * TOP + i], p: p.lensP[depth * TOP + i] }))
}
export const chosen = (p: Pass) => guesses(p, L)[p.choice]
/** First block after which the final choice stays the top guess. */
export function settledAt(p: Pass): number {
  const id = chosen(p).id
  if (p.choice > 0) return L
  let d = L
  while (d > 0 && p.lensId[(d - 1) * TOP] === id) d--
  return d
}
export function updates(t: Trace, layer: number, pos: number) {
  const p = t.passes[passOf(t, pos)]
  const i = layer * p.size + (pos - p.from)
  return { before: p.resid[i], attn: p.dAttn[i], ffn: p.dFfn[i], after: p.resid[i + p.size] }
}
export const outputTokens = (t: Trace) => t.tokens.length - t.promptLength
export const label = (t: Token) => t.text.replace(/<\|im_start\|>/, '<start>').replace(/<\|im_end\|>/, '<end>').replace(/ /g, '·').replace(/\n/g, '↵')
