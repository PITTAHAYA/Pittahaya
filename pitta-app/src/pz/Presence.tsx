/**
 * PITTA: presencia del agente sobre el universo.
 * Resuelve: Juan abre el sistema y en 5 segundos sabe qué hacer hoy, y puede pedirlo hablando.
 */
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { T } from '../design-tokens'
import { useStore } from '../store/useStore'
import { api, approve, askPitta, loadGcal, loadInbox, toast, balance, daysUntil, guayaquilHour, health, listen, money, speak, useP, openClient } from './data'

export function PittaPresence() {
  const booting = useStore((s) => s.booting)
  const lang = useStore((s) => s.lang) === 'en' ? 'en' : 'es'
  const { leads, meetings, mood, chat, loaded, aiOn, inbox } = useP()
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [mic, setMic] = useState(false)
  const inp = useRef<HTMLInputElement>(null)
  // Cualquier respuesta (desde aquí o desde ⌘K) se muestra junto al orbe.
  useEffect(() => { if (chat.length) setOpen(true) }, [chat.length])
  // La bandeja se lee al arrancar para que el briefing cuente respuestas reales; el aviso de conexión vuelve de Google.
  // El contador no usa PITTA: tiene su portal de solo lectura.
  useEffect(() => { api({ action: 'whoami' }).then((me) => { if (me?.role === 'accountant') location.replace('/crm/contador.html') }).catch(() => {}) }, [])
  useEffect(() => { loadGcal(); const t = setInterval(loadGcal, 300e3); return () => clearInterval(t) }, [])
  useEffect(() => { loadInbox(); const v = new URLSearchParams(location.search).get('view'); const cl = new URLSearchParams(location.search).get('client'); if (cl) setTimeout(() => openClient(cl), 600); if (v && ['mail', 'clients', 'agenda', 'finance', 'pitta', 'auto'].includes(v)) useP.setState({ view: v as any }); const q = new URLSearchParams(location.search).get('gmail'); if (q) { toast(q === 'ok' ? 'Gmail conectado' : 'No se pudo conectar Gmail', q === 'ok' ? 'ok' : 'err'); history.replaceState(null, '', location.pathname) } }, [])
  const es = lang === 'es'
  const h = new Date().getHours() // hora del lugar donde estás (Ecuador, Vancouver, donde sea)
  const hi = es ? (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') : (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening')

  // Briefing en una frase: qué hacer hoy, nuevos, riesgo y lo que entra esta semana. Solo datos reales.
  const brief = useMemo(() => {
    if (!loaded) return es ? 'Leyendo tu negocio…' : 'Reading your business…'
    const today = meetings.filter((m) => daysUntil(m.due_date) <= 0).length
    const fresh = leads.filter((l) => l.status === 'new').length
    const risk = leads.filter((l) => health(l) === 'risk').length
    const week = leads.filter((l) => l.status === 'won' && balance(l) > 0 && l.payment_due && daysUntil(l.payment_due) <= 7).reduce((a, l) => a + balance(l), 0)
    const p: string[] = []
    if (today) p.push(es ? `${today} reunión${today > 1 ? 'es' : ''} hoy` : `${today} meeting${today > 1 ? 's' : ''} today`)
    if (fresh) p.push(es ? `${fresh} lead${fresh > 1 ? 's' : ''} por responder` : `${fresh} lead${fresh > 1 ? 's' : ''} to answer`)
    const replies = inbox.messages.filter((m) => m.lead && m.unread).length
    if (replies) p.push(es ? `${replies} respuesta${replies > 1 ? 's' : ''} de clientes` : `${replies} client repl${replies > 1 ? 'ies' : 'y'}`)
    if (risk) p.push(es ? `${risk} en riesgo` : `${risk} at risk`)
    if (week) p.push(es ? `${money(week)} entran esta semana` : `${money(week)} due this week`)
    return p.length ? p.join(' · ') + '.' : es ? 'Todo en orden. Yo vigilo.' : "All clear. I'm watching."
  }, [loaded, leads, meetings, es, inbox])

  // Saludo hablado al entrar: una vez por sesión, cuando ya leí el negocio. Los navegadores solo dejan hablar
  // después de un toque/tecla; si aún no lo hubo, espero al primero (la pantalla de inicio suele darlo).
  const greeted = useRef(false)
  useEffect(() => {
    if (!loaded || booting || greeted.current || sessionStorage.getItem('pitta_greeted')) return
    const voiceOn = localStorage.getItem('pitta_greet_voice') !== '0'
    const script = () => {
      const active = leads.filter((l) => l.status !== 'lost').length
      const fresh = leads.filter((l) => l.status === 'new')
      const today = meetings.filter((m) => daysUntil(m.due_date) === 0).sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')))
      const replies = inbox.messages.filter((m) => m.lead && m.unread).length
      const owed = leads.filter((l) => l.status === 'won' && balance(l) > 0)
      const owedSum = owed.reduce((a, l) => a + balance(l), 0)
      const risk = leads.filter((l) => health(l) === 'risk' && l.status !== 'won' && l.status !== 'lost').sort((a, b) => (Number(b.deal_value) || 0) - (Number(a.deal_value) || 0))
      const first = (n: string) => String(n || '').split(' ')[0]
      const s: string[] = [`${hi}, Juan.`]
      if (es) {
        s.push(`Tienes ${active} cliente${active === 1 ? '' : 's'} activo${active === 1 ? '' : 's'}.`)
        if (fresh.length) s.push(`${fresh.length === 1 ? 'Un lead nuevo espera' : fresh.length + ' leads nuevos esperan'} tu respuesta${fresh.length <= 2 ? ': ' + fresh.map((l) => first(l.name)).join(' y ') : ''}.`)
        if (replies) s.push(`${replies === 1 ? 'Un cliente te respondió' : replies + ' clientes te respondieron'} por correo.`)
        if (today.length) s.push(`Hoy tienes ${today.length === 1 ? 'una reunión' : today.length + ' reuniones'}${today[0].time ? ', la primera a las ' + today[0].time : ''}${today[0].lead ? ' con ' + first(today[0].lead.name) : ''}.`)
        else s.push('Hoy no tienes reuniones.')
        if (owedSum) s.push(`Te deben ${money(owedSum)}.`)
        if (risk.length) s.push(`Ojo con ${first(risk[0].name)}: se está enfriando.`)
        else if (!fresh.length && !replies) s.push('Todo está en orden. Yo vigilo.')
      } else {
        s.push(`You have ${active} active client${active === 1 ? '' : 's'}.`)
        if (fresh.length) s.push(`${fresh.length === 1 ? 'One new lead is' : fresh.length + ' new leads are'} waiting for you.`)
        if (replies) s.push(`${replies} client${replies === 1 ? '' : 's'} replied by email.`)
        if (today.length) s.push(`${today.length} meeting${today.length === 1 ? '' : 's'} today${today[0].time ? ', first at ' + today[0].time : ''}.`)
        if (owedSum) s.push(`You're owed ${money(owedSum)}.`)
        if (risk.length) s.push(`Watch ${first(risk[0].name)}: going cold.`)
      }
      return s.join(' ')
    }
    const go = () => {
      if (greeted.current) return
      greeted.current = true; sessionStorage.setItem('pitta_greeted', '1')
      const text = script()
      useP.setState((st) => ({ chat: [...st.chat, { who: 'pitta', text }] }))
      if (voiceOn) speak(text, es ? 'es' : 'en')
    }
    // Espero un instante a que llegue la bandeja para contar respuestas reales.
    const wait = setTimeout(() => {
      if ((navigator as any).userActivation?.hasBeenActive) return go()
      const once = () => { removeEventListener('pointerdown', once); removeEventListener('keydown', once); go() }
      addEventListener('pointerdown', once); addEventListener('keydown', once)
    }, inbox.state === 'idle' || inbox.state === 'loading' ? 2500 : 600)
    return () => clearTimeout(wait)
  }, [loaded, booting, inbox.state])

  const last = [...chat].reverse().find((m) => m.who === 'pitta')
  const send = async (text: string, voice = false) => {
    if (!text.trim()) return
    setQ(''); setOpen(true)
    const say = await askPitta(text.trim(), lang)
    if (voice) speak(say, lang)
  }
  if (booting) return null
  return (
    <div className="pz-layer pz-presence">
      <AnimatePresence>
        {open && last && (
          <motion.div className="pz-bubble" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: T.dur.base, ease: T.ease }}>
            <button className="pz-bubble-x" onClick={() => setOpen(false)} aria-label="Cerrar">✕</button>
            <p>{last.text}</p>
            {last.pending?.map((p) => (
              <div key={p.id} className="pz-approval"><b>{p.label}</b><p>{p.preview}</p>
                <div className="pz-inline"><button className="pz-btn" onClick={() => approve(p, false)}>{es ? 'Descartar' : 'Discard'}</button><button className="pz-btn gold" onClick={() => approve(p, true)}>{es ? 'Aprobar y enviar' : 'Approve & send'}</button></div>
              </div>
            ))}
            <button className="pz-link" onClick={() => useP.setState({ view: 'pitta' })}>{es ? 'Ver conversación completa →' : 'Open full chat →'}</button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="pz-pres-row">
        <button className={`pz-orb2 ${mood}`} onClick={() => inp.current?.focus()} aria-label="PITTA" title={aiOn ? 'PITTA despierta' : 'PITTA dormida (sin gasto): entiende órdenes simples'}>
          <i /><i /><i />
        </button>
        <div className="pz-pres-text">
          <div className="pz-pres-hi">{hi}, Juan</div>
          <div className="pz-pres-brief">{mood === 'thinking' ? (es ? 'Pensando…' : 'Thinking…') : brief}</div>
          <form className="pz-pres-ask" onSubmit={(e) => { e.preventDefault(); send(q) }}>
            <input ref={inp} value={q} onChange={(e) => setQ(e.target.value)} placeholder={es ? 'Pídele algo a PITTA: “¿quién no ha pagado?”' : 'Ask PITTA: “who hasn’t paid?”'} />
            <button type="button" className={`pz-pres-mic ${mic ? 'on' : ''}`} title={es ? 'Hablar (voz gratis)' : 'Talk (free voice)'}
              aria-pressed={mic} onClick={() => { if (mic) { listen(lang, () => {}); return } const ok = listen(lang, (t) => { setQ(''); send(t, true) }, () => setMic(false), (t) => setQ(t)); if (!ok) toast(es ? 'Este navegador no tiene dictado. Usa Chrome o Safari.' : 'No dictation in this browser.', 'err'); else setMic(true) }}>
              <svg viewBox="0 0 24 24" width="15" height="15"><rect x="9" y="3" width="6" height="12" rx="3" fill="currentColor" /><path d="M5 11a7 7 0 0014 0M12 18v3" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" /></svg>
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
