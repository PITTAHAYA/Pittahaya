import { LIVE } from '../live/bridge'
import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Client } from '../data/types'
import {
  closeDeal,
  replayBoot,
  returnToNow,
  selectClient,
  setView,
  showAtRisk,
  showRevenue,
  toggleFullscreen,
  toggleRecording,
  toggleSlowmo,
} from '../lib/actions'
import { play, setMuted } from '../lib/audio'
import { startAutopilot, startReel } from '../autopilot/autopilot'
import { cam, director } from '../lib/director'
import { fmtMoney } from '../lib/format'
import { clientIndex, getState, useStore } from '../store/useStore'
import { stageLabel, toggleLang, tr, useLang, useT } from '../i18n'
import { STRINGS } from '../i18n/strings'
import { cx } from '../i18n/content'
import { Avatar } from './Avatar'
import { advance, exportCsv } from './CrmUI'
import { resetDemoAll } from '../lib/actions'

interface Cmd {
  id: string
  label: string
  hint: string
  keywords: string
  icon: string
  run: () => void
  client?: Client
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** Subsequence fuzzy score: rewards word starts and contiguous runs. Accent-insensitive ("maquina" finds "Máquina"). */
function fuzzy(q: string, text: string) {
  if (!q) return 1
  q = plain(q)
  const t = plain(text)
  if (t.includes(q)) return 100 - t.indexOf(q) + (t.startsWith(q) ? 30 : 0)
  let ti = 0
  let score = 0
  let run = 0
  for (const ch of q) {
    if (ch === ' ') continue
    const idx = t.indexOf(ch, ti)
    if (idx < 0) return 0
    run = idx === ti ? run + 1 : 0
    score += 1 + run * 2 + (idx === 0 || t[idx - 1] === ' ' ? 4 : 0)
    ti = idx + 1
  }
  return score
}

/** Command keywords plus the command's name in both languages, so "show at risk" works in the Spanish UI and vice versa. */
const kw = (key: 'cmdPipeline' | 'cmdWorld' | 'cmdGalaxy' | 'cmdRisk' | 'cmdRevenue' | 'cmdToday' | 'cmdTime' | 'cmdReel' | 'cmdAutopilot' | 'cmdLang' | 'cmdRecord' | 'cmdSlow' | 'cmdFull' | 'cmdMute' | 'cmdIntro' | 'cmdEnd' | 'cmdReset', words: string) =>
  `${words} ${STRINGS.en[key]} ${STRINGS.es[key]}`

/** Natural-language verbs in both languages: "close marco" / "cerrar marco", "open hiroshi" / "abrir hiroshi". */
const VERBS: Record<string, 'close' | 'open'> = {
  close: 'close', win: 'close', won: 'close', sign: 'close',
  open: 'open', show: 'open', go: 'open', find: 'open', call: 'open', email: 'open',
  cerrar: 'close', cierra: 'close', cerra: 'close', ganar: 'close', gana: 'close', firmar: 'close', firma: 'close',
  abrir: 'open', abre: 'open', ver: 'open', mostrar: 'open', muestra: 'open', ir: 'open', buscar: 'open', busca: 'open', llamar: 'open', llama: 'open', escribir: 'open', escribe: 'open',
}

/** A client only counts as named when the query starts one of their words ("mar" → Marco, not "at" → Mateo). */
function bestClient(query: string, clients: Client[]) {
  const q = plain(query).trim()
  const head = q.split(/\s+/)[0]
  if (head.length < 2) return null
  let best: Client | null = null
  let bs = 0
  for (const c of clients) {
    const words = plain(`${c.name} ${c.company} ${c.city} ${cx.city(c.city, 'es')}`).split(/[^a-z]+/)
    if (!words.some((w) => w.startsWith(head))) continue
    const s = Math.max(fuzzy(q, c.name), fuzzy(q, c.first) + 20, fuzzy(q, c.company) * 0.9)
    if (s > bs) {
      bs = s
      best = c
    }
  }
  return bs >= 6 ? best : null
}

export function CommandPalette() {
  const open = useStore((s) => s.paletteOpen)
  return <AnimatePresence>{open && <Palette />}</AnimatePresence>
}

function Palette() {
  const clients = useStore((s) => s.clients)
  const set = useStore((s) => s.set)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const previewed = useRef<string | null>(null)
  const t = useT()
  const lang = useLang()

  const close = () => set({ paletteOpen: false })

  const DEMO_ONLY = new Set(['time', 'reel', 'autopilot', 'record', 'slow', 'end', 'reset', 'intro', 'revenue'])
  const commands = useMemo<Cmd[]>(
    () => [
      // keywords carry both languages so either phrasing works whatever the UI language
      { id: 'pipeline', label: t.cmdPipeline, hint: t.cmdPipelineHint, keywords: kw('cmdPipeline', 'pipeline stages kanban board deals rings p etapas embudo tablero negocios anillos'), icon: '◎', run: () => setView('pipeline') },
      { id: 'world', label: t.cmdWorld, hint: t.cmdWorldHint, keywords: kw('cmdWorld', 'world globe globo map countries geography mundo mapa paises geografia'), icon: '◍', run: () => setView('world') },
      { id: 'galaxy', label: t.cmdGalaxy, hint: t.cmdGalaxyHint, keywords: kw('cmdGalaxy', 'galaxy home dashboard main galaxia inicio panel principal'), icon: '✦', run: () => setView('galaxy') },
      { id: 'risk', label: t.cmdRisk, hint: t.cmdRiskHint, keywords: kw('cmdRisk', 'at risk cold churn quiet stale danger en riesgo frio abandono silencio inactivos peligro'), icon: '!', run: showAtRisk },
      { id: 'revenue', label: t.cmdRevenue, hint: t.cmdRevenueHint, keywords: kw('cmdRevenue', 'revenue money pipeline value core total ingresos dinero valor nucleo ventas'), icon: '$', run: showRevenue },
      { id: 'today', label: t.cmdToday, hint: t.cmdTodayHint, keywords: kw('cmdToday', 'today focus tasks todo agenda hoy enfoque tareas pendientes'), icon: '☀', run: () => setView('focus') },
      { id: 'time', label: t.cmdTime, hint: t.cmdTimeHint, keywords: kw('cmdTime', 'time machine history rewind past scrub timeline year maquina del tiempo historia rebobinar pasado año'), icon: '↺', run: () => rewind() },
      { id: 'reel', label: t.cmdReel, hint: t.cmdReelHint, keywords: kw('cmdReel', 'reel instagram video 30 seconds short v segundos corto'), icon: '◉', run: () => startReel() },
      { id: 'autopilot', label: t.cmdAutopilot, hint: t.cmdAutopilotHint, keywords: kw('cmdAutopilot', 'demo autopilot tour play d piloto automatico recorrido'), icon: '▶', run: () => startAutopilot() },
      { id: 'lang', label: t.cmdLang, hint: t.cmdLangHint, keywords: kw('cmdLang', 'language idioma spanish español english ingles traducir translate l'), icon: 'Aa', run: toggleLang },
      { id: 'record', label: t.cmdRecord, hint: t.cmdRecordHint, keywords: kw('cmdRecord', 'record recording clean r grabar grabacion limpio'), icon: '●', run: toggleRecording },
      { id: 'slow', label: t.cmdSlow, hint: t.cmdSlowHint, keywords: kw('cmdSlow', 'slow motion slowmo s camara lenta lento'), icon: '◐', run: toggleSlowmo },
      { id: 'full', label: t.cmdFull, hint: t.cmdFullHint, keywords: kw('cmdFull', 'fullscreen full screen f pantalla completa'), icon: '⛶', run: toggleFullscreen },
      { id: 'mute', label: t.cmdMute, hint: t.cmdMuteHint, keywords: kw('cmdMute', 'mute sound audio m silenciar sonido'), icon: '♪', run: () => { const m = !getState().muted; setMuted(m); set({ muted: m }) } },
      { id: 'intro', label: t.cmdIntro, hint: t.cmdIntroHint, keywords: kw('cmdIntro', 'intro boot replay logo arranque repetir'), icon: '◉', run: replayBoot },
      { id: 'end', label: t.cmdEnd, hint: t.cmdEndHint, keywords: kw('cmdEnd', 'end card credits pittahaya outro tarjeta final creditos'), icon: '◆', run: () => set({ endCard: true }) },
      { id: 'reset', label: t.cmdReset, hint: `${t.cmdResetHint} · Shift+R`, keywords: kw('cmdReset', 'reset restore demo data fresh reiniciar restaurar datos'), icon: '⟲', run: resetDemoAll },
      { id: 'new', label: t.newClient, hint: 'N', keywords: 'new client create add nuevo cliente crear agregar alta', icon: '+', run: () => set({ modal: { kind: 'create' } }) },
      ...(LIVE ? [] : [{ id: 'plus7', label: t.plus7, hint: t.simDate, keywords: '+7 dias days week semana avanzar tiempo time forward +7', icon: '»', run: () => advance(7) },
      { id: 'plus1', label: t.plus1, hint: t.simDate, keywords: '+1 dia day manana tomorrow avanzar tiempo time +1', icon: '›', run: () => advance(1) }]),
      { id: 'csv', label: t.exportCsv, hint: 'CSV', keywords: 'export csv download excel exportar descargar', icon: '⇩', run: exportCsv },
      { id: 'help', label: t.help, hint: '?', keywords: 'help shortcuts keys atajos ayuda teclado', icon: '?', run: () => set({ modal: { kind: 'help' } }) },
    ].filter((c) => !LIVE || !DEMO_ONLY.has(c.id)).concat(LIVE ? [{ id: 'treasury', label: lang === 'es' ? 'Abrir Tesoro' : 'Open Treasury', hint: '$', keywords: 'tesoro treasury dinero money finanzas finance impuestos taxes iva gst cobrar facturas invoices gastos expenses', icon: '$', run: () => import('../live/fiscal').then((f) => f.useFiscal.setState({ open: true })) } as Cmd] : []),
    [set, t, lang],
  )

  const results = useMemo<Cmd[]>(() => {
    const query = plain(q.trim())
    const out: { c: Cmd; s: number }[] = []
    const [verb, ...rest] = query.split(/\s+/)
    const v = VERBS[verb]
    // a built-in command phrase ("show at risk") always beats the verb + client reading
    const restQ = rest.join(' ')
    const isCommand = commands.some((c) => plain(c.label).includes(query) || (restQ.length >= 3 && ` ${plain(c.keywords)} `.includes(` ${restQ} `)))
    if (v && rest.length && !isCommand) {
      const target = bestClient(rest.join(' '), clients)
      if (target)
        out.push({
          s: 1000,
          c: {
            id: `${v}-${target.id}`,
            label: v === 'close' ? t.closeClient(target.name) : t.openClient(target.name),
            hint: v === 'close' ? t.closeClientHint(target.company, fmtMoney(target.value)) : `${target.company} · ${stageLabel(target.stage, lang)}`,
            keywords: '',
            icon: v === 'close' ? '★' : '→',
            client: target,
            run: () => (v === 'close' ? closeDeal(target.id) : selectClient(target.id)),
          },
        })
    }
    for (const c of commands) {
      const s = Math.max(fuzzy(query, c.label), fuzzy(query, c.keywords) * 0.8)
      if (s > 3 || !query) out.push({ c, s: query ? s : 50 - commands.indexOf(c) })
    }
    if (query)
      for (const cl of clients) {
        const s = Math.max(fuzzy(query, cl.name), fuzzy(query, cl.company) * 0.9, fuzzy(query, cl.city) * 0.5, fuzzy(query, cx.city(cl.city, 'es')) * 0.5)
        if (s > 5)
          out.push({
            s: s + 5,
            c: { id: `c-${cl.id}`, label: cl.name, hint: `${cl.company} · ${stageLabel(cl.stage, lang)} · ${fmtMoney(cl.value, true)}`, keywords: '', icon: '', client: cl, run: () => selectClient(cl.id) },
          })
      }
    return out.sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.c)
  }, [q, clients, commands, t, lang])

