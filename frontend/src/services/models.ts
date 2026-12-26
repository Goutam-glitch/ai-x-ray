export interface ModelSpec {
  id: string
  name: string
  layers: number
  heads: number
  hidden: number
  ffn: number
  vocab: number
  context: number
  params: string
  download: string
  status: 'architecture' | 'planned'
  note: string
}

/** Published architecture facts. No weights are loaded in Phase 1. */
export const MODELS: ModelSpec[] = [
  {
    id: 'distilgpt2', name: 'DistilGPT-2', layers: 6, heads: 12, hidden: 768, ffn: 3072,
    vocab: 50257, context: 1024, params: '82M', download: 'about 85 MB at 8-bit',
    status: 'architecture', note: 'Real tokenizer and architecture. Weights arrive in Phase 3.',
  },
  {
    id: 'smollm2-135m', name: 'SmolLM2 135M Instruct', layers: 30, heads: 9, hidden: 576, ffn: 1536,
    vocab: 49152, context: 8192, params: '135M', download: 'about 140 MB at 8-bit',
    status: 'planned', note: 'Follows instructions, so it can answer questions. Planned for Phase 3.',
  },
]
export const DEFAULT_MODEL = MODELS[0]
