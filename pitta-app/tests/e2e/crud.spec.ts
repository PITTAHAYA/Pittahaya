import { expect, test, type Page } from '@playwright/test'

type W = { __nebula: { store: { getState: () => { booting: boolean; clients: { id: string; name: string; value: number; stage: string }[]; simDays: number } } } }
const state = (page: Page) => page.evaluate(() => (window as unknown as W).__nebula.store.getState())

async function boot(page: Page, clear = false) {
  await page.goto('/?test')
  if (clear) {
    await page.evaluate(() => localStorage.clear())
    await page.reload()
  }
  await expect(async () => {
    await page.keyboard.press('Space')
    expect(await page.evaluate(() => (window as unknown as Partial<W>).__nebula?.store.getState().booting ?? true)).toBe(false)
  }).toPass({ timeout: 60_000 })
  await expect(page.locator('.hud.hud-hidden')).toHaveCount(0)
  await page.waitForTimeout(1200)
}

test('create, edit, move stage, delete — persisted across reloads; time controls', async ({ page }) => {
  test.setTimeout(360_000)
  const errors: string[] = []
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  await boot(page, true)

  // validation
  await page.keyboard.press('n')
  await page.getByTestId('save-client').click()
  await expect(page.locator('.field em')).toHaveCount(5)
  // create
  await page.locator('.crm-form [name=name]').fill('Ana Torres')
  await page.locator('.crm-form [name=company]').fill('Torres Cacao')
  await page.locator('.crm-form [name=email]').fill('ana@torrescacao.ec')
  await page.locator('.crm-form [name=city]').fill('Cuenca')
  await page.locator('.crm-form [name=value]').fill('75000')
  await page.getByTestId('save-client').click()
  await expect(page.locator('.panel').getByText('Ana Torres')).toBeVisible()
  expect((await state(page)).clients).toHaveLength(37)

  // edit value + stage → KPIs and ranking follow within a second
  const pipeline = page.locator('[data-kpi=pipeline] .kpi-value')
  await page.waitForTimeout(1200)
  const before = await pipeline.textContent()
  await page.getByTestId('edit-client').click()
  await page.locator('.crm-form [name=value]').fill('450000')
  await page.locator('.crm-form [name=stage]').selectOption('proposal')
  await page.getByTestId('save-client').click()
  await page.waitForTimeout(1000)
  expect(await pipeline.textContent()).not.toBe(before)
  await page.keyboard.press('Escape')
  await page.locator('[data-tab=value]').click()
  await expect(page.locator('[data-testid=alerts] [data-client]').first()).toHaveAttribute('data-client', 'ana-torres')

  // persists
  await boot(page)
  let s = await state(page)
  const ana = s.clients.find((c) => c.id === 'ana-torres')!
  expect(ana.value).toBe(450000)
  expect(ana.stage).toBe('proposal')

  // delete with confirmation
  await page.locator('[data-tab=value]').click()
  await page.locator('[data-testid=alerts] [data-client=ana-torres] .alert-main').click()
  await page.getByTestId('delete-client').click()
  await page.getByTestId('confirm-delete').click()
  await expect.poll(async () => (await state(page)).clients.length).toBe(36)
  await boot(page)
  expect((await state(page)).clients.find((c) => c.id === 'ana-torres')).toBeUndefined()

  // +7 days: more clients need attention; Shift+R restores everything
  const att = page.locator('[data-tab=attention] .seg-n')
  const n0 = Number(await att.textContent())
  await page.getByTestId('sim-clock').getByRole('button').nth(1).click()
  await expect.poll(async () => Number(await att.textContent())).toBeGreaterThan(n0)
  expect((await state(page)).simDays).toBe(7)
  await page.keyboard.press('Shift+R')
  await expect.poll(async () => (await state(page)).simDays).toBe(0)
  await expect(att).toHaveText(String(n0))

  // shortcuts don't fire while typing
  await page.keyboard.press('n')
  await page.locator('.crm-form [name=name]').fill('grw')
  await expect(page.locator('.world-overlay.on')).toHaveCount(0)
  await page.keyboard.press('Escape')

  expect(errors.filter((e) => !/Download the React DevTools|GPU stall|WebGL|swiftshader|GL Driver/i.test(e))).toEqual([])
})

test('reload 5 times → identical data', async ({ page }) => {
  await boot(page, true)
  const first = JSON.stringify((await state(page)).clients)
  for (let i = 0; i < 5; i++) {
    await page.evaluate(() => localStorage.clear())
    await page.reload()
    await page.waitForFunction(() => !!(window as unknown as Partial<W>).__nebula)
    expect(JSON.stringify((await state(page)).clients)).toBe(first)
  }
})
