/** Phones and low-memory machines get a lighter default: the 2D view, shorter answers and fewer pixels. */
export const isLite = () => {
  const n = navigator as Navigator & { deviceMemory?: number }
  return (n.deviceMemory !== undefined && n.deviceMemory <= 4) || (matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600)
}
export function saved(key: string, fallback: boolean): boolean {
  try { const v = localStorage.getItem(`ai-x-ray.${key}`); return v === null ? fallback : v === '1' } catch { return fallback }
}
export function save(key: string, value: boolean) {
  try { localStorage.setItem(`ai-x-ray.${key}`, value ? '1' : '0') } catch { /* lasts for this visit */ }
}
