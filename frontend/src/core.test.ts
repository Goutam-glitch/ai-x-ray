import fs from 'node:fs'
import path from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { beforeAll, describe, expect, it } from 'vitest'
import { buildSchedule, duration, frameAt } from './animations/schedule'
import { MAX_NEW, MODEL } from './services/models'
import { isAboutAI } from './services/about'
import { unsupported } from './services/check'
import { factAsked, pickClaim, placeAsked, readDate, wordAsked } from './services/facts'
import { resolve } from './services/followup'
import { repeats, Runtime, TooLong } from './services/runtime'
import { pictureAt, SLOT, usable } from './services/pictures'
import { solveSum } from './services/sums'
import { fit, hasTopic, isFactual, passage, related, trim } from './services/wiki'
import { attention, chosen, guesses, passOf, readingPos, settledAt, updates, type Trace } from './services/trace'
import { blockDepth, buildLayout, MAX_ROWS, OFF, opAt, shownPositions, values } from './visualization/layout'

// The same files, runtime and code path that visitors get. Build them with model/build.py.
const dir = path.resolve('public/model', MODEL.id)
const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
const manifest = read('manifest.json')
const real = manifest.source !== 'random'
let rt: Runtime
let session: ort.InferenceSession

async function run(question: string, stopAfter = Infinity, limit = MAX_NEW): Promise<Trace> {
  const t: Trace = { id: 'x', question, createdAt: 0, tokenizeMs: 0, tokens: [], promptLength: 0, asked: [0, 0], emb: new Float32Array(), passes: [], answer: '', given: '', ended: null, source: null }
  t.ended = await rt.run(question, {
    start: (s) => Object.assign(t, s),
    pass: (p, token, answer) => { t.passes.push(p); if (token) t.tokens.push(token); t.answer = answer },
    stopped: () => t.passes.length >= stopAfter,
  }, null, limit)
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
      for (const [l, h] of [[0, 0], [17, 4], [MODEL.layers - 1, MODEL.heads - 1]]) {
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
describe('helpers', () => {
  it('always gives its name when asked, whatever the model does', async () => {
    for (const q of ['whats your name', 'who are you', 'tell me about yourself']) expect((await run(q, 2)).answer.startsWith('I am AI X-Ray')).toBe(true)
    expect((await run('hi', 2)).answer.startsWith('Hello! I am AI X-Ray')).toBe(true)
    expect((await run('What is the capital of France?', 1)).given).toBe('')
  }, 60_000)
  it('knows when a question is about the AI itself', () => {
    for (const q of ['whats your name', "what's ur name?", 'who are you', 'Who r u', 'tell me about yourself', 'who made you', 'hi', 'hello bro', 'are you chatgpt']) expect([q, isAboutAI(q)]).toEqual([q, true])
    for (const q of ['who is the president of india', 'what is python', 'hi how do plants make food', 'What is the capital of France?', 'what are your thoughts on cricket']) expect([q, isAboutAI(q)]).toEqual([q, false])
  })
  it('stops loops but leaves repeated names alone', () => {
    const phrase = [1, 2, 3, 4, 5, 6, 7, 8]
    expect(repeats([...phrase, 20, ...phrase.slice(0, 7)], 8)).toBe(true)
    expect(repeats([...phrase, 20, ...phrase.slice(0, 7)], 9)).toBe(false)
    expect(repeats([5, 1, 2, 3, 4, 1, 2, 3], 4)).toBe(true)
    expect(repeats([31, 32, 33, 34, 35, 9, 31, 32, 33, 34], 35)).toBe(false)
  })
  it('looks up facts, but not sums, greetings or writing tasks', () => {
    for (const q of ['who is mukesh ambani', 'What is the capital of France?', 'how do plants make food', 'ప్రధాన మంత్రి ఎవరు']) expect([q, isFactual(q)]).toEqual([q, true])
    for (const q of ['What is 2 + 2?', '45*3', 'hi', 'whats your name', 'write a poem about dogs']) expect([q, isFactual(q)]).toEqual([q, false])
    expect(hasTopic('write a poem about dogs')).toBe(true)
    expect(hasTopic('what is 12 x 7')).toBe(false)
    expect(related(['mukesh', 'ambani'], 'Mukesh Dhirubhai Ambani is a businessman')).toBe(true)
    expect(related(['purple', 'wombat', 'engine'], 'An engine is a machine')).toBe(false)
  })
  it('works out sums and nothing else', async () => {
    for (const [q, a] of [['What is 2 + 2?', '2 + 2 = 4'], ['45*3', '45*3 = 135'], ['20% of 500', '20% of 500 = 100'], ['what is 12 x 7', '12 x 7 = 84'], ['calculate (2+3)*4 - 6/2', '(2+3)*4 - 6/2 = 17'], ['1,000 divided by 8', '1,000 divided by 8 = 125'], ['0.1 + 0.2', '0.1 + 0.2 = 0.3']]) expect(solveSum(q)).toBe(a)
    for (const q of ['what is 9/11', 'who won in 2011', '5', 'what is python 3', '10/0', '2 +', 'hi']) expect([q, solveSum(q)]).toEqual([q, null])
    const t = await run('What is 2 + 2?')
    expect([t.answer, t.passes.length, t.ended]).toEqual(['2 + 2 = 4', 1, 'complete'])
  }, 60_000)
  it('picks the sentences that match the question', () => {
    const article = 'Karnataka is a state in the southwestern region of India. It was formed on 1 November 1956. It borders the Arabian Sea to the west. The economy is large and has many parts that this filler sentence talks about at some length without saying anything useful. Kannada is one of the classical languages.\n\n\n== Government ==\nThe capital and largest city of Karnataka is Bengaluru.\n== See also ==\nOther capital cities.'
    const p = passage(article, 'What is the capital of Karnataka?', 'Karnataka', 200)
    expect(p.best).toContain('Bengaluru')
    expect(p.text.startsWith('Karnataka is a state')).toBe(true)
    expect(p.text).toContain('Bengaluru')
    expect(p.text).not.toContain('==')
    expect(passage(article, 'when was karnataka formed', 'Karnataka', 200).best).toContain('1956')
    expect(passage('A. P. J. Abdul Kalam was an Indian scientist. He was president.', 'who is abdul kalam', 'A. P. J. Abdul Kalam').best).toContain('Abdul Kalam was an Indian scientist')
  })
  it('sends a question to the right database', () => {
    expect([wordAsked('what does resilient mean?'), wordAsked('define gravity'), wordAsked('meaning of life insurance policy')]).toEqual(['resilient', 'gravity', null])
    expect([placeAsked('weather in Kurnool today'), placeAsked('bangalore weather'), placeAsked("what's the weather"), placeAsked('temperature of the sun'), placeAsked('who is he')]).toEqual(['Kurnool', 'bangalore', '', null, null])
    const f = (q: string) => { const a = factAsked(q); return a && [a.of, a.props[0]] }
    expect(f('What is the population of India?')).toEqual(['India', 'P1082'])
    expect(f("india's population")).toEqual(['india', 'P1082'])
    expect(f('how old is mukesh ambani')).toEqual(['mukesh ambani', 'P569'])
    expect(f('when was mahatma gandhi born?')).toEqual(['mahatma gandhi', 'P569'])
    expect(f('who wrote Wings of Fire?')).toEqual(['Wings of Fire', 'P50'])
    expect(f('who invented the telephone')).toEqual(['telephone', 'P61'])
    expect(f('who founded microsoft?')).toEqual(['microsoft', 'P112'])
    expect(f('how do plants make food')).toBeNull()
  })
  it('reads database values carefully', () => {
    const c = (id: string, rank = 'normal', q: object = {}) => ({ rank, mainsnak: { datavalue: { value: { id } } }, qualifiers: q }) as never
    const at = (t: string) => ({ P585: [{ datavalue: { value: { time: t } } }] })
    expect(pickClaim([c('a'), c('b')], false)).toBeNull()
    expect(pickClaim([c('a'), c('b', 'preferred')], false)).toEqual(c('b', 'preferred'))
    expect(pickClaim([c('old', 'normal', { P582: [{}] }), c('now')], false)).toEqual(c('now'))
    expect(pickClaim([c('a', 'normal', at('+2011')), c('b', 'normal', at('+2020'))], true)).toEqual(c('b', 'normal', at('+2020')))
    expect([readDate({ time: '+1957-04-19T00:00:00Z', precision: 11 }), readDate({ time: '+2020-07-00T00:00:00Z', precision: 10 }), readDate({ time: '+1600-00-00T00:00:00Z', precision: 7 })]).toEqual(['19 April 1957', 'July 2020', null])
  })
  it('marks numbers and names that are not in the source', () => {
    const ref = 'Mukesh Ambani is an Indian businessman and chairman of Reliance Industries, worth 1,000 crore.'
    const found = (a: string) => unsupported(a, ref).map(([i, j]) => a.slice(i, j))
    expect(found('He is Mukesh Ambani, an actor from Hollywood since 2010. Later he led Reliance, worth 1000 crore.')).toEqual(['Hollywood', '2010'])
    expect(found("Mukesh Ambani's company is Reliance Industries.")).toEqual([])
  })
  it('understands questions that refer back', () => {
    expect(resolve('how old is he?', 'Mukesh Ambani')).toBe('how old is Mukesh Ambani?')
    expect(resolve('what is its population', 'India')).toBe("what is India's population")
    for (const [q, t] of [['how old is he?', null], ['is it raining', 'India'], ['who is Virat Kohli', 'India'], ['who wrote about her in Paris', 'X']] as const) expect(resolve(q, t)).toBeNull()
  })
  it('prefers the page that explains', () => {
    const q = 'why is the sky blue'
    expect(fit(q, { index: 2, title: 'Diffuse sky radiation', extract: 'Diffuse sky radiation is solar radiation. It is the reason the sky is blue.' })).toBeGreaterThan(fit(q, { index: 1, title: 'Sky blue', extract: 'Sky blue is a shade of light blue.' }))
  })
  it('says when no sentence answers the question', () => {
    expect(passage('Food is any substance consumed by an organism. Food usually comes from plants.', 'how do plants make food', 'Food').sure).toBe(false)
    const cup = passage('The 2011 Cricket World Cup was the tenth edition. It was hosted by three countries. India won the tournament, defeating Sri Lanka by 6 wickets in the final.', 'who won the 2011 cricket world cup', '2011 Cricket World Cup')
    expect([cup.sure, cup.best]).toEqual([true, 'India won the tournament, defeating Sri Lanka by 6 wickets in the final.'])
    expect(passage('The skeleton is a frame. An adult has about 206 bones. The human body is complex.', 'how many bones are in the human body', 'Human skeleton').best).toContain('206')
  })
  it('is not fooled by near misses', () => {
    expect(passage('In the 1929 novel Planetoid 127, events are identical.', 'how many planets are in the solar system', 'Fictional planets of the Solar System').sure).toBe(false)
    expect(passage('The Solar System is the Sun and its objects. It has eight planets.', 'how many planets are in the solar system', 'Solar System').best).toBe('It has eight planets.')
    expect(passage('Saturn is a planet and the second largest planet. Jupiter is the largest planet in the Solar System.', 'what is the largest planet', 'Planet').best).toContain('Jupiter is')
    expect(passage('Abraham and Chain discovered that some bacteria destroy penicillin.', 'who discovered penicillin', 'History of penicillin').sure).toBe(false)
  })
  it('uses only free pictures', () => {
    const info = { mime: 'image/jpeg', width: 900, height: 600, thumburl: 'x', descriptionurl: 'y', extmetadata: { LicenseShortName: { value: 'CC BY 3.0' } } }
    expect(usable('File:Dog.jpg', info)).toBe(true)
    expect(usable('File:Dog.jpg', { ...info, extmetadata: { LicenseShortName: { value: 'Fair use' } } })).toBe(false)
    expect(usable('File:Dog.jpg', { ...info, extmetadata: undefined as never })).toBe(false)
    expect(usable('File:Company logo.png', info)).toBe(false)
  })
  it('changes pictures slowly and the same way in both directions', () => {
    expect(SLOT).toBeGreaterThanOrEqual(1)
    const seq = Array.from({ length: 200 }, (_, i) => pictureAt(i * 0.1, 5)!.index)
    expect(new Set(seq).size).toBe(5)
    expect(Array.from({ length: 200 }, (_, i) => pictureAt((199 - i) * 0.1, 5)!.index).reverse()).toEqual(seq)
    expect(pictureAt(3, 0)).toBeNull()
  })
  it('cuts passages at a sentence', () => { expect(trim('One two three. Four five six. Seven', 32)).toBe('One two three. Four five six.') })
  it('gives the passage to the model but still marks only your words', () => {
    const { ids, asked } = rt.prompt('sky', { title: 'T', url: 'u', site: 'Wikipedia', text: 'Some passage.', best: '' })
    expect(rt.decode(ids.slice(...asked))).toBe('sky')
    expect(rt.decode(ids)).toContain('Some passage.')
  })
})
describe('layout', () => {
  it('draws causal attention only', () => {
    const l = buildLayout(MAX_ROWS)
    for (const e of l.edges) if (e.head >= 0) expect(e.src).toBeLessThanOrEqual(e.row)
    expect(opAt(blockDepth(11) + OFF.attn)).toBe('Block 12, attention')
  })
})
describe.runIf(real)('the real model', () => {
  const cases: { question: string; ids: number[]; reference: number[]; text: string }[] = real ? JSON.parse(fs.readFileSync(path.resolve(`../model/reference-${MODEL.id}.json`), 'utf8')) : []
  it('tokenizes exactly like the original', () => { for (const c of cases) if (!isAboutAI(c.question)) expect(rt.prompt(c.question).ids.slice(0, c.ids.length)).toEqual(c.ids) })
  it('agrees with the original word by word', async () => {
    // Follow the original's own answer and ask the browser model for the next token at every step.
    const ints = (v: number[]) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), [v.length])
    let same = 0, close = 0, n = 0
    for (const c of cases) {
      const empty = new ort.Tensor('float32', new Float32Array(0), [MODEL.layers, MODEL.kv, 0, 64])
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
  }, 900_000)
  it('draws a different network for a different prompt', async () => {
    // Same number of drawn tokens, so any difference comes from recorded values.
    const [a, b] = [await run('What is the capital of France?', 1), await run('Write one short poem about dogs.', 1)]
    const layout = buildLayout(MAX_ROWS)
    const [x, y] = [values(layout, a, 0).node, values(layout, b, 0).node]
    const heads = layout.nodes.flatMap((n, i) => (n.kind === 'head' && n.row > 0 ? [i] : []))
    const mean = (f: (i: number) => number) => heads.reduce((t, i) => t + f(i), 0) / heads.length
    const m = mean((i) => x[i])
    const guess = (t: Trace) => Array.from({ length: MODEL.layers }, (_, l) => guesses(t.passes[0], l + 1)[0].id)
    const changed = guess(a).filter((id, l) => id !== guess(b)[l]).length
    console.log(`two prompts: heads differ by ${mean((i) => Math.abs(x[i] - y[i])).toFixed(3)} on average (size spread ${Math.sqrt(mean((i) => (x[i] - m) ** 2)).toFixed(3)}, mean ${m.toFixed(3)}); ${changed} of ${MODEL.layers} block guesses differ`)
    expect(mean((i) => Math.abs(x[i] - y[i]))).toBeGreaterThan(0.02)
    expect(changed).toBeGreaterThan(MODEL.layers / 4)
  }, 120_000)
  it('knows its name, and does not bring it up otherwise', async () => {
    for (const q of ['whats your name', 'What is your name?', 'who are you', 'tell me about yourself', 'hi']) {
      const t = await run(q, Infinity, 40)
      console.log(`name check: ${q} -> ${t.answer}`)
      expect(t.answer).toContain('X-Ray')
    }
    for (const q of ['What is the capital of France?', 'Write one sentence about dogs.', 'who is the president of india']) expect((await run(q, Infinity, 40)).answer).not.toContain('X-Ray')
  }, 300_000)
  it('answers from the passage it was given', async () => {
    const text = 'Mukesh Dhirubhai Ambani (born 19 April 1957) is an Indian businessman who is the chairman and managing director of Reliance Industries, a Fortune Global 500 company and India\'s most valuable company by market value.'
    let answer = ''
    await rt.run('who is mukesh ambani', { start() {}, pass: (_p, _t, a) => { answer = a }, stopped: () => false }, { title: 'Mukesh Ambani', url: '', site: 'Wikipedia', text, best: '' }, 60)
    console.log(`passage check: ${answer}`)
    expect(answer).toMatch(/business|chairman|Reliance/i)
    expect(answer).not.toMatch(/actor/i)
  }, 300_000)
  it('finishes real answers', async () => {
    for (const c of cases) {
      const t = await run(c.question, Infinity, 60)
      console.log(`Q: ${c.question}\n  browser:  ${t.answer}\n  original: ${c.text}\n  ${t.passes.length} passes, ${(t.passes.slice(1).reduce((a, p) => a + p.ms, 0) / Math.max(1, t.passes.length - 1)).toFixed(0)} ms each`)
      expect(t.answer.length).toBeGreaterThan(0)
      expect(t.passes.length).toBeLessThanOrEqual(MAX_NEW)
    }
  }, 900_000)
})
