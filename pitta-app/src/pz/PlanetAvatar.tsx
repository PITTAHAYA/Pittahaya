/** El mismo planeta-avatar de la galaxia para cualquier lista de PITTA. */
import { Avatar } from '../ui/Avatar'
import { useStore } from '../store/useStore'
export function PlanetAvatar({ id, name, size = 36, ring = false }: { id: string; name: string; size?: number; ring?: boolean }) {
  const neb = useStore((s) => s.clients.find((c) => c.id === String(id)))
  const hue = [...String(id)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7)
  return <Avatar client={neb || { id, hue, name: name || '?', initial: (name || '?').slice(0, 1).toUpperCase() }} size={size} ring={ring} />
}
