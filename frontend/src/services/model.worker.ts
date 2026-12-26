import * as ort from 'onnxruntime-web/wasm'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { Runtime, TooLong, type Started } from './runtime'
import type { Pass, Token } from './trace'

export type ToWorker = { type: 'run'; question: string; base: string } | { type: 'stop' }
export type FromWorker =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'preparing' }
  | { type: 'start'; data: Started }
  | { type: 'pass'; pass: Pass; token: Token | null; answer: string }
  | { type: 'end'; reason: 'complete' | 'limit' | 'stopped' }
  | { type: 'error'; reason: 'long' | 'download' | 'run' }

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer)
let runtime: Runtime | null = null
let stop = false

async function load(base: string) {
  const get = async (path: string) => {
    const r = await fetch(base + path)
    if (!r.ok) throw new Error(`${path}: ${r.status}`)
    return r
  }
  const manifest: { version: string; bytes: number; parts: string[] } = await (await get('manifest.json')).json()
  // Storage can be missing or full. The model then simply downloads again next time.
  const name = `ai-x-ray-${manifest.version}`
  const cache = await caches.open(name).catch(() => null)
  if (cache) for (const k of await caches.keys()) if (k.startsWith('ai-x-ray-') && k !== name) await caches.delete(k)
  const bytes = new Uint8Array(manifest.bytes)
  let at = 0
  for (const part of manifest.parts) {
    const url = `${base}${part}?v=${manifest.version}`
    const hit = await cache?.match(url)
    const res = hit ?? (await get(`${part}?v=${manifest.version}`))
    const chunk = new Uint8Array(await res.arrayBuffer())
    bytes.set(chunk, at)
    at += chunk.length
    if (!hit) await cache?.put(url, new Response(chunk)).catch(() => {})
    post({ type: 'progress', loaded: at, total: manifest.bytes })
  }
  if (at !== manifest.bytes) throw new Error('incomplete download')
  const [tok, cfg] = await Promise.all(['tokenizer.json', 'tokenizer_config.json'].map(async (f) => (await get(`${f}?v=${manifest.version}`)).json()))
  post({ type: 'preparing' })
  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href }
  return new Runtime(ort, await ort.InferenceSession.create(bytes), tok, cfg)
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'stop') { stop = true; return }
  stop = false
  try { runtime ??= await load(data.base) } catch (e) { console.error(e); post({ type: 'error', reason: 'download' }); return }
  try {
    const reason = await runtime.run(data.question, {
      start: (s) => post({ type: 'start', data: s }, [s.emb.buffer as ArrayBuffer]),
      pass: (pass, token, answer) => post({ type: 'pass', pass, token, answer }, [pass.attn.buffer as ArrayBuffer]),
      // Yielding lets a stop message arrive between tokens.
      stopped: () => new Promise((r) => setTimeout(() => r(stop), 0)),
    })
    post({ type: 'end', reason })
  } catch (e) { console.error(e); post({ type: 'error', reason: e instanceof TooLong ? 'long' : 'run' }) }
}
