import { expect, test } from '@playwright/test'

type Info = { geometries: number; textures: number; programs: number; heap: number }

test('galaxy → card → globe → galaxy ×20 without degradation', async ({ page }) => {
  await page.goto('/?test')
  await expect(async () => {
    await page.keyboard.press('Space')
    expect(await page.evaluate(() => (window as any).__nebula?.store.getState().booting ?? true)).toBe(false)
  }).toPass({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  const info = () =>
    page.evaluate((): Info => {
      const gl = (window as any).__nebulaGL
      return { geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, programs: gl.info.programs.length, heap: (performance as any).memory?.usedJSHeapSize ?? 0 }
    })
  const cycle = async () => {
    await page.evaluate(async () => {
      const n = (window as any).__nebula
      const s = n.store.getState()
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
      const { selectClient, closePanel, setView } = await import('/src/lib/actions.ts')
      selectClient('marco-salazar')
      await sleep(250)
      closePanel()
      setView('world')
      await sleep(250)
      // the globe rebuilds its arcs when data changes: make sure old ones are freed
      s.updateClient('amelia-clarke', { value: 5000 + Math.round(Math.random() * 1000) })
      await sleep(150)
      setView('galaxy')
      await sleep(250)
    })
  }
  for (let i = 0; i < 3; i++) await cycle()
  const a = await info()
  for (let i = 0; i < 20; i++) await cycle()
  const b = await info()
  console.log('renderer before/after', a, b)
  expect(b.geometries).toBeLessThanOrEqual(a.geometries + 2)
  expect(b.textures).toBeLessThanOrEqual(a.textures + 2)
  expect(b.programs).toBeLessThanOrEqual(a.programs)
  if (a.heap) expect(b.heap).toBeLessThan(a.heap * 1.5)
})
