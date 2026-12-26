import { lazy, Suspense } from 'react'
import { Boundary, Brand } from '../components/Common'
import { DEFAULT_MODEL as m } from '../services/models'
import { hasWebGL } from '../visualization/webgl'
const HeroScene = lazy(() => import('../visualization/NetworkScene').then((x) => ({ default: x.HeroScene })))

export default function Landing() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <header className="relative z-10 px-5 py-4 sm:px-10"><Brand /></header>
      <main className="flex flex-1 flex-col">
        <div className="relative z-10 px-5 pt-6 sm:px-10 sm:pt-10">
          <h1 className="max-w-[11ch] text-[clamp(2.75rem,7.5vw,6.5rem)] font-medium leading-[0.95] tracking-[-0.035em]">See Beyond the Answer.</h1>
          <div className="mt-6 flex flex-wrap items-end gap-x-10 gap-y-5">
            <p className="max-w-[40ch] text-lg text-soft">Explore what happens inside an AI model, from the first token to the final response.</p>
            <a href="#/workspace" className="btn-primary !px-6 !py-3 !text-base">Launch AI X-Ray</a>
          </div>
        </div>
        <div className="relative min-h-[18rem] flex-1">
          <div className="absolute inset-0">{hasWebGL() && <Boundary fallback={null}><Suspense fallback={null}><HeroScene model={m} /></Suspense></Boundary>}</div>
        </div>
      </main>
      <footer className="relative z-10 border-t border-line px-5 py-3 text-sm text-soft sm:px-10">
        Drawn to the architecture of {m.name}: {m.layers} blocks, {m.heads} heads each, {m.params} parameters. The motion is a simulation.
      </footer>
    </div>
  )
}
