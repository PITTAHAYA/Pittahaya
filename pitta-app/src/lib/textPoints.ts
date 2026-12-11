/** Samples filled pixels of a rendered word to get particle targets (normalized, centered, y-up). */
export function sampleText(text: string, opts: { font: string; step?: number; letterSpacing?: number; max?: number }) {
  const W = 2400
  const H = 600
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#fff'
  ctx.font = opts.font
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (opts.letterSpacing) (ctx as any).letterSpacing = `${opts.letterSpacing}px`
  ctx.fillText(text, W / 2, H / 2)
  const data = ctx.getImageData(0, 0, W, H).data
  const step = opts.step ?? 5
  const pts: number[] = []
  let minX = W, maxX = 0, minY = H, maxY = 0
  for (let y = 0; y < H; y += step)
    for (let x = 0; x < W; x += step) {
      if (data[(y * W + x) * 4] > 128) {
        pts.push(x + (Math.random() - 0.5) * step * 0.8, y + (Math.random() - 0.5) * step * 0.8)
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
      }
    }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const width = Math.max(1, maxX - minX)
  const out: number[] = []
  for (let i = 0; i < pts.length; i += 2) out.push((pts[i] - cx) / width, -(pts[i + 1] - cy) / width)
  // thin out if needed
  if (opts.max && out.length / 2 > opts.max) {
    const keep: number[] = []
    const ratio = opts.max / (out.length / 2)
    for (let i = 0; i < out.length; i += 2) if (Math.random() < ratio) keep.push(out[i], out[i + 1])
    return { points: keep, aspect: (maxY - minY) / width }
  }
  return { points: out, aspect: (maxY - minY) / width }
}
