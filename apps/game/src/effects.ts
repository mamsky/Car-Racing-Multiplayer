import * as T from 'three'
import type { makeCar } from './car.ts'
import { trackFor } from './course.ts'

type Model = ReturnType<typeof makeCar>
type Motion = {
  readonly speed: number; readonly vx: number; readonly vz: number; readonly boost?: boolean
  readonly drift?: boolean; readonly brake?: number; readonly impact?: boolean; readonly focus?: boolean
}
const styles = {
  smoke: { color: 0xbcc4c7, life: 1, size: .58, opacity: .48, rise: .85, spread: 1.7 },
  dust: { color: 0xc1a283, life: 1.15, size: .65, opacity: .52, rise: .7, spread: 2.3 },
  spray: { color: 0xc4ddf4, life: .58, size: .44, opacity: .55, rise: 2, spread: 3.4 },
  exhaust: { color: 0x9ca9b2, life: .55, size: .22, opacity: .34, rise: .65, spread: .65 },
  spark: { color: 0xffa758, life: .24, size: .12, opacity: 1, rise: 1.6, spread: 4 },
  mist: { color: 0xaac4db, life: 3.4, size: 4.2, opacity: .17, rise: .09, spread: .8 },
} as const
type Kind = keyof typeof styles
type Particle = {
  readonly position: T.Vector3; readonly velocity: T.Vector3; readonly color: T.Color
  age: number; life: number; kind: Kind
}

