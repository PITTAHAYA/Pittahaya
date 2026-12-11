import { gsap } from 'gsap'
import { Vector3 } from 'three'
import type { Stage } from '../data/types'
import { stageLabel, tr } from '../i18n'
import { cx } from '../i18n/content'
import { clientIndex, getState, useStore, type View } from '../store/useStore'
import { play } from './audio'
import { bus } from './bus'
import { cam, director, LOST_POS, RING_R } from './director'
import { fx } from './fx'
import { fmtMoney } from './format'
import { atRisk } from './metrics'
import { sim } from './sim'
import { setTimeScale, time, wait } from './time'
import { globeState } from '../three/globeState'

export function setView(view: View) {
  const s = getState()
  if (s.booting) return
  const prev = s.view
  if (view === prev && view !== 'galaxy') view = 'galaxy'
  s.set({ view, selectedId: null, highlightRisk: false, timeMonth: view === 'galaxy' ? s.timeMonth : null })
  cam.follow = -1
  if (view !== 'world') gsap.to(fx, { world: 0, duration: 2.0, ease: 'expo.inOut' })
  if (view !== 'focus') gsap.to(fx, { focus: 0, duration: 1.2, ease: 'power2.inOut' })
  if (view !== 'pipeline') gsap.to(fx, { flatten: 0, duration: 1.6, ease: 'expo.inOut' })

  switch (view) {
    case 'galaxy':
      director.home()
      play('whooshSoft')
      break
    case 'pipeline':
      director.pipeline()
      play('rise')
      break
    case 'world':
      globeState.rot = -0.15
      director.world()
      gsap.to(fx, { world: 1, duration: 2.6, ease: 'expo.inOut' })
      play('whoosh')
      play('sparkle', { rate: 0.8 })
      break
    case 'focus':
      director.focus()
      gsap.to(fx, { focus: 1, duration: 1.4, ease: 'power2.inOut' })
      play('whooshSoft', { rate: 0.8 })
      break
  }
}

export function selectClient(id: string, opts: { tab?: 'overview' | 'emails' } = {}) {
  const s = getState()
  if (s.booting) return
  const i = clientIndex(id)
  if (i < 0) return
  const c = s.clients[i]
  if (c.stage === 'lost') {
    s.toast(tr().wasLost(c.company), 'red')
    return
  }
  if (s.view !== 'galaxy') {
    s.set({ view: 'galaxy' })
    gsap.to(fx, { world: 0, flatten: 0, focus: 0, duration: 1.6, ease: 'expo.inOut' })
  }
  s.set({ selectedId: id, panelTab: opts.tab ?? 'overview', highlightRisk: false })
  director.flyToPlanet(i)
  play('whoosh')
}

export function closePanel() {
  const s = getState()
  if (!s.selectedId) return
  s.set({ selectedId: null, composeFor: null })
  cam.follow = cam.follow // keep following until the blend reaches zero
  director.home(1.4)
  play('whooshSoft', { rate: 1.1 })
}

export function escape() {
  const s = getState()
  if (s.endCard) return s.set({ endCard: false })
  if (s.paletteOpen) return s.set({ paletteOpen: false })
  if (s.filePreview) return s.set({ filePreview: null })
  if (s.selectedId) return closePanel()
  if (s.timeMonth !== null) return returnToNow()
  if (s.highlightRisk) {
    s.set({ highlightRisk: false })
    return director.home()
  }
  if (s.view !== 'galaxy') return setView('galaxy')
}

export function returnToNow() {
  const s = getState()
  if (s.timeMonth === null) return
  const o = { m: s.timeMonth }
  gsap.to(o, {
    m: 9.9,
    duration: 1.1,
    ease: 'power3.inOut',
    onUpdate: () => getState().set({ timeMonth: o.m }),
    onComplete: () => getState().set({ timeMonth: null }),
  })
}

export function toggleRecording() {
  const s = getState()
  const on = !s.recording
  s.set({ recording: on })
  gsap.to(fx, { recording: on ? 1 : 0, duration: 0.6 })
  play('click')
}

export function toggleSlowmo() {
  const s = getState()
  const on = !s.slowmo
  s.set({ slowmo: on })
  setTimeScale(on ? 0.5 : 1)
  s.toast(on ? tr().slowOn : tr().slowOff, 'cyan')
}

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)
  else document.documentElement.requestFullscreen().catch(() => undefined)
}

