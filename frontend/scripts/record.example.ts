import fs from 'node:fs'
import * as ort from 'onnxruntime-web/wasm'
import { expect, it } from 'vitest'
import { pack, unpack } from '../src/services/example'
import { MODEL } from '../src/services/models'
import { Runtime } from '../src/services/runtime'
import type { Trace } from '../src/services/trace'

/** Records the example visitors see before they download the model. Run with: npm run example */
it('records the example run', async () => {
  const dir = `public/model/${MODEL.id}/`
  const json = (f: string) => JSON.parse(fs.readFileSync(dir + f, 'utf8'))
  ort.env.wasm.numThreads = 1
  const bytes = Buffer.concat(json('manifest.json').parts.map((p: string) => fs.readFileSync(dir + p)))
  const rt = new Runtime(ort, await ort.InferenceSession.create(new Uint8Array(bytes)), json('tokenizer.json'), json('tokenizer_config.json'))
  const question = 'What is the capital of France?'
  const t: Trace = { id: 'example', question, createdAt: Date.now(), tokenizeMs: 0, tokens: [], promptLength: 0, asked: [0, 0], emb: new Float32Array(), passes: [], answer: '', given: '', ended: null, source: null, example: true }
  t.ended = await rt.run(question, { start: (s) => Object.assign(t, s), pass: (p, token, answer) => { t.passes.push(p); if (token) t.tokens.push(token); t.answer = answer }, stopped: () => false }, null, 40)
  const file = pack(t)
  const back = unpack(file.slice().buffer)
  expect(back.answer).toBe(t.answer)
  expect(back.passes[1].resid).toEqual(t.passes[1].resid)
  expect(Math.abs(back.passes[0].attn[500] - t.passes[0].attn[500])).toBeLessThan(1e-4)
  fs.writeFileSync(dir + 'example.bin', file)
  console.log(`example: ${t.answer} (${(file.length / 1e6).toFixed(1)} MB)`)
}, 300_000)
