import { Brand } from '../components/Common'
import { Dock } from '../components/Dock'
import { Inspector } from '../components/Inspector'
import { Sidebar } from '../components/Sidebar'
import { Stage } from '../components/Stage'
import { useClock } from '../hooks/useClock'

export default function Workspace() {
  useClock()
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5"><Brand /><a className="text-sm text-soft hover:text-text" href="#/explain">Explanation</a></header>
      <div className="grid min-h-0 flex-1 max-lg:[&>main]:order-first max-lg:[&>main]:h-[62dvh] lg:grid-cols-[16.5rem_minmax(0,1fr)_20rem]">
        <Sidebar /><Stage /><Inspector />
      </div>
      <div className="sticky bottom-0 z-10"><Dock /></div>
    </div>
  )
}
