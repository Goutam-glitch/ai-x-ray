import { describe, expect, it } from 'vitest'
import { buildSchedule, duration, frameAt } from './animations/schedule'
import { sampleEngine, structureEngine } from './services/engines'
import { DEFAULT_MODEL as m } from './services/models'
import { tokenize } from './services/tokenizer'
import { buildLayout, MAX_ROWS, opAt, blockX, OFF } from './visualization/layout'

describe('tokenizer', () => {
  it('matches known GPT-2 ids', async () => {
    expect((await tokenize('Hello world')).tokens.map((t) => t.id)).toEqual([15496, 995])
  })
  it.each(['Why is the sky blue?', 'नमस्ते दुनिया', '👩‍🚀 ok', '<|endoftext|>'])('offsets cover the input: %s', async (s) => {
    const { tokens } = await tokenize(s)
    expect(tokens.at(-1)!.end).toBe(s.length)
    tokens.forEach((t, i) => expect(t.start).toBe(i ? tokens[i - 1].end : 0))
  })
})
describe('engines', () => {
  it('never invents output for a live question', async () => {
    const t = await structureEngine.run('Hi there', m)
    expect([t.answer, t.explanation, t.steps]).toEqual([null, null, []])
    expect(t.provenance.prediction).toBe('none')
  })
  it('labels sample output as sample', async () => {
    const t = await sampleEngine.run('', m)
    expect(t.kind).toBe('sample')
    expect([t.provenance.prediction, t.provenance.response, t.provenance.explain]).toEqual(['sample', 'sample', 'sample'])
    for (const s of t.steps) {
      expect(s.candidates.reduce((a, c) => a + c.p, 0)).toBeLessThanOrEqual(1)
      expect(s.candidates[0].text).toBe(s.chosen)
    }
  })
})
describe('schedule', () => {
  it('is ordered, gapless and ends with every token generated', async () => {
    const t = await sampleEngine.run('', m)
    const s = buildSchedule(t)
    s.forEach((x, i) => expect(x.start).toBe(i ? s[i - 1].end : 0))
    expect(frameAt(duration(s), s, t).generated).toBe(t.steps.length)
  })
  it('only moves forward through the first pass', async () => {
    const t = await structureEngine.run('a b c', m)
    const s = buildSchedule(t)
    let last = -Infinity
    for (let x = 0; x <= duration(s); x += 0.05) { const f = frameAt(x, s, t).front; expect(f).toBeGreaterThanOrEqual(last); last = f }
  })
})
describe('layout', () => {
  it('has causal attention only and caps rows', () => {
    const l = buildLayout(m, 50)
    expect(l.rows).toBe(MAX_ROWS)
    expect(l.nodes.filter((n) => n.kind === 'head').length).toBe(m.layers * m.heads * MAX_ROWS)
    for (const e of l.edges) if (e.attn) expect(e.a[2]).toBeLessThanOrEqual(e.b[2])
  })
  it('names operations at the depth where they are drawn', () => {
    expect(opAt(blockX(2) + OFF.attn, m)).toBe('Block 3, self-attention')
    expect(opAt(blockX(5) + OFF.ffn, m)).toBe('Block 6, feed-forward')
  })
})
