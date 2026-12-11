/**
 * The app's own clock. Everything that needs "now" reads appNow() instead of Date.now(),
 * so the time controls (+1 day / +7 days) move the whole CRM forward coherently.
 * The base is noon today (stable for the whole day), so seeded data is identical on every reload.
 */
export const DAY_MS = 864e5

const base = new Date()
base.setHours(12, 0, 0, 0)

export const clock = {
  base: base.getTime(),
  /** simulated days elapsed since the base (mirrors store.simDays) */
  days: 0,
}

export const appNow = () => clock.base + clock.days * DAY_MS
export const appDate = () => new Date(appNow())
