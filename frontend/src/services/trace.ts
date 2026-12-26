import type { ModelSpec } from './models'

/**
 * Where a piece of information came from. Every stage carries one, and the UI always shows it.
 *  measured   computed on this device for this input
 *  structure  a fact about the architecture; the animation timing is an educational simulation
 *  sample     hand-written demonstration data, never model output
 *  none       needs model weights that are not loaded
 */
export type Provenance = 'measured' | 'structure' | 'sample' | 'none'

export type StageId =
  | 'input' | 'tokens' | 'embeddings' | 'transformer'
  | 'attention' | 'prediction' | 'response' | 'explain'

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

export interface Token { id: number; text: string; start: number; end: number }
export interface Step { chosen: string; candidates: { text: string; p: number }[] }
export interface Explanation {
  concepts: { term: string; note: string }[]
  fromInput: string[]
  assumptions: string[]
  unsupported: string[]
}

/** One recorded run. Engines produce it; every view only reads it. */
export interface Trace {
  id: string
  question: string
  createdAt: number
  model: ModelSpec
  kind: 'live' | 'sample'
  tokens: Token[]
  tokenizeMs: number
  steps: Step[]
  answer: string | null
  explanation: Explanation | null
  provenance: Record<StageId, Provenance>
}

/** Phase 3 adds an engine that runs real weights behind this same interface. */
export interface InferenceEngine { run(question: string, model: ModelSpec): Promise<Trace> }
