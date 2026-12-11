import { PlanetAvatar } from './PlanetAvatar'
import { cur, daysSince, flag, health, initials, money, openClient, STAGE_COLOR, type Lead } from './data'

/** Fila de cliente reutilizable: nombre, por qué importa ahora y cuánto vale. Un click abre su ficha. */
export function LeadRow({ l }: { l: Lead }) {
  const h = health(l)
  return (
    <button className="pz-row" onClick={() => openClient(l.id)}>
      <PlanetAvatar id={l.id} name={l.name} ring={l.status === 'won'} />
      <span className="pz-grow"><b>{flag(l.country)} {l.name}</b><small>{l.company || l.service} · {l.status === 'new' ? 'nuevo' : `${daysSince(l.updated_at || l.created_at)}d sin movimiento`}</small></span>
      <span className={`pz-money ${h}`}>{money(Number(l.deal_value) || 0, cur(l), true)}</span>
    </button>
  )
}
