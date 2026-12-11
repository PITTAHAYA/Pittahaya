import { gsap } from 'gsap'
import { tr } from '../i18n'
import { NOW_MONTH } from '../data/clients'
import { closePanel, dropPlanet, selectClient, setView } from '../lib/actions'
import { play } from '../lib/audio'
import { bus } from '../lib/bus'
import { director } from '../lib/director'
import { sim } from '../lib/sim'
import { fx } from '../lib/fx'
import { time, wait } from '../lib/time'
import { clientIndex, getState } from '../store/useStore'
import { bootControl } from '../ui/Boot'
import { scrub } from '../ui/TimeMachine'

/**
 * Demo Autopilot (D): a scripted ~45s cinematic tour performed by a ghost cursor,
 * so a flawless take is possible every time.
 *
 *  0.0s  Boot sequence (seed → wordmark → shatter → fly-in)
 *  5.0s  Ghost cursor glides across planets (hover cards)
 *  7.5s  Click Marco Salazar → cinematic dolly + panel
 * 10.0s  AI Insight types out → click "Draft" → email streams in → Send
 * 20.0s  Close panel → Pipeline mode (galaxy flattens)
 * 23.5s  Drag Marco's planet through the rings into the core → SUPERNOVA
 * 30.0s  World view: particle morph to globe, arcs fly from Vancouver HQ
 * 35.0s  Back to galaxy → Revenue Time Machine rewinds Jan and returns
 * 41.5s  End card: "Built by PITTAHAYA"
 */

let ctrl: AbortController | null = null

function tween(target: object, vars: gsap.TweenVars, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const tw = gsap.to(target, { ...vars, onComplete: resolve })
    signal.addEventListener('abort', () => {
      tw.kill()
      reject(new DOMException('aborted', 'AbortError'))
    })
  })
}

type Pt = { x: number; y: number }

/**
 * Human-looking mouse travel: a curved path with an off-centre bend, ease in/out,
 * a small overshoot past the target that settles back, and a faint hand tremor.
 * Works with moving targets (planets) by re-reading the target every frame.
 */
async function moveTo(target: Pt | (() => Pt), dur: number, signal: AbortSignal) {
  const g = sim.ghost
  const sx = g.x
  const sy = g.y
  const get = typeof target === 'function' ? target : () => target
  const first = get()
  const dist = Math.hypot(first.x - sx, first.y - sy)
  const bendSign = Math.random() > 0.5 ? 1 : -1
  const bend = bendSign * Math.min(140, dist * (0.1 + Math.random() * 0.1))
  const over = Math.min(14, dist * 0.035)
  const seed = Math.random() * 100
  const o = { t: 0 }
  await tween(
    o,
    {
      t: 1,
      duration: dur,
      ease: 'power2.inOut',
      onUpdate: () => {
        const p = get()
        const dx = p.x - sx
        const dy = p.y - sy
        const len = Math.hypot(dx, dy) || 1
        const ux = dx / len
        const uy = dy / len
        // overshoot point just past the target, along the direction of travel
        const ex = p.x + ux * over
        const ey = p.y + uy * over
        // control point 40% along, pushed sideways: hands move in arcs, not lines
        const cx = sx + dx * 0.4 - uy * bend
        const cy = sy + dy * 0.4 + ux * bend
        let x: number
        let y: number
        if (o.t < 0.9) {
          const u = o.t / 0.9
          x = (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * cx + u * u * ex
          y = (1 - u) * (1 - u) * sy + 2 * (1 - u) * u * cy + u * u * ey
        } else {
          const u = (o.t - 0.9) / 0.1
          const k = 1 - (1 - u) * (1 - u)
          x = ex + (p.x - ex) * k
          y = ey + (p.y - ey) * k
        }
        const tremor = Math.sin(o.t * Math.PI) * 0.6
        g.x = x + Math.sin(performance.now() / 41 + seed) * tremor
        g.y = y + Math.cos(performance.now() / 53 + seed) * tremor
      },
    },
    signal,
  )
}

function el(name: string) {
  return document.querySelector<HTMLElement>(`[data-autopilot="${name}"]`)
}

function center(name: string): Pt {
  const r = el(name)?.getBoundingClientRect()
  return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: sim.width / 2, y: sim.height / 2 }
}

