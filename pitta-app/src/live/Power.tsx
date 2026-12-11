import { useEffect, useState } from 'react'
import { crm, LIVE } from './bridge'
import { useStore } from '../store/useStore'

/** Interruptor de la IA de PITTA (apagada = no gasta nada). Solo en modo real. */
export function PowerSwitch() {
  const [on, setOn] = useState<boolean | null>(null)
  const lang = useStore((s) => s.lang)
  useEffect(() => { if (LIVE) crm({ action: 'pitta-power' }).then((r) => setOn(!!r.on)).catch(() => setOn(false)) }, [])
  if (!LIVE || on === null) return null
  const es = lang === 'es'
  const toggle = async () => {
    const next = !on
    if (next && !confirm(es ? '¿Encender la IA de PITTA? Vigilará tu negocio cada 10 minutos y pensará con Claude (≈ $20–40/mes).' : 'Turn PITTA AI on? It watches your business every 10 minutes and thinks with Claude (≈ $20–40/month).')) return
    try { const r = await crm({ action: 'pitta-power' }, 'POST', { on: next }); setOn(!!r.on); useStore.getState().toast(r.on ? (es ? 'IA encendida · PITTA vigila tu negocio' : 'AI on · PITTA is watching') : (es ? 'IA apagada · sin gasto' : 'AI off · no spending'), r.on ? 'gold' : 'cyan') }
    catch (e) { useStore.getState().toast('⚠ ' + String((e as Error).message).slice(0, 80), 'red') }
  }
  return (
    <button className="pz-power" onClick={toggle} title={on ? (es ? 'IA encendida (usa presupuesto). Toca para apagar.' : 'AI on. Tap to turn off.') : (es ? 'IA apagada: no gasta. Toca para encender.' : 'AI off: no spending. Tap to turn on.')}
      style={{ position: 'fixed', bottom: 18, right: 18, zIndex: 60, display: 'flex', alignItems: 'center', gap: 8, height: 32, padding: '0 12px 0 8px', borderRadius: 999,
        background: 'rgba(12,10,16,.7)', border: '1px solid rgba(255,255,255,.12)', color: on ? '#ffd9a8' : '#9a93a8', backdropFilter: 'blur(14px)', cursor: 'pointer',
        font: '500 10.5px "JetBrains Mono", monospace', letterSpacing: '.14em' }}>
      <span style={{ width: 28, height: 15, borderRadius: 999, position: 'relative', background: on ? 'linear-gradient(90deg,#f5c77e,#ff4fa3)' : 'rgba(255,255,255,.1)', transition: 'background .3s' }}>
        <span style={{ position: 'absolute', top: 2, left: on ? 15 : 2, width: 11, height: 11, borderRadius: '50%', background: on ? '#fff' : '#77708a', transition: 'left .3s', boxShadow: on ? '0 0 8px #fff' : 'none' }} />
      </span>
      <em className="pz-power-l">{on ? (es ? 'IA ON' : 'AI ON') : (es ? 'IA OFF' : 'AI OFF')}</em>
    </button>
  )
}
