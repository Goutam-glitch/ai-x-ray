import { useStore } from '../services/store'
import { currentPicture } from '../visualization/picture'

export function PictureCredit() {
  const pictures = useStore((s) => s.pictures)
  const index = useStore((s) => currentPicture(s)?.index ?? -1)
  const p = pictures[index]
  if (!p) return null
  return (
    <p className="absolute bottom-2 left-4 right-4 truncate text-[12px] text-dim">
      <a className="text-soft underline" href={p.page} target="_blank" rel="noreferrer">{p.title}</a>, {p.credit}. Pictures are for you. The AI reads only text.
    </p>
  )
}