function ghostClick() {
  bus.emit('ghostClick', { x: sim.ghost.x, y: sim.ghost.y })
}

async function click(name: string, signal: AbortSignal, dur = 0.85) {
  await moveTo(() => center(name), dur, signal)
  await wait(140 + Math.random() * 90, signal) // the little hesitation before a real click
  // a button that is still busy (e.g. Send while the draft streams) gets a moment to enable
  for (let k = 0; k < 30 && (el(name) as HTMLButtonElement | null)?.disabled; k++) await wait(50, signal)
  ghostClick()
  el(name)?.click()
}

/** Drag a planet in Pipeline mode along a slingshot arc into the core, then drop it. */
async function dragIntoCore(i: number, dur: number, signal: AbortSignal) {
  ghostClick()
  play('click')
  const ov = sim.override[i]
  ov.pos.copy(sim.pos[i])
  sim.drag = i
  gsap.to(ov, { active: 1, duration: 0.2 })
  const start = { x: sim.ghost.x, y: sim.ghost.y }
  const o = { t: 0 }
  await tween(
    o,
    {
      t: 1,
      duration: dur,
      ease: 'power2.inOut',
      onUpdate: () => {
        const c = sim.core
        // swing around the core like a slingshot, crossing the rings
        const ang = Math.sin(o.t * Math.PI) * 0.9
        const dx = start.x - c.x
        const dy = start.y - c.y
        const r = 1 - o.t
        const x = c.x + (dx * Math.cos(ang) - dy * Math.sin(ang)) * r
        const y = c.y + (dx * Math.sin(ang) + dy * Math.cos(ang)) * r
        sim.ghost.x = x
        sim.ghost.y = y
        const w = sim.toWorld?.(x, y)
        if (w) ov.pos.set(w.x, 0, w.z)
      },
    },
    signal,
  )
  sim.drag = -1
  ghostClick()
  dropPlanet(i, ov.pos.clone())
}

/** Big on-screen caption for muted viewers (toggle with C). */
function caption(text: string, ms = 2400) {
  bus.emit('caption', { text, ms })
}

const planetPt = (i: number) => () => ({ x: sim.screen[i].x, y: sim.screen[i].y })

