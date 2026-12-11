import manifest from 'virtual:media-manifest'
import { useStore } from '../store/useStore'

/** Media slots the user can drop files into. Missing files fall back to procedural visuals. */
const M = import.meta.env.BASE_URL + 'media'
export const ASSETS = {
  intro: M + '/nebula-intro.mp4',
  spaceLoop: M + '/space-loop.mp4',
  endcard: M + '/pittahaya-endcard.mp4',
  logo: M + '/pittahaya-logo.png',
  lensDirt: M + '/lens-dirt.webp',
  planets: ['01', '02', '03', '04', '05', '06'].map((n) => `${M}/planets/planet-${n}.webp`),
  avatar: (id: string) => `${M}/avatars/${id}.webp`,
}

/** Reads which media files exist from the build-time manifest (no network requests). */
export async function probeAssets() {
  const files = new Set(manifest)
  const has = (url: string) => files.has(url)
  const ids = useStore.getState().clients.map((c) => c.id)
  const assets: Record<string, boolean> = {
    intro: has(ASSETS.intro),
    spaceLoop: has(ASSETS.spaceLoop),
    endcard: has(ASSETS.endcard),
    logo: has(ASSETS.logo),
    lensDirt: has(ASSETS.lensDirt),
    planets: ASSETS.planets.every(has),
  }
  ASSETS.planets.forEach((p, i) => (assets[`planet${i}`] = has(p)))
  for (const id of ids) assets[`avatar:${id}`] = has(ASSETS.avatar(id))
  useStore.getState().set({ assets })
  return assets
}
