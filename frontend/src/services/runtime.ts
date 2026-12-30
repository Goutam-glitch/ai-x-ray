import type { InferenceSession, Tensor as OrtTensor } from 'onnxruntime-web/wasm'
import { Tokenizer } from '@huggingface/tokenizers'
import { MAX_NEW, MAX_QUESTION_TOKENS, MODEL, TOP } from './models'
import { solveSum } from './sums'
import type { Pass, Token } from './trace'
import type { Source } from './wiki'

type Ort = { Tensor: typeof OrtTensor }
export type Started = { tokens: Token[]; promptLength: number; asked: [number, number]; tokenizeMs: number; emb: Float32Array; given: string }
export interface Sink {
  start(s: Started): void
  pass(p: Pass, token: Token | null, answer: string): void
  stopped(): boolean | Promise<boolean>
}
export class TooLong extends Error {}

const PHRASE = 8
/**
 * Would adding `next` get stuck in a loop? Either a whole phrase appears again, or the last few tokens
 * are repeated straight away. Shorter repeats further apart are allowed, because long names need them.
 */
export function repeats(out: number[], next: number): boolean {
  const all = [...out, next]
  const n = all.length
  for (let p = 2; p < PHRASE; p++) {
    const times = p === 2 ? 3 : 2
    if (n >= p * times && all.slice(n - p * (times - 1)).every((t, k) => all[n - p * times + k] === t)) return true
  }
  const tail = all.slice(-PHRASE)
  if (tail.length < PHRASE) return false
  for (let i = 0; i + PHRASE <= out.length; i++) if (tail.every((t, k) => out[i + k] === t)) return true
  return false
}

/** Text placed before a normal question: the wrapper the model was trained with. Keep in step with chat() in model/build.py. */
const BEFORE = '<|im_start|>system\nYou are a helpful AI assistant named SmolLM, trained by Hugging Face<|im_end|>\n<|im_start|>user\n'
/**
 * Used only when someone greets the AI or asks about it. Small models invent a name when merely told theirs,
 * and which name differs between computers, so sample replies are not enough: the app also writes the start of
 * the reply (see opening) and the model continues it. Using it for every question makes the name leak into unrelated answers.
 */
const INTRO = '<|im_start|>system\nYou are AI X-Ray, a helpful AI assistant that shows people how AI works.<|im_end|>\n'
  + '<|im_start|>user\nwho are you<|im_end|>\n<|im_start|>assistant\nI am AI X-Ray. I show people how AI works.<|im_end|>\n'
  + '<|im_start|>user\n'
export function isAboutAI(q: string): boolean {
  return /\b(your|ur) name\b|\b(who|what)('?s|\s+is|\s+are|\s+r)\s+(you|u)\b|\b(about|introduce|describe) (yourself|urself)\b|\bcall (you|u)\b|\bwho (made|created|built|trained|developed) (you|u)\b|^\s*are you\b|^\s*(hi+|hello|hey+|namaste)\b[\s\w!.,]{0,12}$/i.test(q)
}
/** The first words of a reply about the AI itself, written by the app. */
export function opening(q: string): string {
  return !isAboutAI(q) ? '' : /^\s*(hi+|hello|hey+|namaste)\b/i.test(q) ? 'Hello! I am AI X-Ray' : 'I am AI X-Ray'
}
const AFTER = '<|im_end|>\n<|im_start|>assistant\n'

/** Tokenizer, model and the generation loop. No browser APIs, so the tests run the same code. */
export class Runtime {
  private tok: Tokenizer
  private stop: Set<number>
  constructor(private ort: Ort, private session: InferenceSession, tokJson: object, tokConfig: object) {
    this.tok = new Tokenizer(tokJson as never, tokConfig as never)
    this.stop = new Set(['<|im_end|>', '<|endoftext|>'].map((s) => this.encode(s)[0]))
  }
  encode(s: string): number[] { return Array.from(this.tok.encode(s, { add_special_tokens: false }).ids, Number) }
  decode(ids: number[], skip = false): string { return !ids.length ? '' : this.tok.decode(ids, { skip_special_tokens: skip, clean_up_tokenization_spaces: false }) }
  prompt(question: string, source: Source | null = null) {
    const given = source ? '' : opening(question) || (solveSum(question) ?? '')
    const a = this.encode((!source && isAboutAI(question) ? INTRO : BEFORE) + (source ? `Use this text to answer.\n${source.text}\n\nQuestion: ` : '')), q = this.encode(question), b = [...this.encode(AFTER), ...(given ? this.encode(given) : [])]
    return { ids: [...a, ...q, ...b], asked: [a.length, a.length + q.length] as [number, number], given }
  }

  async run(question: string, sink: Sink, source: Source | null = null, limit = MAX_NEW): Promise<'complete' | 'limit' | 'stopped'> {
    const { ort } = this
    const t0 = performance.now()
    const { ids, asked, given } = this.prompt(question, source)
    const tokenizeMs = performance.now() - t0
    if (asked[1] - asked[0] > MAX_QUESTION_TOKENS) throw new TooLong()

    const ints = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [v.length])
    const sum = !source && !isAboutAI(question) && solveSum(question) !== null
    const probe = ints(Array.from({ length: MODEL.layers + 1 }, (_, i) => i))
    const empty = () => new ort.Tensor('float32', new Float32Array(0), [MODEL.layers, MODEL.kv, 0, MODEL.hidden / MODEL.heads])
    let k: OrtTensor = empty(), v: OrtTensor = empty()
    let feed = ids
    let from = 0
    const out: number[] = []
    for (;;) {
      const t = performance.now()
      const r = await this.session.run({ ids: ints(feed), probe, past_k: k, past_v: v })
      const ms = performance.now() - t
      k = r.k; v = r.v
      if (from === 0) sink.start({ tokens: ids.map((id) => this.token(id)), promptLength: ids.length, asked, tokenizeMs, given, emb: r.emb.data as Float32Array })
      const lensId = r.lens_id.data as Int32Array
      const ranked = Array.from(lensId.subarray(MODEL.layers * TOP, (MODEL.layers + 1) * TOP))
      // Small models get stuck in loops. Take the best guess that does not repeat a phrase.
      const choice = Math.max(0, ranked.findIndex((id) => this.stop.has(id) || !repeats(out, id)))
      const next = ranked[choice]
      // A sum is already answered. One pass is recorded so the network can still be explored.
      const done = sum || this.stop.has(next)
      if (!done) out.push(next)
      sink.pass({
        from, size: feed.length, ms, attn: r.attn.data as Float32Array, resid: r.resid.data as Float32Array,
        dAttn: r.d_attn.data as Float32Array, dFfn: r.d_ffn.data as Float32Array, ffn: r.ffn.data as Float32Array,
        lensId, lensP: r.lens_p.data as Float32Array, lensText: Array.from(lensId, (id) => this.decode([id])), choice,
      }, done ? null : this.token(next), given + this.decode(out, true).replace(/\uFFFD+$/, ''))
      if (done) return 'complete'
      if (out.length >= limit) return 'limit'
      if (await sink.stopped()) return 'stopped'
      from += feed.length
      feed = [next]
    }
  }
  private token(id: number): Token { return { id, text: this.decode([id]) } }
}
