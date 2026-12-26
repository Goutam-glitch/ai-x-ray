import { lazy, Suspense } from 'react'
import { useRoute } from './hooks/useRoute'
import Landing from './pages/Landing'
const Workspace = lazy(() => import('./pages/Workspace'))
const Explain = lazy(() => import('./pages/Explain'))

export default function App() {
  const route = useRoute()
  return (
    <Suspense fallback={<p className="p-6 text-soft">Loading…</p>}>
      {route === 'home' ? <Landing /> : route === 'workspace' ? <Workspace /> : <Explain />}
    </Suspense>
  )
}
