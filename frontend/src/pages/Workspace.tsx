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
  const { loadExample, setTour, trace, status } = useStore()
  useEffect(() => { void loadExample() }, [loadExample])
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5"><Brand /><div className="flex gap-5 text-sm text-soft"><button className="hover:text-text disabled:opacity-40" disabled={!trace?.ended || status.kind !== 'idle'} onClick={() => setTour(0)}>Tour</button><a className="hover:text-text" href="#/explain">Explanation</a></div></header>
      <div className="grid min-h-0 flex-1 max-lg:[&>main]:order-first max-lg:[&>main]:h-[62dvh] lg:grid-cols-[16.5rem_minmax(0,1fr)_20rem]">
        <Sidebar /><Stage /><Inspector />
      </div>
      <div className="sticky bottom-0 z-10"><Dock /></div>
    </div>
  )
}
