import type { HealthStatus } from '../data/types'
import type { ReasonKey } from '../lib/health'
import { fmtMoney } from '../lib/format'
import { tr, type Lang } from './index'

export const healthLabel = (h: HealthStatus, lang?: Lang) => tr(lang)[h]

export function reasonText(r: ReasonKey, lang?: Lang) {
  const t = tr(lang)
  switch (r.k) {
    case 'silence': return t.rSilence(r.days)
    case 'unanswered': return t.rUnanswered(r.days, r.proposal)
    case 'overdue': return t.rOverdue(r.n)
    case 'trend': return t.rTrend
    case 'stake': return t.rStake(fmtMoney(r.value, true))
  }
}
