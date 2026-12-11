import { useFrame, useThree } from '@react-three/fiber'
import { PerspectiveCamera, Vector3 } from 'three'
import { cam, effTarget } from '../lib/director'
import { fx } from '../lib/fx'
import { sim } from '../lib/sim'
import { time } from '../lib/time'

const tmp = new Vector3()

export function CameraRig() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05) * time.scale
    cam.azimuth += cam.autoRotate * dt

    effTarget.copy(cam.target)
    if (cam.follow >= 0 && cam.followBlend > 0) {
      tmp.copy(sim.pos[cam.follow])
      tmp.y += cam.lift
      effTarget.lerp(tmp, cam.followBlend)
    }

    const az = cam.azimuth + cam.userAz
    const polar = Math.min(Math.PI - 0.05, Math.max(0.035, cam.polar + cam.userPolar))
    const d = cam.distance * cam.userZoom
    camera.position.set(
      effTarget.x + d * Math.sin(polar) * Math.sin(az),
      effTarget.y + d * Math.cos(polar),
      effTarget.z + d * Math.sin(polar) * Math.cos(az),
    )

    if (fx.shake > 0.001) {
      const t = time.elapsed * 60
      const a = fx.shake * 0.55
      camera.position.x += Math.sin(t * 1.7) * a
      camera.position.y += Math.sin(t * 2.3 + 1) * a
      camera.position.z += Math.sin(t * 1.3 + 2) * a
    }
    camera.lookAt(effTarget)

    if (Math.abs(cam.shift) > 0.0005) {
      camera.setViewOffset(size.width, size.height, cam.shift * size.width, 0, size.width, size.height)
    } else if (camera.view?.enabled) {
      camera.clearViewOffset()
    }
  }, -2)

  return null
}