async function script(signal: AbortSignal) {
  const s = getState()
  const W = window.innerWidth
  const H = window.innerHeight

  // fresh take
  s.resetDemo()
  s.set({ paletteOpen: false, endCard: false, selectedId: null, view: 'galaxy', timeMonth: null, composeFor: null })
  sim.ghost.x = W * 0.66
  sim.ghost.y = H * 0.82
  sim.ghost.active = true
  s.set({ booting: true, bootRun: getState().bootRun + 1 })
  await wait(80, signal)
  await bootControl.done
  await wait(500, signal)

  // hover tour
  const clients = getState().clients
  for (const id of ['grace-whitfield', 'hannah-goldberg']) {
    const i = clientIndex(id)
    if (i < 0 || !sim.screen[i].visible) continue
    await moveTo(planetPt(i), 0.9, signal)
    await wait(550, signal)
  }

  // dive into Marco
  const marco = clientIndex('marco-salazar')
  await moveTo(planetPt(marco), 1.0, signal)
  await wait(350, signal)
  ghostClick()
  selectClient(clients[marco].id)
  await wait(1100, signal)
  await moveTo({ x: W - 420, y: H * 0.56 }, 1.2, signal)
  await wait(2700, signal)

  // AI draft → send
  await click('draft', signal)
  await moveTo({ x: W - 360, y: H * 0.7 }, 1.6, signal)
  await wait(3000, signal)
  await click('send', signal, 0.7)
  await wait(1100, signal)
  await click('close-panel', signal, 0.8)
  await wait(1400, signal)

  // Pipeline mode → drag Marco into the core
  await click('mode-pipeline', signal)
  await wait(1900, signal)
  await moveTo(planetPt(marco), 1.0, signal)
  await wait(250, signal)
  await dragIntoCore(marco, 2.3, signal)
  await moveTo({ x: sim.core.x + 260, y: sim.core.y + 200 }, 1.4, signal)
  await wait(2300, signal)

  // World view
  await click('mode-world', signal)
  await wait(2900, signal)
  const vis = sim.globe.map((p, i) => ({ p, i, v: getState().clients[i]?.value ?? 0 })).filter((x) => x.p.visible)
  vis.sort((a, b) => b.v - a.v)
  if (vis[0]) {
    const idx = vis[0].i
    await moveTo(() => sim.globe[idx], 1.0, signal)
    await wait(1500, signal)
  }

  // Time machine
  await click('mode-galaxy', signal)
  await wait(1700, signal)
  const track = el('tm-track')?.getBoundingClientRect()
  if (track) {
    const xAt = (m: number) => track.left + (m / 12) * track.width
    const y = track.top + track.height / 2
    await moveTo({ x: xAt(NOW_MONTH), y }, 0.9, signal)
    ghostClick()
    const m = { v: NOW_MONTH }
    await tween(m, { v: 0.25, duration: 2.2, ease: 'power2.inOut', onUpdate: () => { scrub.set(m.v); sim.ghost.x = xAt(m.v) } }, signal)
    await wait(450, signal)
    await tween(m, { v: NOW_MONTH, duration: 2.0, ease: 'power2.inOut', onUpdate: () => { scrub.set(m.v); sim.ghost.x = xAt(m.v) } }, signal)
    getState().set({ timeMonth: null })
    await moveTo({ x: W * 0.7, y: H * 0.62 }, 0.8, signal)
  }

  // End card
  getState().set({ endCard: true })
  await wait(5200, signal)
}

/**
 * Reel (V): a 30-second cut of the most shareable moments, paced for Instagram.
 * Beats are pinned to the reel clock so every take is the same length.
 *
 *  0.0s  Particle burst → NEBULA wordmark → fly into the galaxy (hook)
 *  3.6s  "Every client is a planet." — cursor drifts in, hovers a $410K deal
 *  5.6s  Click Marco Salazar → cinematic dolly, client panel slides in
 *  6.8s  "AI spots deals going cold." — the insight types itself
 *  9.0s  Click Draft → "…and writes the follow-up for you." → Send
 * 13.6s  Pipeline mode → "Drag a deal into the core…"
 * 16.4s  Drop → SUPERNOVA, "+$320,000" flies into revenue — "…and watch it close."
 * 20.2s  World view: galaxy morphs into a globe — "Your whole pipeline, worldwide."
 * 24.6s  Back to the galaxy → "Rewind your entire year." (time machine)
 * 28.4s  End card: Built by PITTAHAYA
 */
