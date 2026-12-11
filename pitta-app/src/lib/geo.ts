import { feature } from 'topojson-client'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import { Vector3 } from 'three'
import land from 'world-atlas/land-110m.json'

export const GLOBE_R = 20

export function latLngToVec3(lat: number, lng: number, r = GLOBE_R, out = new Vector3()) {
  const la = (lat * Math.PI) / 180
  const lo = (lng * Math.PI) / 180
  return out.set(r * Math.cos(la) * Math.sin(lo), r * Math.sin(la), r * Math.cos(la) * Math.cos(lo))
}

let mask: { data: Uint8ClampedArray; w: number; h: number } | null = null

function landMask() {
  if (mask) return mask
  const w = 720
  const h = 360
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#fff'
  const fc = feature(land as any, (land as any).objects.land) as unknown as FeatureCollection<Polygon | MultiPolygon>
  for (const f of fc.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
    for (const poly of polys) {
      ctx.beginPath()
      for (const ring of poly) {
        ring.forEach(([lng, lat], i) => {
          const x = ((lng + 180) / 360) * w
          const y = ((90 - lat) / 180) * h
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)
        })
        ctx.closePath()
      }
      ctx.fill('evenodd')
    }
  }
  mask = { data: ctx.getImageData(0, 0, w, h).data, w, h }
  return mask
}

export function isLand(lat: number, lng: number) {
  const m = landMask()
  const x = Math.min(m.w - 1, Math.max(0, Math.floor(((lng + 180) / 360) * m.w)))
  const y = Math.min(m.h - 1, Math.max(0, Math.floor(((90 - lat) / 180) * m.h)))
  return m.data[(y * m.w + x) * 4] > 127
}

/** Fibonacci-sphere dots split into land and ocean sets. */
export function globeDots(samples = 64000) {
  const landPts: number[] = []
  const ocean: number[] = []
  const golden = Math.PI * (3 - Math.sqrt(5))
  const v = new Vector3()
  for (let i = 0; i < samples; i++) {
    const y = 1 - (i / (samples - 1)) * 2
    const th = golden * i
    const lat = (Math.asin(y) * 180) / Math.PI
    const lng = ((((th * 180) / Math.PI) % 360) + 360) % 360 - 180
    latLngToVec3(lat, lng, GLOBE_R, v)
    if (isLand(lat, lng)) landPts.push(v.x, v.y, v.z)
    else if (Math.random() < 0.11) ocean.push(v.x, v.y, v.z)
  }
  return { land: landPts, ocean }
}
