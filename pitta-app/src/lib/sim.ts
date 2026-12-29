import { Vector3 } from 'three'

export const MAX_PLANETS = 64

export interface ScreenPoint {
  x: number
  y: number
  r: number
  visible: boolean
}

/**
 * Mutable per-frame simulation state shared between the WebGL scene and the DOM layer.
 * Kept outside React so 60fps updates never trigger renders.
 */
export const sim = {
  pos: Array.from({ length: MAX_PLANETS }, () => new Vector3()),
  screen: Array.from({ length: MAX_PLANETS }, (): ScreenPoint => ({ x: -999, y: -999, r: 0, visible: false })),
  ringR: new Float32Array(MAX_PLANETS).fill(-1),
  angle: new Float32Array(MAX_PLANETS),
  size: new Float32Array(MAX_PLANETS),
  /** 1 = normal, animates to 0 when a planet is absorbed (supernova / black hole). */
  scaleOverride: new Float32Array(MAX_PLANETS).fill(1),
  /** 0..1 existence (fades planets in when created and out when deleted or filtered) */
  vis: new Float32Array(MAX_PLANETS),
  /** smoothed health visuals per planet: cooling (dim + drift) and risk (red pulse) */
  cool: new Float32Array(MAX_PLANETS),
  riskV: new Float32Array(MAX_PLANETS),
  glow: new Float32Array(MAX_PLANETS),
  /** 1 → 0 flash when a client is re-warmed (follow-up sent, activity logged) */
  warm: new Float32Array(MAX_PLANETS),
  /** world-space override position while dragged or animated by a scripted move */
  override: Array.from({ length: MAX_PLANETS }, () => ({ active: 0, pos: new Vector3() })),
  hover: -1,
  drag: -1,
  dragRing: -1,
  pointer: { x: -100, y: -100, down: false, inside: false },
  ghost: { active: false, x: -100, y: -100 },
  core: { x: 0, y: 0 },
  lostZone: { x: 0, y: 0, r: 0 },
  ringLabels: Array.from({ length: 5 }, () => ({ x: -999, y: -999 })),
  globe: [] as ScreenPoint[],
  hq: { x: -999, y: -999, visible: false },
  globeHover: -1,
  moons: [] as ScreenPoint[],
  moonHover: -1,
  /** screen → ground-plane (y=0) projection, installed by the WebGL interaction layer */
  toWorld: null as null | ((x: number, y: number) => Vector3 | null),
  width: 1920,
  height: 1080,
}

/** Where the cursor actor currently is: the ghost (autopilot) or the real mouse. */
export const actor = () => (sim.ghost.active ? sim.ghost : sim.pointer)

/** Clear per-planet state (al recargar los datos). */
export function resetSim() {
  sim.ringR.fill(-1)
  sim.scaleOverride.fill(1)
  sim.vis.fill(0)
  sim.warm.fill(0)
  sim.override.forEach((o) => (o.active = 0))
  sim.hover = -1
  sim.drag = -1
}

/** A client was removed from the array: shift every per-planet slot after it down by one. */
export function removeSimIndex(i: number) {
  const typed = [sim.ringR, sim.angle, sim.size, sim.scaleOverride, sim.vis, sim.cool, sim.riskV, sim.glow, sim.warm]
  for (const a of typed) {
    a.copyWithin(i, i + 1)
    a[a.length - 1] = 0
  }
  sim.ringR[MAX_PLANETS - 1] = -1
  sim.scaleOverride[MAX_PLANETS - 1] = 1
  for (let k = i; k < MAX_PLANETS - 1; k++) {
    sim.pos[k].copy(sim.pos[k + 1])
    sim.override[k].active = sim.override[k + 1].active
    sim.override[k].pos.copy(sim.override[k + 1].pos)
  }
  sim.override[MAX_PLANETS - 1].active = 0
  sim.hover = -1
}
