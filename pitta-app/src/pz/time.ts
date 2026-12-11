/**
 * Tiempo en PITTA: el negocio vive en hora de Vancouver, pero cada pantalla muestra
 * la hora local del dispositivo de Juan (Ecuador, Vancouver o donde esté).
 */
export const BUSINESS_TZ = 'America/Vancouver'
const ZONES: Record<string, string> = { ECT: 'America/Guayaquil', ET: 'America/Toronto', EST: 'America/Toronto', EDT: 'America/Toronto', CT: 'America/Winnipeg', CST: 'America/Winnipeg', CDT: 'America/Winnipeg', MT: 'America/Edmonton', MST: 'America/Edmonton', MDT: 'America/Edmonton', PT: BUSINESS_TZ, PST: BUSINESS_TZ, PDT: BUSINESS_TZ }
const BC_FIXED_FROM = Date.parse('2026-11-01T09:00:00Z')
/** B.C. dejó de cambiar la hora (UTC−7 fijo desde nov-2026); los datos de zona viejos del navegador dirían UTC−8. */
const effTz = (tz: string | undefined, ms: number) => (tz === BUSINESS_TZ || (!tz && Intl.DateTimeFormat().resolvedOptions().timeZone === BUSINESS_TZ)) && ms >= BC_FIXED_FROM - 864e5 ? 'Etc/GMT+7' : tz
const TIME_RE = /\s*·\s*(\d{1,2}):(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?|am|pm)?\s*([A-Z]{2,4})?\s*$/i

function tzOffset(tz: string, ms: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: effTz(tz, ms), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60e3
}
export function zonedToMs(date: string, h: number, m: number, tz: string) {
  const guess = Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`)
  const t = guess - tzOffset(tz, guess) * 60e3
  return guess - tzOffset(tz, t) * 60e3
}
export function wallIn(ms: number, tz?: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: effTz(tz, ms), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${String(+p.hour % 24).padStart(2, '0')}:${p.minute}` }
}
/** "📅 Reunión · 13:00 PT" + "2026-12-11" → instante (o null si no tiene hora). */
export function titleInstant(title: string, date: string | null) {
  const m = TIME_RE.exec(title || '')
  if (!m || !date) return null
  let h = +m[1]; const ap = (m[3] || '').toLowerCase().replace(/[^ap]/g, '')
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0
  return zonedToMs(String(date).slice(0, 10), h, +m[2], ZONES[(m[4] || '').toUpperCase()] || BUSINESS_TZ)
}
/** Título limpio, sin el emoji ni la hora codificada. */
export const cleanTitle = (t: string) => String(t || '').replace(/^📅\s*/, '').replace(TIME_RE, '')
/** Lo que Juan escribe en un formulario (su hora local) → título y fecha guardados en hora de Vancouver. */
export function toBusiness(dateLocal: string, timeLocal: string) {
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [h, m] = (timeLocal || '10:00').split(':').map(Number)
  const ms = zonedToMs(dateLocal, h, m, here)
  const w = wallIn(ms, BUSINESS_TZ)
  return { date: w.date, suffix: ` · ${w.hm} PT` }
}
/** Nombre corto de la zona local para rotular ("hora de Ecuador"). */
export const localZoneName = () => { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; return tz.split('/').pop()!.replace(/_/g, ' ') }