export function effects(scene: T.Scene) {
  const capacity = 384
  const pool = Array.from({ length: capacity }, (): Particle => ({
    position: new T.Vector3(), velocity: new T.Vector3(), color: new T.Color(),
    age: 0, life: 0, kind: 'mist',
  }))
  const geometry = new T.BufferGeometry()
  const positions = new T.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  const colors = new T.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  const sizes = new T.BufferAttribute(new Float32Array(capacity * 2), 2).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', positions).setAttribute('tint', colors).setAttribute('sizeAlpha', sizes)
  const height = { value: 1 }
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { height },
    vertexShader: `
      uniform float height;
      attribute vec3 tint;
      attribute vec2 sizeAlpha;
      varying vec4 shade;
      void main() {
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp(sizeAlpha.x * height * projectionMatrix[1][1] / max(1.0, -view.z), 1.0, 64.0);
        shade = vec4(tint, sizeAlpha.y * (1.0 - smoothstep(30.0, 65.0, -view.z)));
      }`,
    fragmentShader: `
      varying vec4 shade;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(shade.rgb, shade.a * (1.0 - smoothstep(0.0, 1.0, dot(uv, uv))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const points = new T.Points(geometry, material)
  points.frustumCulled = false
  scene.add(points)
  const origin = new T.Vector3()
  let course = 0, samples = trackFor(course).getSpacedPoints(320)
  let cursor = 0, mistEmission = 0, scale = 1
  let emissions = new WeakMap<T.Group, { wheels: number; exhaust: number }>()

  function reset(next = course) {
    if (next !== course) samples = trackFor(next).getSpacedPoints(320)
    course = next
    for (const particle of pool) particle.life = 0
    cursor = mistEmission = 0
    emissions = new WeakMap()
    geometry.setDrawRange(0, 0)
  }
  reset()

  function emit(kind: Kind, yaw: number, motion: Motion) {
    const particle = pool[cursor]
    if (!particle) return
    cursor = (cursor + 1) % capacity
    const style = styles[kind]
    const wake = kind === 'spray' ? 2 + motion.speed * .20 : kind === 'spark' ? 6 : 1
    const carry = kind === 'mist' ? 0 : .15
    const lift = kind === 'spray' ? 1 + Math.min(1, motion.speed / 65) : 1
    particle.position.copy(origin)
    particle.velocity.set(
      Math.sin(yaw) * wake + (Math.random() - .5) * style.spread + motion.vx * carry,
      style.rise * (.45 + Math.random()) * lift,
      Math.cos(yaw) * wake + (Math.random() - .5) * style.spread + motion.vz * carry,
    )
    particle.color.setHex(style.color).multiplyScalar(kind === 'spark' ? 2 : 1)
    particle.kind = kind
    particle.age = 0
    particle.life = style.life * (.75 + Math.random() * .5)
  }

  return {
    reset,
    resize(pixels: number, detail: number) { height.value = pixels / 2; scale = detail },
    trail(body: T.Group, motion: Motion, delta: number) {
      const yaw = body.rotation.y, speed = motion.speed
      const sine = Math.sin(yaw), cosine = Math.cos(yaw)
      const slip = Math.abs(cosine * motion.vx - sine * motion.vz)
      let emission = emissions.get(body)
      if (!emission) { emission = { wheels: 0, exhaust: 0 }; emissions.set(body, emission) }
      const detail = motion.focus ? scale : scale * .58
      if (speed > 3) emission.wheels += delta * detail * Math.min(46, 4 + speed * .6 + slip * .6 + (motion.brake ?? 0) * 8)
      emission.exhaust += delta * detail * (motion.boost ? 27 : 7 + speed * .13)
      if (motion.focus) mistEmission += delta * scale * (9 + speed * .13)
      if (emission.wheels < 1 && emission.exhaust < 1 && mistEmission < 1 && !motion.impact) return
      let edge = Infinity
      let closest = 0
      if (emission.wheels >= 1 || (motion.focus && mistEmission >= 1)) {
        let start = samples[0]
        for (let index = 1; index < samples.length; index++) {
          const end = samples[index]
          if (!start || !end) continue
          const dx = end.x - start.x, dz = end.z - start.z
          const x = body.position.x - start.x, z = body.position.z - start.z
          const mix = T.MathUtils.clamp((x * dx + z * dz) / (dx * dx + dz * dz), 0, 1)
          const distance = (x - dx * mix) ** 2 + (z - dz * mix) ** 2
          if (distance < edge) { edge = distance; closest = mix > .5 ? index : index - 1 }
          start = end
        }
      }
      while (motion.focus && mistEmission >= 1) {
        mistEmission--
        const ahead = (Math.random() * 14 - 1) * (motion.vx * sine + motion.vz * cosine > 0 ? -1 : 1)
        const point = samples[T.MathUtils.euclideanModulo(closest + Math.round(ahead), samples.length - 1)]
        if (point) {
          origin.copy(point)
          origin.x += (Math.random() - .5) * 9
          origin.z += (Math.random() - .5) * 9
          origin.y = .35 + Math.random() * .5
          emit('mist', 0, motion)
        }
      }
      const dust = edge > 6.25 ** 2
      const drift = speed > 7 && (motion.drift || slip > 2.4)
      const scrape = edge > 8 ** 2 && speed > 13 && slip > 2
      while (emission.wheels >= 1) {
        emission.wheels--
        for (const wheel of body.children) {
          if (wheel.name !== 'rear wheel') continue
          origin.copy(wheel.position)
          origin.y = .12
          origin.z += .23
          body.localToWorld(origin)
          emit(dust ? 'dust' : 'spray', yaw, motion)
          if (drift && !dust && Math.random() < .6) emit('smoke', yaw, motion)
          if (scrape && Math.random() < .36) emit('spark', yaw, motion)
        }
      }
      while (emission.exhaust >= 1) {
        emission.exhaust--
        origin.set(Math.random() < .5 ? -.57 : .57, .32, 2.24)
        body.localToWorld(origin)
        emit('exhaust', yaw, motion)
        if (motion.boost) emit('spark', yaw, motion)
      }
      if (motion.impact) {
        origin.copy(body.position).y += .25
        for (let index = 0; index < Math.round(12 * detail); index++) emit('spark', yaw, motion)
      }
    },
    update(delta: number) {
      let count = 0
      for (const particle of pool) {
        if (particle.age >= particle.life) continue
        particle.age += delta
        const progress = particle.age / particle.life
        if (progress >= 1) continue
        if (particle.kind === 'spark' || particle.kind === 'spray') particle.velocity.y -= 5 * delta
        particle.position.addScaledVector(particle.velocity, delta)
        particle.position.y = Math.max(.06, particle.position.y)
        const { size, opacity } = styles[particle.kind]
        positions.setXYZ(count, particle.position.x, particle.position.y, particle.position.z)
        colors.setXYZ(count, particle.color.r, particle.color.g, particle.color.b)
        const fade = particle.kind === 'mist' ? Math.min(1, progress * 5) : 1
        sizes.setXY(count, size * (.7 + progress * 1.7), opacity * fade * (1 - progress) ** 2)
        count++
      }
      geometry.setDrawRange(0, count)
      if (count) positions.needsUpdate = colors.needsUpdate = sizes.needsUpdate = true
    },
    dispose() { points.removeFromParent(); geometry.dispose(); material.dispose() },
  }
}

export function playerLights() {
  const rig = new T.Group()
  const beams = [-1, 1].map(side => ({ side, light: new T.SpotLight(0xe4f9ff, 510, 48, .27, .8, 1.6) }))
  for (const { light } of beams) rig.add(light, light.target)
  const spill = new T.PointLight(0xff1811, 0, 6, 1.7)
  rig.add(spill)
  return {
    update(model: Model, brake: number) {
      if (rig.parent !== model.body) {
        rig.removeFromParent()
        for (const part of model.body.children) {
          if (!(part instanceof T.Mesh) || !(part.material instanceof T.MeshStandardMaterial) || part.material.emissive.getHex() === 0) continue
          part.geometry.computeBoundingBox()
          const box = part.geometry.boundingBox
          if (!box) continue
          if (part.material === model.lights) spill.position.set(0, .34, box.max.z + .54)
          else for (const { side, light } of beams) {
            const lens = box.max.x - (box.max.x > .75 ? .12 : .085)
            light.color.copy(part.material.emissive)
            light.position.set(lens * side, box.max.y - .025, box.min.z - .025)
            light.target.position.set(lens * side * 1.5, -.68, box.min.z - 16)
          }
        }
        model.body.add(rig)
      }
      spill.intensity = 3 + brake * 26
    },
    reset() { rig.removeFromParent(); spill.intensity = 0 },
    dispose() {
      rig.removeFromParent()
      for (const { light } of beams) light.dispose()
      spill.dispose()
    },
  }
}

export function chaseCamera(camera: T.PerspectiveCamera) {
  const back = new T.Vector3(), aim = new T.Vector3()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let heading = 0, speed = 0, lateral = 0, clock = 0, kick = 0
  return (body: T.Group, motion: Motion, frame: { readonly delta: number; readonly snap: boolean }) => {
    const { delta, snap } = frame
    const { clamp, damp, smoothstep } = T.MathUtils
    const turn = body.rotation.y - heading
    heading = snap ? body.rotation.y : heading + Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-9 * delta))
    speed = snap ? motion.speed : damp(speed, motion.speed, 5, delta)
    const slip = Math.cos(heading) * motion.vx - Math.sin(heading) * motion.vz
    lateral = snap ? 0 : damp(lateral, clamp(slip * .075, -.75, .75), 6, delta)
    clock = snap ? 0 : clock + delta
    kick = snap ? 0 : motion.impact ? 1 : damp(kick, 0, 9, delta)
    const pace = smoothstep(speed, 4, 73)
    const calm = reducedMotion.matches
    const sway = calm ? 0 : lateral
    const shake = calm ? 0 : pace * .04 + kick * .22
    back.set(Math.sin(heading), 0, Math.cos(heading))
    camera.position.copy(body.position).addScaledVector(back, 6.3 + pace * .7)
    const side = sway + Math.sin(clock * 53) * shake
    camera.position.x += back.z * side
    camera.position.z -= back.x * side
    camera.position.y += 3.25 + pace * .22 + Math.sin(clock * 67) * shake * .55
    aim.copy(body.position).addScaledVector(back, -4 - pace * 5)
    aim.x += back.z * sway
    aim.z -= back.x * sway
    aim.y += 1.25
    camera.fov = 65 + (calm ? 0 : pace * 14)
    camera.lookAt(aim)
    if (!calm) camera.rotateZ(-sway * .025 + Math.sin(clock * 47) * shake * .12)
  }
}