export function showAtRisk() {
  const s = getState()
  if (s.view !== 'galaxy') setView('galaxy')
  s.set({ highlightRisk: true, selectedId: null })
  director.overview()
  const list = atRisk(s.clients)
  const exposed = list.reduce((a, c) => a + c.value, 0)
  s.toast(tr().riskToast(list.length, fmtMoney(exposed, true)), 'red')
  play('bass', { volume: 0.35, rate: 1.6 })
}

export function showRevenue() {
  const s = getState()
  if (s.view !== 'galaxy') setView('galaxy')
  s.set({ selectedId: null })
  director.core()
  bus.emit('pulseRevenue')
  play('chime', { volume: 0.25 })
}

/** Ring stage for a drop radius in Pipeline mode. */
export function stageForRadius(r: number): Stage {
  if (r < 9) return 'won'
  if (r < 17.25) return 'negotiation'
  if (r < 23.75) return 'proposal'
  if (r < 30.5) return 'qualified'
  return 'lead'
}

export function ringIndex(stage: Stage) {
  return ['lead', 'qualified', 'proposal', 'negotiation', 'won'].indexOf(stage)
}

/** Drop a dragged planet: advance stage, trigger supernova (won) or black hole (lost). */
export function dropPlanet(i: number, world: Vector3) {
  const s = getState()
  const c = s.clients[i]
  const ov = sim.override[i]
  if (world.distanceTo(LOST_POS) < 7.5) return blackHole(i)
  const r = Math.hypot(world.x, world.z)
  const stage = stageForRadius(r)
  if (stage === 'won') return supernova(i)

  // continue orbiting from where it was dropped, then glide into the new ring
  sim.ringR[i] = r
  sim.angle[i] = Math.atan2(world.z, world.x)
  gsap.to(ov, { active: 0, duration: 0.35, ease: 'power2.out' })
  if (stage !== c.stage) {
    s.moveStage(c.id, stage)
    play('chime', { volume: 0.22, rate: 1.25 })
    const forward = ringIndex(stage) > ringIndex(c.stage)
    s.toast(`${c.company} → ${stageLabel(stage)}`, forward ? 'pink' : 'cyan')
  } else play('tick')
}

export async function supernova(i: number) {
  const s = getState()
  const c = s.clients[i]
  const ov = sim.override[i]
  if (ov.active < 0.99) {
    ov.pos.copy(sim.pos[i])
    ov.active = 1
  }
  play('whooshSoft', { rate: 1.4 })
  // fall into the core
  await new Promise<void>((res) => {
    gsap.to(ov.pos, { x: 0, y: 0, z: 0, duration: 0.42, ease: 'power3.in', onComplete: res })
    gsap.to(sim.scaleOverride, { [i]: 0.25, duration: 0.42, ease: 'power2.in' })
  })
  sim.scaleOverride[i] = 0

  // impact
  play('supernova')
  bus.emit('supernova', { index: i, value: c.value, name: c.company })
  bus.emit('supernova3d')
  director.shake(1)
  fx.wave.x = sim.core.x / sim.width
  fx.wave.y = 1 - sim.core.y / sim.height
  gsap.fromTo(fx.wave, { radius: 0, strength: 1 }, { radius: 1.25, strength: 0, duration: 1.8, ease: 'power2.out' })
  gsap.fromTo(fx, { bloomBoost: 1.8, coreFlash: 1.2, chromaBoost: 0.0035 }, { bloomBoost: 0, coreFlash: 0, chromaBoost: 0, duration: 1.6, ease: 'power3.out' })

  getState().moveStage(c.id, 'won')
  await wait(700)
  ov.active = 0
  sim.scaleOverride[i] = 1
  sim.ringR[i] = RING_R.won
}

