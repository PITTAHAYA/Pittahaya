import type { Client } from '../data/types'
import { ASSETS } from '../lib/assets'
import { useStore } from '../store/useStore'

/** Gradient orb avatar; swaps to a portrait when /media/avatars/<id>.webp exists. */
export function Avatar({ client, size = 40, ring = false }: { client: Pick<Client, 'id' | 'hue' | 'name' | 'initial'>; size?: number; ring?: boolean }) {
  const portrait = useStore((s) => !!s.assets[`avatar:${client.id}`])
  const h = client.hue
  const style = {
    width: size,
    height: size,
    background: `radial-gradient(circle at 32% 28%, hsl(${h} 100% 88%) 0%, hsl(${h} 90% 62%) 28%, hsl(${(h + 40) % 360} 85% 38%) 62%, hsl(${(h + 70) % 360} 80% 12%) 100%)`,
    boxShadow: `0 0 ${size * 0.5}px hsl(${h} 100% 60% / 0.45), inset -${size * 0.12}px -${size * 0.12}px ${size * 0.3}px rgba(0,0,0,0.45)`,
    fontSize: size * 0.4,
  }
  return (
    <div className={`avatar ${ring ? 'avatar-ring' : ''}`} style={style}>
      {portrait ? <img src={ASSETS.avatar(client.id)} alt="" /> : <span>{client.name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</span>}
    </div>
  )
}
