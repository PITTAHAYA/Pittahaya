import { expect, test } from '@playwright/test'

/**
 * Main flow: Reset → galaxy → Marco → card → "Write follow-up" (local fallback) → Send →
 * Marco becomes Healthy → globe → Ecuador filter.
 * The dev server must run without ANTHROPIC_API_KEY (or the request is blocked below) so the fallback is exercised.
 */
test('main CRM flow', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  // force the fallback path even if a key is configured locally
  await page.route('**/api/followup', (r) => r.fulfill({ status: 200, headers: { 'x-ai-fallback': 'test' }, body: '' }))

  await page.goto('/?test')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
  // skip the intro as soon as the boot screen accepts it
  await expect(async () => {
    await page.keyboard.press('Space')
    const booting = await page.evaluate(() => (window as unknown as { __nebula?: { store: { getState: () => { booting: boolean } } } }).__nebula?.store.getState().booting ?? true)
    expect(booting).toBe(false)
  }).toPass({ timeout: 60_000 })
  await expect(page.locator('.hud.hud-hidden')).toHaveCount(0)
  await page.waitForTimeout(1500)

  // Reset (Shift+R) → exact initial state
  await page.keyboard.press('Shift+R')
  const marcoRow = page.locator('[data-testid=alerts] [data-client]').first()
  await expect(marcoRow).toHaveAttribute('data-client', 'marco-salazar')

  // open Marco's card
  await marcoRow.locator('.alert-main').click()
  const panel = page.locator('.panel')
  await expect(panel.getByText('Marco Salazar')).toBeVisible()
  await expect(panel.locator('.health-chip')).toHaveAttribute('data-health', 'risk')

  // AI follow-up (fallback) → send
  await page.getByTestId('write-followup').click()
  await expect(page.getByTestId('ai-mode')).toHaveAttribute('data-mode', 'local', { timeout: 60_000 })
  const body = await page.getByTestId('composer-body').inputValue()
  expect(body).toContain('Marco')
  await page.getByTestId('send-followup').click()
  await expect(panel.locator('.health-chip')).toHaveAttribute('data-health', 'healthy')

  // close and go to the globe
  await page.keyboard.press('Escape')
  await page.waitForTimeout(800)
  await page.keyboard.press('g')
  await expect(page.locator('.world-overlay.on')).toBeVisible()

  // Ecuador filter: lists, globe title and country summary agree
  await page.getByTestId('filters').locator('select').selectOption('Ecuador')
  await expect(page.getByTestId('country-summary')).toContainText('8')
  await page.locator('[data-tab=value]').click()
  const ids = await page.locator('[data-testid=alerts] [data-client]').evaluateAll((els) => els.map((e) => e.getAttribute('data-client')))
  const expected = await page.evaluate(() => {
    const s = (window as unknown as { __nebula: { store: { getState: () => { clients: { id: string; country: string; stage: string; value: number }[] } } } }).__nebula.store.getState()
    return s.clients.filter((c) => c.country === 'Ecuador' && c.stage !== 'won' && c.stage !== 'lost').sort((a, b) => b.value - a.value).slice(0, 6).map((c) => c.id)
  })
  expect(ids).toEqual(expected)
  await expect(page.locator('.world-h')).toContainText('1')

  expect(errors.filter((e) => !/Download the React DevTools|GPU stall|WebGL|swiftshader|GL Driver/i.test(e))).toEqual([])
})