export async function blackHole(i: number) {
  const s = getState()
  const c = s.clients[i]
  const ov = sim.override[i]
  if (ov.active < 0.99) {
    ov.pos.copy(sim.pos[i])
    ov.active = 1
  }
  play('bass')
  const o = { t: 0 }
  const start = ov.pos.clone()
  const rel = start.clone().sub(LOST_POS)
  const r0 = Math.max(1, Math.hypot(rel.x, rel.z))
  const a0 = Math.atan2(rel.z, rel.x)
  gsap.to(fx, { lostGlow: 1, duration: 0.6, yoyo: true, repeat: 1, ease: 'power2.inOut' })
  await new Promise<void>((res) =>
    gsap.to(o, {
      t: 1,
      duration: 1.4,
      ease: 'power2.in',
      onUpdate: () => {
        const r = r0 * (1 - o.t)
        const a = a0 + o.t * 9
        ov.pos.set(LOST_POS.x + Math.cos(a) * r, 0, LOST_POS.z + Math.sin(a) * r)
        sim.scaleOverride[i] = 1 - o.t * 0.95
      },
      onComplete: res,
    }),
  )
  sim.scaleOverride[i] = 0
  director.shake(0.25)
  getState().moveStage(c.id, 'lost')
  s.toast(tr().markedLost(c.company), 'red')
  await wait(400)
  ov.active = 0
  sim.scaleOverride[i] = 1
}

let closing = false
/** Command-palette flow: fly to the client, then pull them into the core. */
export async function closeDeal(id: string) {
  if (closing) return
  const s = getState()
  const i = clientIndex(id)
  if (i < 0) return
  const c = s.clients[i]
  if (c.stage === 'won' || c.stage === 'lost') {
    s.toast(tr().alreadyStage(c.company, stageLabel(c.stage)), 'cyan')
    return selectClient(id)
  }
  closing = true
  try {
    selectClient(id)
    await wait(2200)
    getState().set({ selectedId: null })
    setView('pipeline')
    await wait(1900)
    // glide along a spiral into the core
    const ov = sim.override[i]
    ov.pos.copy(sim.pos[i])
    ov.active = 1
    sim.drag = i
    const start = ov.pos.clone()
    const a0 = Math.atan2(start.z, start.x)
    const r0 = Math.hypot(start.x, start.z)
    const o = { t: 0 }
    await new Promise<void>((res) =>
      gsap.to(o, {
        t: 1,
        duration: 1.5,
        ease: 'power2.inOut',
        onUpdate: () => {
          const r = r0 * (1 - o.t) + 4 * o.t
          const a = a0 - o.t * 1.6
          ov.pos.set(Math.cos(a) * r, 0, Math.sin(a) * r)
          const st = stageForRadius(r)
          fx.ringGlow.forEach((_, k) => (fx.ringGlow[k] = k === ringIndex(st) ? 1 : fx.ringGlow[k] * 0.9))
          const sc = sim.screen[i]
          fx.lens.x = sc.x / sim.width
          fx.lens.y = 1 - sc.y / sim.height
          fx.lens.strength = Math.sin(o.t * Math.PI) * 0.9
        },
        onComplete: res,
      }),
    )
    sim.drag = -1
    fx.lens.strength = 0
    fx.ringGlow.fill(0)
    await supernova(i)
  } finally {
    closing = false
  }
}

export async function completeFocusTask(id: string, from: Vector3) {
  const s = getState()
  const c = s.clients.find((x) => x.id === id)
  if (!c) return
  bus.emit('stream', { from })
  play('sparkle')
  setTimeout(() => play('chime', { volume: 0.18, rate: 1.5 }), 1300 / time.scale)
  await wait(500)
  s.completeTask(id)
  s.toast(tr().taskDoneToast(cx.task(c.taskKey, c.nextTask), c.first), 'gold')
}

/** Shift+R / palette: restore the exact seeded state in place (no reload) and fly home. */
export function resetDemoAll() {
  const s = getState()
  if (s.autopilot) return
  gsap.to(fx, { world: 0, flatten: 0, focus: 0, duration: 0.6, ease: 'power2.inOut' })
  s.resetDemo()
  getState().set({ view: 'galaxy', paletteOpen: false })
  cam.follow = -1
  director.home(0.9)
  play('whooshSoft', { rate: 1.2 })
  s.toast(tr().resetDone, 'cyan')
}

export function replayBoot() {
  const s = getState()
  if (s.booting) return
  s.set({ booting: true, bootRun: s.bootRun + 1, selectedId: null, view: 'galaxy', timeMonth: null, highlightRisk: false, endCard: false })
}

export { useStore }
