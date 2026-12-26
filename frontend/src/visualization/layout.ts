import { FFN_GROUPS, MODEL } from '../services/models'
import { attention, guesses, passOf, readingPos, updates, type Trace } from '../services/trace'

/**
 * Geometry for the 3D view.
 * "depth" is the order in which operations run. Blocks are folded into tiers read left to right,
 * top to bottom, so position and depth are stored separately. z is the token position.
 */
export type NodeKind = 'token' | 'embedding' | 'head' | 'ffn' | 'norm' | 'logit'
export interface NetNode { kind: NodeKind; layer: number; row: number; unit: number; depth: number; x: number; y: number; z: number; size: number }
type P3 = [number, number, number]
export interface Edge { a: P3; b: P3; da: number; db: number; layer: number; row: number; head: number; src: number }
export interface Layout { nodes: NetNode[]; edges: Edge[]; rows: number }

const L = MODEL.layers
const H = MODEL.heads
export const MAX_ROWS = 8
export const PER_TIER = Math.ceil(MODEL.layers / 3)
export const BLOCK = 1.9
export const TIER = 4.3
export const EMBED_UNITS = 12
export const D_EMBED = 1.1
export const D_BLOCKS = 2.2
export const OFF = { ln1: 0.15, attn: 0.62, add1: 0.88, ln2: 0.98, ffn: 1.35, add2: 1.68 }
export const blockDepth = (l: number) => D_BLOCKS + l * BLOCK
export const D_NORM = blockDepth(L) + 0.15
export const D_END = blockDepth(L) + 1.1
export const rowZ = (row: number, rows: number) => (row - (rows - 1) / 2) * 0.6
export const tierOf = (l: number) => Math.min(Math.floor(l / PER_TIER), Math.ceil(L / PER_TIER) - 1)

/** Where a depth sits in space. The end of one tier and the start of the next share a depth. */
export function place(depth: number, layer: number): [number, number] {
  const tier = layer < 0 ? 0 : tierOf(layer)
  return [depth - blockDepth(tier * PER_TIER), -tier * TIER]
}

export function buildLayout(rows: number): Layout {
  const nodes: NetNode[] = []
  const edges: Edge[] = []
  // Columns keep the same height whatever the number of units.
  const col = (n: number, i: number, step: number) => (i - (n - 1) / 2) * Math.min(step, 1.7 / n)
  const add = (kind: NodeKind, layer: number, row: number, unit: number, depth: number, dy: number, size: number) => {
    const [x, y] = place(depth, layer)
    nodes.push({ kind, layer, row, unit, depth, x, y: y + dy, z: rowZ(row, rows), size })
  }
  const link = (layer: number, row: number, da: number, ya: number, db: number, yb: number, head = -1, src = row) => {
    const [xa, y] = place(da, layer)
    const [xb] = place(db, layer)
    edges.push({ a: [xa, y + ya, rowZ(src, rows)], b: [xb, y + yb, rowZ(row, rows)], da, db, layer, row, head, src })
  }
  for (let r = 0; r < rows; r++) {
    add('token', -1, r, 0, 0, 0, 0.2)
    for (let u = 0; u < EMBED_UNITS; u++) {
      const y = col(EMBED_UNITS, u, 0.15)
      add('embedding', -1, r, u, D_EMBED, y, 0.1)
      link(-1, r, 0, 0, D_EMBED, y)
      link(-1, r, D_EMBED, y, D_BLOCKS, 0)
    }
    for (let l = 0; l < L; l++) {
      const d = blockDepth(l)
      add('norm', l, r, 0, d + OFF.ln1, 0, 0.08)
      add('norm', l, r, 1, d + OFF.ln2, 0, 0.08)
      link(l, r, d, 0, d + BLOCK, 0)
      if (l > 0 && l % PER_TIER === 0) {
        const [x0, y0] = place(d, l - 1)
        const [x1, y1] = place(d, l)
        edges.push({ a: [x0, y0, rowZ(r, rows)], b: [x1, y1, rowZ(r, rows)], da: d, db: d, layer: l, row: r, head: -1, src: r })
      }
      for (let h = 0; h < H; h++) {
        const y = col(H, h, 0.19)
        add('head', l, r, h, d + OFF.attn, y, 0.09)
        // A position reads itself and earlier positions only.
        for (let s = 0; s <= r; s++) link(l, r, d + OFF.ln1, 0, d + OFF.attn, y, h, s)
        link(l, r, d + OFF.attn, y, d + OFF.add1, 0)
      }
      for (let u = 0; u < FFN_GROUPS; u++) {
        const y = col(FFN_GROUPS, u, 0.19)
        add('ffn', l, r, u, d + OFF.ffn, y, 0.09)
        link(l, r, d + OFF.ln2, 0, d + OFF.ffn, y)
        link(l, r, d + OFF.ffn, y, d + OFF.add2, 0)
      }
    }
    add('norm', L, r, 0, D_NORM, 0, 0.08)
  }
  // Only the newest position chooses the next token.
  for (let u = 0; u < 5; u++) {
    const y = (2 - u) * 0.32
    add('logit', L, rows - 1, u, D_END, y, 0.16)
    link(L, rows - 1, blockDepth(L), 0, D_END, y)
  }
  return { nodes, edges, rows }
}

