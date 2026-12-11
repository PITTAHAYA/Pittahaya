import { appNow } from '../lib/clock'
import type { Stage, TimelineKind } from '../data/types'
import { useStore } from '../store/useStore'
import { KINDS, MONTHS_SHORT, STAGES, STRINGS, type Strings } from './strings'

export type Lang = 'en' | 'es'
export const LOCALES: Record<Lang, string> = { en: 'en-US', es: 'es-MX' }

/** Current language for code outside React (actions, toasts, the reel script). */
export const getLang = (): Lang => useStore.getState().lang

/** Interface strings for the current language. Components should use useT() so they re-render on switch. */
export const tr = (lang: Lang = getLang()): Strings => STRINGS[lang]

/** React hook: the string table for the active language (re-renders when the language changes). */
export function useT(): Strings {
  return STRINGS[useStore((s) => s.lang)]
}
export const useLang = () => useStore((s) => s.lang)

export const stageLabel = (stage: Stage, lang: Lang = getLang()) => STAGES[lang][stage]
export const monthShort = (m: number, lang: Lang = getLang()) => MONTHS_SHORT[lang][Math.max(0, Math.min(11, Math.floor(m)))]
export const kindLabel = (k: TimelineKind, lang: Lang = getLang()) => KINDS[lang][k]

export function fmtDays(d: number, lang: Lang = getLang()) {
  const s = STRINGS[lang]
  return d === 0 ? s.todayRel : d === 1 ? s.yesterday : s.daysAgo(d)
}
export function fmtDate(daysAgo: number, lang: Lang = getLang()) {
  return new Date(appNow() - daysAgo * 864e5).toLocaleDateString(LOCALES[lang], { month: 'short', day: 'numeric' })
}
export function fmtDue(dueIn: number, lang: Lang = getLang()) {
  const s = STRINGS[lang]
  return dueIn === 0 ? s.dueToday : dueIn === 1 ? s.dueTomorrow : s.dueIn(dueIn)
}

/** One click: flip English ↔ Spanish (persisted). */
export function toggleLang() {
  const s = useStore.getState()
  const lang: Lang = s.lang === 'es' ? 'en' : 'es'
  s.set({ lang })
  s.toast(STRINGS[lang].langToast, 'cyan')
}
