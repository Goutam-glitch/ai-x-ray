import { useEffect } from 'react'
import { useStore } from '../services/store'

/** Advances the playhead while playing. Nothing runs while paused. */
export function useClock() {
  const playing = useStore((s) => s.playing)
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const s = useStore.getState()
      s.seek(s.playhead + dt)
      if (useStore.getState().playing) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])
}
