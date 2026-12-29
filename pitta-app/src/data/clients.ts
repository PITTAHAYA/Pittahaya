/**
 * Constantes de PITTA. Los clientes vienen siempre del CRM real (live/bridge);
 * aquí no hay datos de ejemplo.
 */
import type { Client, Stage } from './types'

export const NOW = new Date()
// mediodía de hoy, para que 'ahora' nunca caiga justo en el borde de un mes
export const NOW_MONTH = NOW.getMonth() + (NOW.getDate() - 0.5) / new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0).getDate()
export const USER = { name: 'Juan Moscoso', first: 'Juan', role: 'Founder · Pittahaya' }
export const COMPANY = 'Pittahaya'
export const HQ = { city: 'Vancouver', country: 'Canada', lat: 49.2827, lng: -123.1207 }

/** Ciudades conocidas, para ubicar clientes nuevos en el globo. */
// prettier-ignore
export const CITY_COORDS: Record<string, [number, number]> = { 'austin': [30.27, -97.74], 'barcelona': [41.39, 2.17], 'bogotá': [4.71, -74.07], 'cartagena': [10.39, -75.51], 'chicago': [41.88, -87.63], 'cuenca': [-2.9, -79.0], 'edinburgh': [55.95, -3.19], 'guadalajara': [20.67, -103.35], 'guayaquil': [-2.19, -79.89], 'london': [51.51, -0.13], 'los angeles': [34.05, -118.24], 'madrid': [40.42, -3.7], 'manchester': [53.48, -2.24], 'medellín': [6.24, -75.58], 'mexico city': [19.43, -99.13], 'miami': [25.76, -80.19], 'monterrey': [25.69, -100.32], 'montreal': [45.5, -73.57], 'new york': [40.71, -74.0], 'oaxaca': [17.07, -96.73], 'quito': [-0.18, -78.47], 'san francisco': [37.77, -122.42], 'seville': [37.39, -5.98], 'toronto': [43.65, -79.38], 'valencia': [39.47, -0.38], 'vancouver': [49.28, -123.12] }

export const slugify = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')

export function stageAt(c: Client, month: number): Stage | null {
  if (month < c.created) return null
  let s: Stage = c.history[0].stage
  for (const step of c.history) if (step.month <= month) s = step.stage
  return s
}

export function valueAt(c: Client, month: number): number {
  if (month < c.created) return 0
  const t = Math.min(1, (month - c.created) / Math.max(0.5, NOW_MONTH - c.created))
  return c.value * (0.45 + 0.55 * t)
}
