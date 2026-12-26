import type { ModelSpec } from '../services/models'

/**
 * Geometry shared by the 3D and 2D views.
 *   x = depth through the network (the order in which operations run)
 *   y = units inside a component
 *   z = token position
 * The line y = 0 is the residual stream.
 */
export type NodeKind = 'token' | 'embedding' | 'head' | 'ffn' | 'norm' | 'logit'
export interface NetNode { kind: NodeKind; layer: number; row: number; unit: number; x: number; y: number; z: number; size: number }
export interface Edge { a: [number, number, number]; b: [number, number, number]; layer: number; row: number; attn: boolean }
export interface Layout { nodes: NetNode[]; edges: Edge[]; rows: number; xEnd: number }

export const MAX_ROWS = 10
const EMBED_UNITS = 12
const FFN_UNITS = 16
export const X_TOKEN = 0
export const X_EMBED = 1.3
export const X_BLOCKS = 2.6
export const BLOCK = 2.6
/** Offsets inside one block, in execution order (pre-norm, as in GPT-2). */
export const OFF = { ln1: 0.25, attn: 0.95, add1: 1.35, ln2: 1.5, ffn: 1.95, add2: 2.35 }
export const blockX = (l: number) => X_BLOCKS + l * BLOCK
export const xFinalNorm = (layers: number) => blockX(layers) + 0.2
export const xLogits = (layers: number) => blockX(layers) + 1.3
export const rowZ = (row: number, rows: number) => (row - (rows - 1) / 2) * 0.64

export function buildLayout(model: ModelSpec, tokenCount: number): Layout {
  const rows = Math.max(1, Math.min(MAX_ROWS, tokenCount))
  const nodes: NetNode[] = []
  const edges: Edge[] = []
  const col = (n: number, i: number, step: number) => (i - (n - 1) / 2) * step
  const xEnd = xLogits(model.layers)
  const add = (kind: NodeKind, layer: number, row: number, unit: number, x: number, y: number, size: number) =>
    nodes.push({ kind, layer, row, unit, x, y, z: rowZ(row, rows), size })

  for (let r = 0; r < rows; r++) {
    const z = rowZ(r, rows)
    add('token', -1, r, 0, X_TOKEN, 0, 0.2)
    for (let u = 0; u < EMBED_UNITS; u++) {
      const y = col(EMBED_UNITS, u, 0.17)
      add('embedding', -1, r, u, X_EMBED, y, 0.1)
      edges.push({ a: [X_TOKEN, 0, z], b: [X_EMBED, y, z], layer: -1, row: r, attn: false })
      edges.push({ a: [X_EMBED, y, z], b: [X_BLOCKS, 0, z], layer: -1, row: r, attn: false })
    }
    for (let l = 0; l < model.layers; l++) {
      const x = blockX(l)
      add('norm', l, r, 0, x + OFF.ln1, 0, 0.09)
      add('norm', l, r, 1, x + OFF.ln2, 0, 0.09)
      // Residual stream: runs straight past both sub-layers.
      edges.push({ a: [x, 0, z], b: [x + BLOCK, 0, z], layer: l, row: r, attn: false })
      for (let h = 0; h < model.heads; h++) {
        const y = col(model.heads, h, 0.17)
        add('head', l, r, h, x + OFF.attn, y, 0.085)
        // Causal attention: a position reads itself and earlier positions only.
        for (let s = 0; s <= r; s++)
          edges.push({ a: [x + OFF.ln1, 0, rowZ(s, rows)], b: [x + OFF.attn, y, z], layer: l, row: r, attn: true })
        edges.push({ a: [x + OFF.attn, y, z], b: [x + OFF.add1, 0, z], layer: l, row: r, attn: false })
      }
      for (let u = 0; u < FFN_UNITS; u++) {
        const y = col(FFN_UNITS, u, 0.15)
        add('ffn', l, r, u, x + OFF.ffn, y, 0.07)
        edges.push({ a: [x + OFF.ln2, 0, z], b: [x + OFF.ffn, y, z], layer: l, row: r, attn: false })
        edges.push({ a: [x + OFF.ffn, y, z], b: [x + OFF.add2, 0, z], layer: l, row: r, attn: false })
      }
    }
    add('norm', model.layers, r, 0, xFinalNorm(model.layers), 0, 0.09)
  }
  // Only the last position's output is used to choose the next token.
  const zLast = rowZ(rows - 1, rows)
  for (let u = 0; u < 14; u++) {
    const y = col(14, u, 0.17)
    nodes.push({ kind: 'logit', layer: model.layers, row: rows - 1, unit: u, x: xEnd, y, z: zLast, size: 0.1 })
    edges.push({ a: [blockX(model.layers), 0, zLast], b: [xEnd, y, zLast], layer: model.layers, row: rows - 1, attn: false })
  }
  return { nodes, edges, rows, xEnd }
}

/** Names the operation at a depth, so the readout and the picture cannot disagree. */
export function opAt(x: number, model: ModelSpec): string {
  if (x < 0) return 'Waiting for input'
  if (x < X_EMBED - 0.5) return 'Tokens enter'
  if (x < X_BLOCKS) return 'Embedding lookup + positions'
  const l = Math.floor((x - X_BLOCKS) / BLOCK)
  if (l >= model.layers) return x < xFinalNorm(model.layers) + 0.3 ? 'Final layer norm' : 'Project to vocabulary'
  const o = x - blockX(l)
  const part = o < 0.45 ? 'layer norm' : o < 1.15 ? 'self-attention' : o < 1.42 ? 'add to residual'
    : o < 1.65 ? 'layer norm' : o < 2.15 ? 'feed-forward' : 'add to residual'
  return `Block ${l + 1}, ${part}`
}
