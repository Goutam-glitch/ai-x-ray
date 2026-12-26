export interface ModelSpec {
  name: string; layers: number; heads: number; hidden: number; ffn: number
  vocab: number; params: string; download: string
}
/** SmolLM2-135M-Instruct, Apache 2.0. model/build.py exports it with its internals exposed. */
export const MODEL: ModelSpec = {
  name: 'SmolLM2 135M Instruct', layers: 30, heads: 9, hidden: 576, ffn: 1536,
  vocab: 49152, params: '135M', download: 'about 136 MB',
}
/** Feed-forward activity is averaged into this many groups per block (FFN_GROUPS in build.py). */
export const FFN_GROUPS = 8
export const TOP = 5
export const MAX_NEW = 64
export const MAX_QUESTION_TOKENS = 160
