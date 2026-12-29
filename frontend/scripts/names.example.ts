import fs from 'node:fs'
import * as ort from 'onnxruntime-web/wasm'
import { it } from 'vitest'
import { MODEL } from '../src/services/models'
import { Runtime } from '../src/services/runtime'
const sys = (s: string) => `<|im_start|>system\n${s}<|im_end|>\n`
const ex = (q: string, a: string) => `<|im_start|>user\n${q}<|im_end|>\n<|im_start|>assistant\n${a}<|im_end|>\n`
const S = 'You are AI X-Ray, a helpful AI assistant that shows people how AI works.'
const E = ex('who are you', 'I am AI X-Ray. I show people how AI works.')
const JP = ex('What is the capital of Japan?', 'The capital of Japan is Tokyo.')
const PLAIN = 'You are a helpful AI assistant.'
const SELF = ['whats your name', 'What is your name?', 'who are you', 'Who are you?', 'hi, what should I call you?', 'tell me about yourself', 'who made you?', 'are you chatgpt', 'hi', 'hello']
const OTHER = ['What is the capital of France?', 'Why is the sky blue?', 'Write one sentence about dogs.', 'What is 2 + 2?', 'who is the president of india', 'what is python', 'give me 3 fruits', 'how do plants make food', 'What is the capital of Karnataka?', 'translate hello to French']
const T: [string, string, string[]][] = [
  ['S1', sys(S) + E, SELF],
  ['S2', sys(S) + E + ex('tell me about yourself', 'I am AI X-Ray, a small AI model. I run in your browser and show people how AI works.'), SELF],
  ['S3', sys(S) + ex('tell me about yourself', 'I am AI X-Ray, a small AI model. I run in your browser and show people how AI works.') + E, SELF],
  ['N0', sys('You are a helpful AI assistant named SmolLM, trained by Hugging Face'), OTHER],
  ['N1', sys(PLAIN), OTHER],
  ['N2', sys(PLAIN) + JP, OTHER],
  ['N3', sys(S) + JP, OTHER],
]
it('names', async () => {
  const dir = `public/model/${MODEL.id}/`
  const json = (f: string) => JSON.parse(fs.readFileSync(dir + f, 'utf8'))
  ort.env.wasm.numThreads = 1
  const rt = new Runtime(ort, await ort.InferenceSession.create(new Uint8Array(Buffer.concat(json('manifest.json').parts.map((p: string) => fs.readFileSync(dir + p))))), json('tokenizer.json'), json('tokenizer_config.json'))
  for (const [k, before, Q] of T) {
    let ok = 0
    const lines: string[] = []
    for (const [i, q] of Q.entries()) {
      rt.prompt = (x: string) => { const a = rt.encode(before), b = rt.encode(x), c = rt.encode('<|im_end|>\n<|im_start|>assistant\n'); return { ids: [...a, ...b, ...c], asked: [a.length, a.length + b.length] } }
      let ans = ''
      await rt.run(q, { start() {}, pass: (_p, _t, a) => { ans = a }, stopped: () => false }, null, 36)
      if ((Q === SELF) === ans.includes('X-Ray')) ok++; void i
      lines.push(`NM ${MODEL.id} ${k} | ${q} -> ${ans.replace(/\n/g, ' ')}`)
    }
    console.log(`NM ${MODEL.id} ${k} SCORE ${ok}/${Q.length}\n${lines.join('\n')}`)
  }
}, 900_000)
