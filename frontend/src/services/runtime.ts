import type { InferenceSession, Tensor as OrtTensor } from 'onnxruntime-web/wasm'
import { Tokenizer } from '@huggingface/tokenizers'
import { MAX_NEW, MAX_QUESTION_TOKENS, MODEL } from './models'
import type { Pass, Token } from './trace'

type Ort = { Tensor: typeof OrtTensor }
export type Started = { tokens: Token[]; promptLength: number; asked: [number, number]; tokenizeMs: number; emb: Float32Array }
export interface Sink {
  start(s: Started): void
  pass(p: Pass, token: Token | null, answer: string): void
  stopped(): boolean | Promise<boolean>
}
export class TooLong extends Error {}

const BEFORE = '<|im_start|>system\nYou are a helpful AI assistant named SmolLM, trained by Hugging Face<|im_end|>\n<|im_start|>user\n'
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
  decode(ids: number[], skip = false): string { return this.tok.decode(ids, { skip_special_tokens: skip, clean_up_tokenization_spaces: false }) }
  prompt(question: string) {
    const a = this.encode(BEFORE), q = this.encode(question), b = this.encode(AFTER)
    return { ids: [...a, ...q, ...b], asked: [a.length, a.length + q.length] as [number, number] }
  }

  async run(question: string, sink: Sink): Promise<'complete' | 'limit' | 'stopped'> {
    const { ort } = this
    const t0 = performance.now()
    const { ids, asked } = this.prompt(question)
    const tokenizeMs = performance.now() - t0
    if (asked[1] - asked[0] > MAX_QUESTION_TOKENS) throw new TooLong()

    const ints = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [v.length])
    const probe = ints(Array.from({ length: MODEL.layers + 1 }, (_, i) => i))
    const empty = () => new ort.Tensor('float32', new Float32Array(0), [MODEL.layers, 3, 0, MODEL.hidden / MODEL.heads])
    let k: OrtTensor = empty(), v: OrtTensor = empty()
    let feed = ids
    let from = 0
    const out: number[] = []
    for (;;) {
      const t = performance.now()
      const r = await this.session.run({ ids: ints(feed), probe, past_k: k, past_v: v })
      const ms = performance.now() - t
      k = r.k; v = r.v
      if (from === 0) sink.start({ tokens: ids.map((id) => this.token(id)), promptLength: ids.length, asked, tokenizeMs, emb: r.emb.data as Float32Array })
      const lensId = r.lens_id.data as Int32Array
      const next = lensId[MODEL.layers * r.lens_id.dims[1]]
      const done = this.stop.has(next)
      if (!done) out.push(next)
      sink.pass({
        from, size: feed.length, ms, attn: r.attn.data as Float32Array, resid: r.resid.data as Float32Array,
        dAttn: r.d_attn.data as Float32Array, dFfn: r.d_ffn.data as Float32Array, ffn: r.ffn.data as Float32Array,
        lensId, lensP: r.lens_p.data as Float32Array, lensText: Array.from(lensId, (id) => this.decode([id])),
      }, done ? null : this.token(next), this.decode(out, true).replace(/\uFFFD+$/, ''))
      if (done) return 'complete'
      if (out.length >= MAX_NEW) return 'limit'
      if (await sink.stopped()) return 'stopped'
      from += feed.length
      feed = [next]
    }
  }
  private token(id: number): Token { return { id, text: this.decode([id]) } }
}
