import { FFN_GROUPS, MODEL } from '../services/models'
import { attention, guesses, passOf, readingPos, updates, type Trace } from '../services/trace'

/**
 * Geometry for the 3D view. The model is laid out along an arc, in the order operations run ("depth").
 * Token positions are parallel lanes that run through every block.
 */
export type NodeKind = 'token' | 'embedding' | 'head' | 'ffn' | 'norm' | 'logit'
export interface NetNode { kind: NodeKind; layer: number; row: number; unit: number; depth: number; x: number; y: number; z: number; size: number }
type P3 = [number, number, number]
export interface Edge { a: P3; b: P3; da: number; db: number; layer: number; row: number; head: number; src: number }
export interface Layout { nodes: NetNode[]; edges: Edge[]; rows: number }

const L = MODEL.layers
const H = MODEL.heads
export const MAX_ROWS = 8
export const BLOCK = 1.9
export const EMBED_UNITS = 12
export const D_EMBED = 1.1
export const D_BLOCKS = 2.2
export const OFF = { ln1: 0.15, attn: 0.62, add1: 0.88, ln2: 0.98, ffn: 1.35, add2: 1.68 }
export const blockDepth = (l: number) => D_BLOCKS + l * BLOCK
export const D_NORM = blockDepth(L) + 0.15
export const D_END = blockDepth(L) + 1.1
export const rowZ = (row: number, rows: number) => (row - (rows - 1) / 2) * 0.6
const SWEEP = (205 * Math.PI) / 180
export const RADIUS = D_END / SWEEP
export const angle = (depth: number) => (depth / D_END - 0.5) * SWEEP
/** A point at a depth, a height and a sideways lane offset. */
export function point(depth: number, y = 0, lane = 0): P3 {
  const a = angle(depth)
  return [Math.sin(a) * (RADIUS - lane), y, -Math.cos(a) * (RADIUS - lane)]
}

export function buildLayout(rows: number): Layout {
  const nodes: NetNode[] = []
  const edges: Edge[] = []
  // Columns keep the same height whatever the number of units.
  const col = (n: number, i: number, step: number) => (i - (n - 1) / 2) * Math.min(step, 1.7 / n)
  const add = (kind: NodeKind, layer: number, row: number, unit: number, depth: number, dy: number, size: number) => {
    const [x, y, z] = point(depth, dy, rowZ(row, rows))
    nodes.push({ kind, layer, row, unit, depth, x, y, z, size })
  }
  // head: 0 and up for attention, -1 for wiring inside a block, -2 for the lanes that are always visible.
  const link = (layer: number, row: number, da: number, ya: number, db: number, yb: number, head = -1, src = row) =>
    edges.push({ a: point(da, ya, rowZ(src, rows)), b: point(db, yb, rowZ(row, rows)), da, db, layer, row, head, src })
  for (let r = 0; r < rows; r++) {
    add('token', -1, r, 0, 0, 0, 0.2)
    for (let u = 0; u < EMBED_UNITS; u++) {
      const y = col(EMBED_UNITS, u, 0.15)
      add('embedding', -1, r, u, D_EMBED, y, 0.1)
      link(-1, r, 0, 0, D_EMBED, y, -2)
      link(-1, r, D_EMBED, y, D_BLOCKS, 0, -2)
    }
    for (let l = 0; l < L; l++) {
      const d = blockDepth(l)
      add('norm', l, r, 0, d + OFF.ln1, 0, 0.08)
      add('norm', l, r, 1, d + OFF.ln2, 0, 0.08)
      link(l, r, d, 0, d + BLOCK, 0, -2)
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
    link(L, rows - 1, blockDepth(L), 0, D_END, y, -2)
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

/** How much attention and feed-forward changed the drawn tokens in each block, 0..1 against the largest. [attention, feed-forward] per block. */
export function blockSizes(t: Trace, pass: number): Float32Array {
  const pos = shownPositions(t, pass).slice(1)
  const raw = Array.from({ length: L * 2 }, (_, i) => {
    const l = i >> 1
    return pos.reduce((a, p) => { const u = updates(t, l, p); return a + (i % 2 ? u.ffn : u.attn) / u.before }, 0) / pos.length
  })
  const max = Math.max(...raw, 1e-9)
  return Float32Array.from(raw, (v) => Math.sqrt(v / max))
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
