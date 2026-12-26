import { Component, type ReactNode } from 'react'
import type { Provenance } from '../services/trace'

const TAGS: Record<Provenance, [string, string, string]> = {
  measured: ['Measured', 'border-signal text-signal', 'Computed on your device for this input.'],
  structure: ['Simulation', 'border-edge text-soft', 'The architecture is real. The motion is an educational simulation, not recorded activity.'],
  sample: ['Sample', 'border-sample text-sample', 'Hand-written demonstration data. No model produced it.'],
  none: ['Needs model', 'border-line text-dim', 'Requires model weights, which arrive in Phase 3.'],
}
export function Tag({ p }: { p: Provenance }) {
  const [label, cls, title] = TAGS[p]
  return <span title={title} className={`inline-block shrink-0 border px-1.5 text-[11px] leading-[18px] ${cls}`}>{label}</span>
}
export const tagMeaning = (p: Provenance) => TAGS[p][2]

export function Brand() {
  return (
    <a href="#/" className="flex items-center gap-2.5 font-semibold">
      <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true" className="text-signal"><path d="M1 8h14M5 3v10M8 1v14M11 3v10" stroke="currentColor" fill="none" /></svg>
      AI X-Ray
    </a>
  )
}
export function Rows({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-px">
      {items.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line py-1.5 text-sm">
          <dt className="text-soft">{k}</dt><dd className="num text-right text-[13px]">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
export class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}