  useEffect(() => setSel(0), [q])
  useEffect(() => input.current?.focus(), [])

  // live preview: when the query resolves to a client, the camera starts flying there
  useEffect(() => {
    const top = results[0]
    const timer = setTimeout(() => {
      const id = top?.client?.id ?? null
      if (!id || id === previewed.current) return
      previewed.current = id
      const s = getState()
      if (s.view !== 'galaxy') return
      const i = clientIndex(id)
      if (i >= 0 && top.client!.stage !== 'lost') director.flyToPlanet(i, 1.2)
    }, 380)
    return () => clearTimeout(timer)
  }, [results])

  const run = (c: Cmd | undefined) => {
    if (!c) return
    play('click')
    previewed.current = null
    close()
    setTimeout(() => c.run(), 60)
  }

  const rewind = () => {
    setView('galaxy')
    const o = { m: 9.9 }
    import('gsap').then(({ gsap }) =>
      gsap.to(o, { m: 0.2, duration: 3, ease: 'power2.inOut', onUpdate: () => getState().set({ timeMonth: o.m }), onComplete: () => void setTimeout(returnToNow, 1500) }),
    )
  }

  return (
    <motion.div className="palette-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: 'none' }} onMouseDown={(e) => e.target === e.currentTarget && (close(), previewed.current && !getState().selectedId && cam.follow >= 0 && director.home())}>
      <motion.div
        className="palette glass"
        initial={{ opacity: 0, y: -30, scale: 0.96, filter: 'blur(10px)' }}
        animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
        exit={{ opacity: 0, y: -16, scale: 0.98, filter: 'blur(6px)' }}
        transition={{ type: 'spring', stiffness: 260, damping: 24, filter: { duration: 0.3, ease: 'easeOut' } }}
      >
        <div className="palette-input">
          <span className="spark">✦</span>
          <input
            ref={input}
            data-autopilot="palette-input"
            value={q}
            placeholder={t.palettePlaceholder}
            onChange={(e) => {
              setQ(e.target.value)
              play('type', { throttle: 25 })
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setSel((s) => Math.min(results.length - 1, s + 1))
                play('tick')
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSel((s) => Math.max(0, s - 1))
                play('tick')
              } else if (e.key === 'Enter') { if (LIVE && q.trim() && (!results.length || /^(pitta|agenda|escr[ií]bele|qui[eé]n|qu[eé]|cu[aá]nto|who|what|schedule|email)\b/i.test(q.trim()))) { set({ paletteOpen: false }); import('../pz/data').then((d) => d.askPitta(q.trim(), lang === 'en' ? 'en' : 'es')) } else run(results[sel]) }
              else if (e.key === 'Escape') {
                close()
                if (previewed.current && !getState().selectedId) director.home()
              }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <div className="palette-results">
          {results.map((r, i) => (
            <motion.button
              key={r.id}
              layout
              className={`palette-row ${i === sel ? 'sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => run(r)}
              data-magnetic
            >
              <span className="palette-icon">{r.client ? <Avatar client={r.client} size={30} /> : r.icon}</span>
              <span className="palette-label">{r.label}</span>
              <span className="palette-hint">{r.hint}</span>
              {i === sel && <kbd>↵</kbd>}
            </motion.button>
          ))}
          {results.length === 0 && <div className="palette-empty">{LIVE && q.trim() ? `↵  ${lang === 'en' ? 'Ask PITTA' : 'Pedírselo a PITTA'}: “${q.trim()}”` : t.paletteEmpty}</div>}
        </div>
      </motion.div>
    </motion.div>
  )
}
