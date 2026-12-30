import { isLite } from './device'

export interface ModelSpec {
  id: string; name: string; layers: number; heads: number; kv: number; hidden: number; ffn: number
  vocab: number; params: string; megabytes: number; about: string
}
/** SmolLM2 Instruct by Hugging Face, Apache 2.0. model/build.py exports both with their internals exposed. */
export const MODELS: ModelSpec[] = [
  { id: '135m', name: 'SmolLM2 135M', layers: 30, heads: 9, kv: 3, hidden: 576, ffn: 1536, vocab: 49152, params: '135M', megabytes: 136, about: 'Small and quick. Often gets facts wrong.' },
  { id: '360m', name: 'SmolLM2 360M', layers: 32, heads: 15, kv: 5, hidden: 960, ffn: 2560, vocab: 49152, params: '360M', megabytes: 364, about: 'Better answers, about half the speed. For laptops on Wi-Fi.' },
]
const KEY = 'ai-x-ray.model'
/** One model per page load: the page reads the saved choice, the worker gets it as its name. */
function pick(): ModelSpec {
  let id: string | null | undefined
  try { id = typeof document === 'undefined' ? (globalThis as { process?: { env: Record<string, string> } }).process?.env.MODEL_ID ?? (globalThis as { name?: string }).name : localStorage.getItem(KEY) } catch { /* use the default */ }
  // Laptops get the better model unless the visitor chose otherwise. Phones get the small one.
  if (!id && typeof document !== 'undefined' && !isLite()) id = '360m'
  return MODELS.find((m) => m.id === id) ?? MODELS[0]
}
export const MODEL = pick()
export function switchModel(id: string) {
  try { localStorage.setItem(KEY, id) } catch { return }
  location.reload()
}
/** Feed-forward activity is averaged into this many groups per block (FFN_GROUPS in build.py). */
export const FFN_GROUPS = 8
export const TOP = 5
export const MAX_NEW = 150
export const MAX_NEW_LITE = 60
export const MAX_QUESTION_TOKENS = 160