/** Token positions drawn for a pass: the start token, your words, and the newest position. */
export function shownPositions(t: Trace, pass: number): number[] {
  const words = Array.from({ length: t.asked[1] - t.asked[0] }, (_, i) => t.asked[0] + i).slice(0, MAX_ROWS - 2)
  return [0, ...words, readingPos(t, pass)]
}

/** Recorded values for every node and attention line, scaled to 0..1 for brightness. */
export function values(layout: Layout, t: Trace, pass: number) {
  const pos = shownPositions(t, pass)
  const rows = pos.map((p) => Array.from({ length: L * H }, (_, i) => attention(t, Math.floor(i / H), i % H, p)))
  const edge = Float32Array.from(layout.edges, (e) => (e.head < 0 ? 0 : rows[e.row][e.layer * H + e.head][pos[e.src]]))
  const ffnMax = new Float32Array(L).fill(1e-9)
  const ffn = (l: number, r: number, u: number) => {
    const p = t.passes[passOf(t, pos[r])]
    return p.ffn[(l * p.size + pos[r] - p.from) * FFN_GROUPS + u]
  }
  for (const n of layout.nodes) if (n.kind === 'ffn') ffnMax[n.layer] = Math.max(ffnMax[n.layer], ffn(n.layer, n.row, n.unit))
  const out = guesses(t.passes[pass], L)
  const node = Float32Array.from(layout.nodes, (n) => {
    // A head is bright when it reads something other than the start token.
    if (n.kind === 'head') return 1 - rows[n.row][n.layer * H + n.unit][0]
    if (n.kind === 'ffn') return ffn(n.layer, n.row, n.unit) / ffnMax[n.layer]
    if (n.kind === 'logit') return Math.sqrt(out[n.unit].p)
    if (n.kind === 'norm' && n.layer < L) {
      // The two residual points grow with how much this block changed the token.
      const u = updates(t, n.layer, pos[n.row])
      return Math.min(1, (n.unit === 0 ? u.attn : u.ffn) / u.before)
    }
    return 0.5
  })
  return { node, edge, pos }
}

export function opAt(d: number): string {
  if (d < 0.5) return 'Tokens enter'
  if (d < D_BLOCKS) return 'Embedding lookup'
  const l = Math.floor((d - D_BLOCKS) / BLOCK)
  if (l >= L) return d < D_NORM + 0.2 ? 'Final norm' : 'Score the vocabulary'
  const o = d - blockDepth(l)
  const part = o < 0.3 ? 'norm' : o < 0.75 ? 'attention' : o < 0.93 ? 'add' : o < 1.1 ? 'norm' : o < 1.55 ? 'feed-forward' : 'add'
  return `Block ${l + 1}, ${part}`
}