async function reelScript(signal: AbortSignal) {
  const s = getState()
  const W = window.innerWidth
  const H = window.innerHeight
  let elapsed = 0
  let last = performance.now()
  let raf = 0
  const tick = () => {
    const now = performance.now()
    elapsed += ((now - last) / 1000) * time.scale
    last = now
    raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  signal.addEventListener('abort', () => cancelAnimationFrame(raf))
  /** wait until the reel clock reaches t seconds */
  const at = async (t: number) => {
    const ms = (t - elapsed) * 1000
    if (ms > 0) await wait(ms, signal)
  }

  // fresh take, clean frame
  s.resetDemo()
  s.set({ paletteOpen: false, endCard: false, selectedId: null, view: 'galaxy', timeMonth: null, composeFor: null, filePreview: null })
  sim.ghost.x = W + 60
  sim.ghost.y = H * 0.78
  sim.ghost.active = true
  s.set({ booting: true, bootRun: getState().bootRun + 1 })
  await wait(60, signal)
  await bootControl.done

  // planets: hover a big deal so its card pops
  await at(3.5)
  caption(tr().capPlanet, 2300)
  const hiroshi = clientIndex('grace-whitfield')
  await moveTo(planetPt(hiroshi), 0.95, signal)
  await at(5.0)
  const marco = clientIndex('marco-salazar')
  await moveTo(planetPt(marco), 0.6, signal)
  await wait(180, signal)
  ghostClick()
  selectClient(getState().clients[marco].id)

  // AI insight → AI draft → send
  await at(6.8)
  caption(tr().capCold, 2200)
  await moveTo({ x: W * 0.6, y: H * 0.62 }, 1.0, signal)
  await at(8.6)
  await click('draft', signal, 0.55)
  await at(9.3)
  caption(tr().capWrites, 2600)
  // rest inside the AI draft (not over an old email) while it writes itself
  await moveTo(() => { const c = center('send'); return { x: c.x + W * 0.09, y: c.y - H * 0.09 } }, 1.2, signal)
  await at(11.9)
  await click('send', signal, 0.5)

  // pipeline: pull the deal into the core
  await at(12.9)
  await click('close-panel', signal, 0.55)
  await at(13.7)
  await click('mode-pipeline', signal, 0.6)
  await at(15.2)
  caption(tr().capDrag, 1900)
  await moveTo(planetPt(marco), 0.6, signal)
  await wait(120, signal)
  await dragIntoCore(marco, 1.45, signal)
  await at(17.2)
  caption(tr().capClose, 2400)
  await moveTo({ x: sim.core.x + W * 0.16, y: sim.core.y + H * 0.2 }, 1.2, signal)

  // world
  await at(19.9)
  await click('mode-world', signal, 0.6)
  await at(21.0)
  caption(tr().capWorld, 2500)
  await at(22.4)
  const vis = sim.globe.map((p, i) => ({ p, i, v: getState().clients[i]?.value ?? 0 })).filter((x) => x.p.visible)
  vis.sort((a, b) => b.v - a.v)
  if (vis[0]) {
    const idx = vis[0].i
    await moveTo(() => sim.globe[idx], 0.7, signal)
  }

  // time machine
  await at(23.9)
  await click('mode-galaxy', signal, 0.55)
  await at(25.2)
  caption(tr().capRewind, 2600)
  const track = el('tm-track')?.getBoundingClientRect()
  if (track) {
    const xAt = (m: number) => track.left + (m / 12) * track.width
    const y = track.top + track.height / 2
    await moveTo({ x: xAt(NOW_MONTH), y }, 0.5, signal)
    ghostClick()
    const m = { v: NOW_MONTH }
    await tween(m, { v: 0.25, duration: 1.15, ease: 'power2.inOut', onUpdate: () => { scrub.set(m.v); sim.ghost.x = xAt(m.v) } }, signal)
    await wait(150, signal)
    await tween(m, { v: NOW_MONTH, duration: 1.0, ease: 'power2.inOut', onUpdate: () => { scrub.set(m.v); sim.ghost.x = xAt(m.v) } }, signal)
    getState().set({ timeMonth: null })
  }

  // end card
  await at(28.4)
  sim.ghost.active = false
  getState().set({ endCard: true })
  await at(32)
}

async function run(mode: 'tour' | 'reel') {
  if (ctrl) return stopAutopilot()
  ctrl = new AbortController()
  const s = getState()
  const wasRecording = s.recording
  // scripted takes always record clean: no hints, no system cursor
  if (!wasRecording) s.set({ recording: true })
  gsap.to(fx, { recording: 1, duration: 0.3 })
  s.set({ autopilot: true, demoMode: mode })
  try {
    await (mode === 'reel' ? reelScript(ctrl.signal) : script(ctrl.signal))
  } catch {
    /* aborted */
  } finally {
    sim.ghost.active = false
    if (sim.drag >= 0) {
      sim.override[sim.drag].active = 0
      sim.drag = -1
    }
    bus.emit('caption', null)
    getState().set({ autopilot: false, demoMode: null })
    if (!wasRecording) {
      getState().set({ recording: false })
      gsap.to(fx, { recording: 0, duration: 0.3 })
    }
    if (getState().selectedId && ctrl.signal.aborted) closePanel()
    ctrl = null
  }
}

export function stopAutopilot() {
  ctrl?.abort()
}

export const startAutopilot = () => run('tour')
export const startReel = () => run('reel')
