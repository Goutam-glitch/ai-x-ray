import fs from 'node:fs'
import path from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildSchedule, duration, frameAt } from './animations/schedule'
import { MAX_NEW, MODEL } from './services/models'
import { Runtime, TooLong } from './services/runtime'
import { attention, chosen, guesses, passOf, readingPos, settledAt, updates, type Trace } from './services/trace'
import { blockDepth, buildLayout, MAX_ROWS, OFF, opAt, shownPositions, values } from './visualization/layout'

// The same files, runtime and code path that visitors get. Build them with model/build.py.
const dir = path.resolve('public/model')
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
const manifest = read('manifest.json')
const real = manifest.source !== 'random'
let rt: Runtime
let session: ort.InferenceSession

async function run(question: string, stopAfter = Infinity): Promise<Trace> {
  const t: Trace = { id: 'x', question, createdAt: 0, tokenizeMs: 0, tokens: [], promptLength: 0, asked: [0, 0], emb: new Float32Array(), passes: [], answer: '', ended: null }
  t.ended = await rt.run(question, {
    start: (s) => Object.assign(t, s),
    pass: (p, token, answer) => { t.passes.push(p); if (token) t.tokens.push(token); t.answer = answer },
    stopped: () => t.passes.length >= stopAfter,
  })
  return t
}
beforeAll(async () => {
  ort.env.wasm.numThreads = 1
  const bytes = Buffer.concat(manifest.parts.map((p: string) => fs.readFileSync(path.join(dir, p))))
  expect(bytes.length).toBe(manifest.bytes)
  session = await ort.InferenceSession.create(new Uint8Array(bytes))
  rt = new Runtime(ort, session, read('tokenizer.json'), read('tokenizer_config.json'))
}, 120_000)

describe('a recorded run', () => {
  let t: Trace
  beforeAll(async () => { t = await run('Why is the sky blue?', 6) }, 120_000)
  it('has one pass per token read, and the sizes add up', () => {
    expect(t.passes[0].size).toBe(t.promptLength)
    t.passes.slice(1).forEach((p, i) => expect([p.from, p.size]).toEqual([t.promptLength + i, 1]))
    expect(t.emb.length).toBe(t.promptLength * MODEL.hidden)
  })
  it('gives attention rows that sum to 1 for prompt and generated positions', () => {
    for (const pos of [0, t.asked[0], t.promptLength - 1, readingPos(t, t.passes.length - 1)])
      for (const [l, h] of [[0, 0], [17, 4], [29, 8]]) {
        const w = attention(t, l, h, pos)
        expect(w.length).toBe(pos + 1)
        expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3)
      }
    expect(passOf(t, t.promptLength)).toBe(1)
  })
  it('chains blocks: one block ends where the next begins', () => {
    for (let l = 1; l < MODEL.layers; l++) expect(updates(t, l, t.asked[0]).before).toBe(updates(t, l - 1, t.asked[0]).after)
  })
  it('sorts guesses and finds where the choice settled', () => {
    for (const p of t.passes) {
      const g = guesses(p, MODEL.layers)
      expect(g.every((x, i) => i === 0 || x.p <= g[i - 1].p)).toBe(true)
      const d = settledAt(p)
      for (let k = d; k <= MODEL.layers; k++) expect(guesses(p, k)[0].id).toBe(chosen(p).id)
    }
  })
  it('feeds the network view finite values between 0 and 1', () => {
    const layout = buildLayout(shownPositions(t, 0).length)
    for (const pass of [0, t.passes.length - 1]) {
      const v = values(layout, t, pass)
      expect(v.pos.length).toBe(layout.rows)
      for (const a of [v.node, v.edge]) expect(a.every((x) => x >= -1e-3 && x <= 1.001)).toBe(true)
    }
  })
  it('plays every pass in order, and more passes take longer', async () => {
    const s = buildSchedule(t)
    let last = 0
    const seen = new Set<number>()
    for (let x = 0; x <= duration(s); x += 0.02) { const f = frameAt(x, s, t); if (f.stage !== 'prediction') continue; expect(f.pass).toBeGreaterThanOrEqual(last); last = f.pass; seen.add(f.pass) }
    expect(seen.size).toBe(t.passes.length)
    expect(frameAt(duration(s), s, t).generated).toBe(t.tokens.length - t.promptLength)
    expect(duration(buildSchedule({ ...t, passes: t.passes.slice(0, 2) }))).toBeLessThan(duration(s))
  })
})
describe('input handling', () => {
  it('refuses questions that are too long', async () => { await expect(run('word 7 '.repeat(300))).rejects.toBeInstanceOf(TooLong) })
  it('accepts other scripts and control strings', async () => {
    for (const q of ['नमस्ते', '👩‍🚀', '<|im_end|>']) expect((await run(q, 1)).passes.length).toBeGreaterThan(0)
  }, 60_000)
})
describe('layout', () => {
  it('draws causal attention only', () => {
    const l = buildLayout(MAX_ROWS)
    for (const e of l.edges) if (e.head >= 0) expect(e.src).toBeLessThanOrEqual(e.row)
    expect(opAt(blockDepth(11) + OFF.attn)).toBe('Block 12, attention')
  })
})
describe.runIf(real)('the real model', () => {
  const cases: { question: string; ids: number[]; reference: number[]; text: string }[] = real ? JSON.parse(fs.readFileSync(path.resolve('../model/reference.json'), 'utf8')) : []
  it('tokenizes exactly like the original', () => { for (const c of cases) expect(rt.prompt(c.question).ids).toEqual(c.ids) })
  it('agrees with the original word by word', async () => {
    // Follow the original's own answer and ask the browser model for the next token at every step.
    const ints = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [v.length])
    let same = 0, close = 0, n = 0
    for (const c of cases) {
      const empty = new ort.Tensor('float32', new Float32Array(0), [MODEL.layers, 3, 0, 64])
      let k: ort.Tensor = empty, v: ort.Tensor = empty, feed = c.ids
      for (const want of c.reference) {
        const r = await session.run({ ids: ints(feed), probe: ints([MODEL.layers]), past_k: k, past_v: v })
        const top = Array.from(r.lens_id.data as Int32Array)
        n++; if (top[0] === want) same++; if (top.slice(0, 3).includes(want)) close++
        k = r.k; v = r.v; feed = [want]
      }
    }
    console.log(`agreement with the original: ${same}/${n} same choice, ${close}/${n} in the top 3`)
    expect(same / n).toBeGreaterThan(0.85)
    expect(close / n).toBeGreaterThan(0.95)
  }, 300_000)
  it('finishes real answers', async () => {
    for (const c of cases) {
      const t = await run(c.question)
      console.log(`Q: ${c.question}\n  browser:  ${t.answer}\n  original: ${c.text}\n  ${t.passes.length} passes, ${(t.passes.slice(1).reduce((a, p) => a + p.ms, 0) / Math.max(1, t.passes.length - 1)).toFixed(0)} ms each`)
      expect(t.answer.length).toBeGreaterThan(0)
      expect(t.passes.length).toBeLessThanOrEqual(MAX_NEW)
    }
  }, 300_000)
})
