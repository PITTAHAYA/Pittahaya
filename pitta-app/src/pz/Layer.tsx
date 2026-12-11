/**
 * El sistema PITTA (clientes, ficha 360, agenda, correos, finanzas, agente)
 * montado ENCIMA del universo visual. El universo no cambia.
 */
import { useEffect } from 'react'
import { AgendaView, MailView, PittaView } from './Views'
import { Client360 } from './Client360'
import { ClientsView } from './Clients'
import { FinanceView } from './Finance'
import { AutomationsView } from './Automations'
import { loadAll, useP, type View } from './data'
import { TodayView } from './Today'
import { useStore } from '../store/useStore'
import './pz.css'

export const PZ_NAV: { id: View; label: string; key: string }[] = [
  { id: 'clients', label: 'Clientes', key: '2' },
  { id: 'agenda', label: 'Agenda', key: '3' },
  { id: 'mail', label: 'Correos', key: '4' },
  { id: 'finance', label: 'Finanzas', key: '5' },
  { id: 'pitta', label: 'PITTA', key: '6' },
  { id: 'auto', label: 'Automático', key: '7' },
]

export function PittaLayer() {
  const view = useP((s) => s.view)
  const toasts = useP((s) => s.toasts)
  const uview = useStore((s) => s.view)
  useEffect(() => {
    loadAll().catch(() => {})
    const t = setInterval(() => loadAll().catch(() => {}), 60000)
    const k = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement)?.tagName) || e.metaKey || e.ctrlKey) return
      if (e.key === 'Escape') { const s = useP.getState(); if (s.selected) useP.setState({ selected: null, detail: null }); else if (s.view !== 'world') useP.setState({ view: 'world' }) }
    }
    addEventListener('keydown', k)
    return () => { clearInterval(t); removeEventListener('keydown', k) }
  }, [])
  return (
    <div className="pz-layer">
      {view !== 'world' && <div className="pz-veil on" onClick={() => useP.setState({ view: 'world' })} />}
      {view !== 'world' && (
        <main key={view} className="pz-page">
          <button className="pz-x" style={{ position: 'sticky', top: 0, float: 'right', zIndex: 2 }} onClick={() => useP.setState({ view: 'world' })} aria-label="Volver al universo">✕</button>
          {view === 'clients' && <ClientsView />}
          {view === 'agenda' && <AgendaView />}
          {view === 'mail' && <MailView />}
          {view === 'finance' && <FinanceView />}
          {view === 'pitta' && <PittaView />}
          {view === 'auto' && <AutomationsView />}
        </main>
      )}
      {view === 'world' && uview === 'focus' && <TodayView />}
      <Client360 />
      <div className="pz-toasts">{toasts.map((x) => <div key={x.id} className={`pz-toast ${x.tone}`}>{x.text}</div>)}</div>
    </div>
  )
}

/** Botones del sistema para la barra superior del universo. */
export function PittaNav() {
  const view = useP((s) => s.view)
  return (
    <div className="pz-layer pz-topnav">
      {PZ_NAV.map((n) => (
        <button key={n.id} className={view === n.id ? 'on' : ''} onClick={() => useP.setState({ view: view === n.id ? 'world' : n.id, selected: null })}>{n.label}</button>
      ))}
    </div>
  )
}
