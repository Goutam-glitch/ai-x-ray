import { useEffect } from 'react'
import { Brand } from '../components/Common'
import { Dock } from '../components/Dock'
import { Inspector } from '../components/Inspector'
import { Sidebar } from '../components/Sidebar'
import { Stage } from '../components/Stage'
import { useClock } from '../hooks/useClock'
import { useStore } from '../services/store'

export default function Workspace() {
  useClock()
  const { loadExample, setTour, trace, status, settings, details } = useStore()
  useEffect(() => { void loadExample() }, [loadExample])
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5"><Brand />
        <div className="flex gap-5 text-sm text-soft">
          <button className={`hover:text-text ${settings ? 'text-signal' : ''}`} aria-pressed={settings} onClick={() => useStore.setState({ settings: !settings })}>Settings</button>
          <button className={`hover:text-text ${details ? 'text-signal' : ''}`} aria-pressed={details} onClick={() => useStore.setState({ details: !details })}>Details</button>
          <button className="hover:text-text disabled:opacity-40" disabled={!trace?.ended || status.kind !== 'idle'} onClick={() => setTour(0)}>Tour</button>
          <a className="hover:text-text max-sm:hidden" href="#/explain">Explanation</a>
        </div></header>
      <div className="flex min-h-0 flex-1 max-lg:flex-col [&>main]:flex-1 max-lg:[&>main]:h-[66dvh] max-lg:[&>main]:flex-none max-lg:[&>main]:order-first lg:[&>aside]:w-[19rem] lg:[&>aside]:shrink-0">
        {settings && <Sidebar />}<Stage />{details && <Inspector />}
      </div>
      <div className="sticky bottom-0 z-10"><Dock /></div>
    </div>
  )
}
