import { gsap } from 'gsap'
import { Vector3 } from 'three'
import { fx } from './fx'
import { sim } from './sim'

/** Camera state. The rig converts this to a camera transform every frame. */
export const cam = {
  azimuth: 0.55,
  polar: 1.08,
  distance: 66,
  target: new Vector3(),
  follow: -1,
  followBlend: 0,
  shift: 0, // horizontal view offset (fraction of width): subject moves to the left third
  userAz: 0,
  userPolar: 0,
  userZoom: 1,
  autoRotate: 0.018,
  lift: 0, // vertical offset of the follow target
}

/** Effective look-at point computed by the rig (includes follow blending). */
export const effTarget = new Vector3()

// higher camera angle + wider orbit gaps keep neighbouring orbits from visually overlapping
export const HOME = { polar: 0.88, distance: 78, targetY: -11 } // look slightly below the plane so the galaxy sits above the bottom bar
export const PIPELINE = { polar: 0.04, distance: 104 }
export const RING_R = { lead: 34, qualified: 27, proposal: 20.5, negotiation: 14, won: 7, lost: 0 } as const
export const LOST_POS = new Vector3(52, 0, 20)

const EASE = 'expo.inOut'

function killCam() {
  gsap.killTweensOf(cam)
  gsap.killTweensOf(cam.target)
}

/** Nearest equivalent azimuth so tweens never spin the long way round. */
function nearestAz(target: number) {
  const cur = cam.azimuth + cam.userAz
  const k = Math.round((cur - target) / (Math.PI * 2))
  return target + k * Math.PI * 2
}

function settleUser(dur: number) {
  // fold user rotation into the base azimuth so we can tween both cleanly
  cam.azimuth += cam.userAz
  cam.userAz = 0
  gsap.to(cam, { userPolar: 0, userZoom: 1, duration: dur, ease: EASE })
}

export const director = {
  home(dur = 1.6) {
    killCam()
    settleUser(dur)
    gsap.to(cam, { polar: HOME.polar, distance: HOME.distance, followBlend: 0, shift: 0, lift: 0, autoRotate: 0.018, duration: dur, ease: EASE })
    gsap.to(cam.target, { x: 0, y: HOME.targetY, z: 0, duration: dur, ease: EASE })
    gsap.to(fx, { dof: 0, focusPlanet: 0, duration: dur * 0.8, ease: 'power2.out' })
  },

  flyToPlanet(i: number, dur = 1.2) {
    killCam()
    settleUser(dur)
    const p = sim.pos[i]
    const size = Math.max(0.6, sim.size[i])
    // view the planet from slightly off the core axis so its lit hemisphere faces the lens
    // camera sits off to the side of the core-planet line so the planet is lit three-quarters front-on
    // (texture readable) and the bright core stays out of frame
    const toCore = Math.atan2(-p.x, -p.z)
    const az = nearestAz(toCore + 1.15)
    if (cam.follow !== i) {
      cam.target.copy(effTarget)
      cam.followBlend = 0
    }
    cam.follow = i
    gsap.to(cam, {
      followBlend: 1,
      distance: 5 + size * 7.5,
      polar: 1.36,
      azimuth: az,
      shift: 0.17,
      lift: 0,
      autoRotate: 0.035,
      duration: dur,
      ease: EASE,
    })
    gsap.to(fx, { dof: 1, focusPlanet: 1, duration: dur, ease: EASE })
  },

  pipeline(dur = 1.6) {
    killCam()
    settleUser(dur)
    gsap.to(cam, { polar: PIPELINE.polar, distance: PIPELINE.distance, azimuth: nearestAz(0), followBlend: 0, shift: 0, lift: 0, autoRotate: 0, duration: dur, ease: EASE })
    gsap.to(cam.target, { x: 0, y: 0, z: 0, duration: dur, ease: EASE })
    gsap.to(fx, { flatten: 1, dof: 0, focusPlanet: 0, duration: dur, ease: EASE })
  },

  world(dur = 2.2) {
    killCam()
    settleUser(dur)
    gsap.to(cam, { polar: 1.3, distance: 80, azimuth: nearestAz(0), followBlend: 0, shift: -0.05, lift: 0, autoRotate: 0, duration: dur, ease: EASE })
    gsap.to(cam.target, { x: 0, y: 0, z: 0, duration: dur, ease: EASE })
    gsap.to(fx, { dof: 0, focusPlanet: 0, flatten: 0, duration: dur * 0.7, ease: EASE })
  },

  focus(dur = 1.6) {
    killCam()
    settleUser(dur)
    gsap.to(cam, { polar: 1.42, distance: 46, azimuth: nearestAz(0), followBlend: 0, shift: 0, lift: 0, autoRotate: 0, duration: dur, ease: EASE })
    gsap.to(cam.target, { x: 0, y: 3, z: 0, duration: dur, ease: EASE })
    gsap.to(fx, { dof: 0, focusPlanet: 0, flatten: 0, duration: dur, ease: EASE })
  },

  core(dur = 1.4) {
    killCam()
    settleUser(dur)
    gsap.to(cam, { polar: 1.18, distance: 24, followBlend: 0, shift: 0.12, lift: 0, autoRotate: 0.05, duration: dur, ease: EASE })
    gsap.to(cam.target, { x: 0, y: 0, z: 0, duration: dur, ease: EASE })
    gsap.to(fx, { dof: 0, focusPlanet: 0, duration: dur, ease: EASE })
  },

  overview(dur = 1.6) {
    killCam()
    settleUser(dur)
    gsap.to(cam, { polar: 0.72, distance: 78, followBlend: 0, shift: 0, lift: 0, autoRotate: 0.012, duration: dur, ease: EASE })
    gsap.to(cam.target, { x: 0, y: 0, z: 0, duration: dur, ease: EASE })
    gsap.to(fx, { dof: 0, focusPlanet: 0, duration: dur, ease: EASE })
  },

  bootStart() {
    killCam()
    Object.assign(cam, { azimuth: 0.55, polar: 1.12, distance: 200, followBlend: 0, follow: -1, shift: 0, userAz: 0, userPolar: 0, userZoom: 1, autoRotate: 0, lift: 0 })
    cam.target.set(0, 0, 0)
  },

  bootFly(dur = 2.4) {
    killCam()
    gsap.to(cam, { distance: HOME.distance, polar: HOME.polar, azimuth: 0.55 + 0.35, duration: dur, ease: 'power3.inOut' })
    gsap.to(cam.target, { y: HOME.targetY, duration: dur, ease: 'power3.inOut' })
    gsap.to(cam, { autoRotate: 0.018, duration: 1, delay: dur })
  },

  shake(amount = 1) {
    gsap.fromTo(fx, { shake: amount }, { shake: 0, duration: 0.9, ease: 'power3.out', overwrite: true })
  },
}
