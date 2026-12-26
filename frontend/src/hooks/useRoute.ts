import { useEffect, useState } from 'react'
export type Route = 'home' | 'workspace' | 'explain'
/** Hash routes need no server rewrites, so static hosts work without configuration. */
const read = (): Route => {
  const h = location.hash.replace(/^#\/?/, '')
  return h === 'workspace' || h === 'explain' ? h : 'home'
}
export function useRoute() {
  const [route, set] = useState(read)
  useEffect(() => {
    const on = () => { set(read()); scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return route
}
