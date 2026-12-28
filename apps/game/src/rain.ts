import * as T from 'three'
import type { readQuality } from './graphics.ts'

const density = { low: 900, medium: 1600, high: 2500, ultra: 3600 } as const

export function rain(scene: T.Scene, quality: ReturnType<typeof readQuality>) {
  const capacity = density[quality]
  const seeds = new T.BufferAttribute(new Float32Array(capacity * 6), 3)
  const ends = new T.BufferAttribute(new Float32Array(capacity * 2), 1)
  for (let index = 0; index < capacity; index++) {
    const x = Math.random() * 48, y = Math.random() * 15, z = Math.random() * 48
    seeds.setXYZ(index * 2, x, y, z)
    seeds.setXYZ(index * 2 + 1, x, y, z)
    ends.setX(index * 2 + 1, .012 + Math.random() * .014)
  }
  const geometry = new T.BufferGeometry().setAttribute('position', seeds).setAttribute('duration', ends)
  const time = { value: 0 }, velocity = { value: new T.Vector3() }
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { time, velocity },
    vertexShader: `
      uniform float time;
      uniform vec3 velocity;
      attribute float duration;
      varying float opacity;
      void main() {
        vec3 wind = vec3(2.3, -18.0, 0.8);
        vec3 drop = position + wind * time;
        drop.xz = cameraPosition.xz + mod(drop.xz - cameraPosition.xz + 24.0, 48.0) - 24.0;
        drop.y = mod(drop.y, 15.0);
        vec3 offset = drop - cameraPosition;
        float distanceToEye = length(offset);
        opacity = (0.16 + duration * 8.0) * smoothstep(1.0, 3.5, distanceToEye)
          * (1.0 - smoothstep(15.0, 24.0, distanceToEye)) * smoothstep(0.0, 0.5, drop.y);
        drop += (velocity - wind) * duration;
        gl_Position = projectionMatrix * viewMatrix * vec4(drop, 1.0);
      }`,
    fragmentShader: `
      varying float opacity;
      void main() {
        gl_FragColor = vec4(0.58, 0.76, 1.0, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const streaks = new T.LineSegments(geometry, material)
  streaks.frustumCulled = false
  streaks.renderOrder = 2
  scene.add(streaks)
  return {
    resize(scale: number) { geometry.setDrawRange(0, 2 * Math.round(capacity * scale)) },
    update(delta: number, motion: { readonly vx: number; readonly vz: number }) {
      time.value += delta
      velocity.value.set(motion.vx, 0, motion.vz)
    },
    reset() { time.value = 0; velocity.value.set(0, 0, 0) },
    dispose() { streaks.removeFromParent(); geometry.dispose(); material.dispose() },
  }
}
