/** Fuente única de números (la misma que usa la sección Finanzas del CRM). */
import { create } from 'zustand'
import { crm, LIVE } from './bridge'

export type Country = { code: string; name: string; flag: string; currency: string; taxName: string; taxRate: number; registered: boolean; threshold: number
  revenueCollected: number; yearRevenue: number; rolling12Revenue: number; revenueThisMonth: number; pipelineValue: number; outstanding: number
  thresholdPct: number; thresholdRemaining: number; zone: 'safe' | 'warning' | 'over'; taxCollected: number; withholding: number; taxPaid: number; taxNet: number
  expenses: number; directCosts: number; operatingCosts: number; grossProfit: number; netProfit: number; deals: number; wonDeals: number }

type S = { countries: Country[]; invoices: any[]; expenses: any[]; loaded: boolean; at: number; open: boolean }
export const useFiscal = create<S>(() => ({ countries: [], invoices: [], expenses: [], loaded: false, at: 0, open: false }))

export async function loadFiscal() {
  if (!LIVE) return
  const [f, i, e] = await Promise.all([crm({ action: 'fiscal' }), crm({ action: 'invoices' }).catch(() => ({ invoices: [] })), crm({ action: 'expenses' }).catch(() => ({ expenses: [] }))])
  useFiscal.setState({ countries: f.countries || [], invoices: i.invoices || [], expenses: e.expenses || [], loaded: true, at: Date.now() })
}
export const sum = (k: keyof Country) => useFiscal.getState().countries.reduce((s, c) => s + (Number(c[k]) || 0), 0)
