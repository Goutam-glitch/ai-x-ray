import { Component, type ReactNode } from 'react'
import { label, type Guess } from '../services/trace'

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
    <dl>
      {items.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line py-1.5 text-sm">
          <dt className="text-soft">{k}</dt><dd className="num text-right text-[13px]">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
export const percent = (p: number) => (p > 0 && p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`)
/** Horizontal bars for a list of shares. */
export function Bars({ items }: { items: { key: string | number; text: string; p: number; on?: boolean }[] }) {
  return (
    <ul className="grid gap-1.5">
      {items.map((c) => (
        <li key={c.key} className="num grid grid-cols-[6.5rem_1fr_2.75rem] items-center gap-2 text-[13px]">
          <span className={`truncate ${c.on ? 'text-text' : 'text-soft'}`} title={c.text}>{c.text}</span>
          <span className="h-2 bg-raised"><span className={`block h-full ${c.on ? 'bg-signal' : 'bg-edge'}`} style={{ width: `${Math.min(100, c.p * 100)}%` }} /></span>
          <span className="text-right">{percent(c.p)}</span>
        </li>
      ))}
    </ul>
  )
}
export const Guesses = ({ list, final }: { list: Guess[]; final: number }) => (
  <Bars items={list.map((g, i) => ({ key: `${i}-${g.id}`, text: label(g), p: g.p, on: g.id === final }))} />
)
export class Boundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}
