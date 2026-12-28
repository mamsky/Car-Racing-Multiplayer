import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BoxGeometry, Color, Mesh, MeshPhysicalMaterial, PerspectiveCamera, Scene, ShaderLib, Vector3 } from 'three'
import { roadReflection } from './src/reflection.ts'

test('projects tagged city from below the road into a clone of its PBR material', () => {
  const scene = new Scene(), background = new Color(0x293d62)
  scene.background = background
  const geometry = new BoxGeometry(), base = new MeshPhysicalMaterial({ clearcoat: .9 })
  const road = new Mesh(geometry, base), city = new Mesh(geometry, base), car = new Mesh(geometry, base)
  city.layers.enable(2)
  scene.add(road, city, car)
  let target = null
  const passes = []
  const renderer = {
    xr: { enabled: false }, shadowMap: { autoUpdate: true }, autoClear: true,
    state: { buffers: { depth: { setMask() {} } } },
    getRenderTarget: () => target,
    setRenderTarget(value) { target = value },
    render(input, camera) {
      passes.push({ target, camera, names: input.children.filter(object => object.visible && object.layers.test(camera.layers)) })
    },
  }
  const reflection = roadReflection(road, renderer, scene)
  assert.ok(reflection)
  reflection.resize(320, 180)
  const camera = new PerspectiveCamera(60, 16 / 9, .1, 200)
  camera.position.set(3, 4, 8)
  camera.lookAt(0, 1, 0)

  reflection.draw(camera)

  assert.equal(passes.length, 1)
  assert.deepEqual(passes[0].names, [city])
  assert.ok(Math.abs(passes[0].camera.position.y + 4) < 1e-6)
  assert.equal(passes[0].target.width, 320)
  assert.equal(scene.background, background)
  assert.equal(road.visible, true)
  assert.equal(target, null)
  assert.ok(road.material instanceof MeshPhysicalMaterial)
  assert.notEqual(road.material, base)
  assert.equal(road.material.clearcoat, .9)
  const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader }
  road.material.onBeforeCompile(shader)
  assert.equal(shader.uniforms.roadMirror.value, passes[0].target.texture)
  const point = new Vector3(1, 0, -4)
  const main = point.clone().project(camera)
  const mirror = point.clone().applyMatrix4(shader.uniforms.roadProjector.value)
  assert.ok(Math.abs(main.x + mirror.x) < 1e-6 && Math.abs(main.y - mirror.y) < 1e-6)
  assert.ok(new Vector3(0, -.3, -4).project(passes[0].camera).z < -1)
  assert.ok(new Vector3(0, .3, -4).project(passes[0].camera).z > -1)

  reflection.fallback()
  assert.equal(road.material, base)
  reflection.dispose()
  geometry.dispose()
  base.dispose()
})
