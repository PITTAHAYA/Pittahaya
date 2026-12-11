export const fmtMoney = (v: number, compact = false) => {
  if (compact) {
    if (v >= 1e6) return `$${(v / 1e6).toFixed(2)}M`
    if (v >= 1e3) return `$${Math.round(v / 1e3)}K`
    return `$${Math.round(v)}`
  }
  return '$' + Math.round(v).toLocaleString('en-US')
}
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const damp = (a: number, b: number, lambda: number, dt: number) => lerp(a, b, 1 - Math.exp(-lambda * dt))
