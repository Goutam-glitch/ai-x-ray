import type { Pass, Trace } from './trace'

/** A recorded run in one file: a JSON header, then numbers. Attention is stored in 16 bits to keep it small. */
const FIELDS = ['resid', 'dAttn', 'dFfn', 'ffn', 'lensP'] as const

export function pack(t: Trace): Uint8Array {
  const chunks: Uint8Array[] = []
  const put = (a: ArrayBufferView) => { chunks.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)); return (a as Float32Array).length }
  const head = {
    ...t, emb: put(t.emb),
    passes: t.passes.map((p) => ({
      ...p, attn: p.attn.length, lensId: Array.from(p.lensId),
      ...Object.fromEntries(FIELDS.map((f) => [f, put(p[f])])),
    })),
  }
  const small = t.passes.map((p) => Uint16Array.from(p.attn, (x) => Math.round(Math.min(1, Math.max(0, x)) * 65535)))
  small.forEach(put)
  const json = new TextEncoder().encode(JSON.stringify(head))
  const pad = (4 - ((json.length + 4) % 4)) % 4
  const size = 4 + json.length + pad + chunks.reduce((a, c) => a + c.length, 0)
  const out = new Uint8Array(size)
  new DataView(out.buffer).setUint32(0, json.length + pad, true)
  out.fill(32, 4 + json.length, 4 + json.length + pad)
  out.set(json, 4)
  let at = 4 + json.length + pad
  for (const c of chunks) { out.set(c, at); at += c.length }
  return out
}

export function unpack(buf: ArrayBuffer): Trace {
  const n = new DataView(buf).getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)))
  let at = 4 + n
  const floats = (len: number) => { const a = new Float32Array(buf.slice(at, at + len * 4)); at += len * 4; return a }
  const emb = floats(head.emb)
  const passes = head.passes.map((p: Record<string, never>) => ({ ...p, lensId: Int32Array.from(p.lensId), ...Object.fromEntries(FIELDS.map((f) => [f, floats(p[f])])) }))
  for (const p of passes) { const raw = new Uint16Array(buf.slice(at, at + p.attn * 2)); at += p.attn * 2; p.attn = Float32Array.from(raw, (x) => x / 65535) }
  return { ...head, emb, passes: passes as Pass[] }
}
