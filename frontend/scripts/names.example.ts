import fs from 'node:fs'
import * as ort from 'onnxruntime-web/wasm'
import { it } from 'vitest'
import { MODEL } from '../src/services/models'
import { Runtime } from '../src/services/runtime'
const sys = (s: string) => `<|im_start|>system\n${s}<|im_end|>\n`
const ex = (q: string, a: string) => `<|im_start|>user\n${q}<|im_end|>\n<|im_start|>assistant\n${a}<|im_end|>\n`
const S = 'You are AI X-Ray, a helpful AI assistant that shows people how AI works.'
const C: Record<string, string> = {
  A: sys(S) + ex('Who are you?', 'I am AI X-Ray.'),
  B: sys(S) + ex('Who are you?', 'My name is AI X-Ray.'),
  C: sys('Your name is AI X-Ray. You are a helpful AI assistant.') + ex('Who are you?', 'I am AI X-Ray, your AI assistant.'),
  D: sys(S) + ex('Hi', 'Hello! I am AI X-Ray. How can I help you?'),
  E: sys(S) + ex('who are you', 'I am AI X-Ray. I show people how AI works.'),
}
const Q = ['whats your name', 'What is your name?', 'who are you', 'Who are you?', 'hi, what should I call you?', 'tell me about yourself', 'hi', 'What is the capital of France?', 'Why is the sky blue?', 'Write one sentence about dogs.', 'What is 2 + 2?', 'who is the president of india']
it('names', async () => {
  const dir = `public/model/${MODEL.id}/`
  const json = (f: string) => JSON.parse(fs.readFileSync(dir + f, 'utf8'))
  ort.env.wasm.numThreads = 1
  const rt = new Runtime(ort, await ort.InferenceSession.create(new Uint8Array(Buffer.concat(json('manifest.json').parts.map((p: string) => fs.readFileSync(dir + p))))), json('tokenizer.json'), json('tokenizer_config.json'))
  for (const [k, before] of Object.entries(C)) {
    let ok = 0
    const lines: string[] = []
    for (const [i, q] of Q.entries()) {
      rt.prompt = (x: string) => { const a = rt.encode(before), b = rt.encode(x), c = rt.encode('<|im_end|>\n<|im_start|>assistant\n'); return { ids: [...a, ...b, ...c], asked: [a.length, a.length + b.length] } }
      let ans = ''
      await rt.run(q, { start() {}, pass: (_p, _t, a) => { ans = a }, stopped: () => false }, null, 32)
      if (i < 6 === ans.includes('X-Ray') || i === 6) ok++
      lines.push(`NM ${MODEL.id} ${k} | ${q} -> ${ans.replace(/\n/g, ' ')}`)
    }
    console.log(`NM ${MODEL.id} ${k} SCORE ${ok}/${Q.length}\n${lines.join('\n')}`)
  }
}, 900_000)
