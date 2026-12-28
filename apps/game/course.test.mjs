import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, FogExp2, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, Object3D, RepeatWrapping, Scene, SRGBColorSpace, Texture, Vector3 } from 'three'
import * as courses from './src/course.ts'
import { Gates } from './src/gates.ts'

const ids = [0, 1, 2, 3, 4, 5]

test('keeps six distinct, deterministic circuits and the default track', () => {
  const layouts = ids.map(id => courses.trackFor(id).getSpacedPoints(32))

  assert.equal(courses.trackFor(0), courses.track)
  assert.equal(new Set(layouts.map(points => JSON.stringify(points))).size, ids.length)
  assert.equal(new Set(courses.trackNames).size, ids.length)
  for (const id of ids) assert.deepEqual(courses.trackFor(id).getSpacedPoints(32), layouts[id])
})

test('leaves room for the barriers at turns and between nonadjacent sections', () => {
  const steps = 640
  const barrierDiameter = 2 * 9.35

  for (const id of ids) {
    const track = courses.trackFor(id)
    const points = track.getSpacedPoints(steps).slice(0, steps)
    assert.deepEqual(points[0].toArray(), [0, 0, 0])
    assert.deepEqual(track.getPointAt(1).toArray(), [0, 0, 0])
    assert.ok(track.getLength() > 1000)
    for (const [index, point] of points.entries()) {
      assert.equal(point.y, 0)
      const next = points[(index + 1) % steps]
      const turn = track.getTangentAt(index / steps).angleTo(track.getTangentAt((index + 1) / steps))
      assert.ok(point.distanceTo(next) > 9.35 * turn, `track ${id}: turn ${index} pinches`)
      for (let later = index + 16; later < Math.min(steps, index + steps - 15); later++) {
        assert.ok(point.distanceToSquared(points[later]) > barrierDiameter ** 2,
          `track ${id}: sections ${index} and ${later} overlap`)
      }
    }
  }
})

test('counts sixteen forward gates on each layout and preserves the shared grid and finish', () => {
  for (const id of ids) {
    const track = courses.trackFor(id)
    const gates = new Gates(id)
    assert.deepEqual(gates.spawn(), { x: 0, z: 0, yaw: 0 })
    assert.equal(gates.cross({ x: 0, z: 0 }, { x: 0, z: -15 }), false)
    for (let index = 1; index < 16; index++) {
      const p = track.getPointAt(index / 16)
      const d = track.getTangentAt(index / 16)
      const from = { x: p.x - d.x, z: p.z - d.z }
      const to = { x: p.x + d.x, z: p.z + d.z }
      assert.equal(gates.cross(to, from), false)
      assert.equal(gates.cross(from, to), true, `track ${id}: gate ${index}`)
    }
    assert.equal(gates.cross({ x: 0, z: -9 }, { x: 0, z: -10 }), true)
    assert.equal(gates.passed, 16)
    assert.deepEqual(gates.spawn(), { x: 0, z: -9.75, yaw: -0 })
  }
})

test('rerolls can select every track except the previous one', t => {
  const random = t.mock.method(Math, 'random')
  for (const previous of ids) {
    const rolls = ids.slice(0, -1).map(index => {
      random.mock.mockImplementation(() => (index + 0.5) / (ids.length - 1))
      return courses.nextTrack(previous)
    })
    assert.deepEqual(rolls.toSorted(), ids.filter(id => id !== previous))
  }
})

test('maps deterministic asphalt grain and wear onto a closed, shadow-receiving road', () => {
  const first = new Scene(), second = new Scene()
  const unloadFirst = courses.course(first), unloadSecond = courses.course(second)
  const road = first.getObjectByName('asphalt')
  assert.ok(road?.material.isMeshStandardMaterial)
  assert.equal(road.receiveShadow, true)
  const { position, normal, uv } = road.geometry.attributes
  assert.equal(uv.count, position.count)
  assert.equal(normal.getY(0), 1)
  assert.deepEqual([uv.getX(0), uv.getX(1), uv.getY(0)], [0, 1, 0])
  const end = uv.getY(uv.count - 1)
  assert.ok(Number.isInteger(end) && end > 1)

  const { map, roughnessMap, bumpMap, bumpScale } = road.material
  assert.ok(bumpScale > 0)
  assert.equal(map.colorSpace, SRGBColorSpace)
  for (const texture of [roughnessMap, bumpMap]) assert.equal(texture.colorSpace, NoColorSpace)
  for (const slot of ['map', 'roughnessMap', 'bumpMap']) {
    const texture = road.material[slot]
    assert.equal(texture.wrapS, RepeatWrapping)
    assert.equal(texture.wrapT, RepeatWrapping)
    assert.equal(texture.magFilter, LinearFilter)
    assert.equal(texture.minFilter, LinearMipmapLinearFilter)
    assert.equal(texture.generateMipmaps, true)
    assert.ok(texture.anisotropy > 1)
    const { data, width, height } = texture.image
    assert.deepEqual(data, second.getObjectByName('asphalt').material[slot].image.data)
    const channel = slot === 'roughnessMap' ? 1 : 0
    assert.ok(new Set(data.filter((_, index) => index % 4 === channel)).size > 8)
    if (slot !== 'map') continue
    const mean = x => data.filter((_, index) => index % (width * 4) === x * 4).reduce((sum, byte) => sum + byte, 0) / height
    assert.ok(mean(Math.floor(width * .34)) < mean(Math.floor(width * .5)))
  }
  unloadFirst()
  unloadSecond()
})

test('all circuits expose wet asphalt and reflective city batches without a DOM', () => {
  const palettes = new Set()
  for (const id of ids) {
    const scene = new Scene()
    const cleanup = courses.course(scene, id)
    const road = scene.getObjectByName('wet-road')
    assert.ok(road?.isMesh && road.visible && road.material.isMeshPhysicalMaterial)
    assert.equal(road.layers.isEnabled(2), false)
    const pixels = road.material.emissiveMap.image.data
    assert.ok(pixels.some((value, index) => index % 4 === 0 && value !== pixels[index + 2]))
    assert.ok(pixels.some((value, index) => index % 4 === 0 && !value && !pixels[index + 1] && !pixels[index + 2]))
    const towers = []
    scene.traverse(object => { if (object.name === 'city towers') towers.push(object) })
    assert.ok(towers.length > 1 && towers.every(mesh => mesh.isInstancedMesh && mesh.layers.isEnabled(2) && mesh.frustumCulled))
    assert.ok(towers.reduce((count, mesh) => count + mesh.count, 0) > 300)
    palettes.add(pixels.subarray(0, 4096).join(','))
    cleanup()
  }
  assert.equal(palettes.size, ids.length)
})

test('places readable braking boards off the racing surface and facing approaching drivers', () => {
  for (const id of ids) {
    const scene = new Scene()
    const cleanup = courses.course(scene, id)
    const track = courses.trackFor(id)
    const samples = track.getSpacedPoints(640)
    const boards = []
    scene.traverse(object => { if (object.name === 'braking board') boards.push(object) })
    assert.ok(boards.length > 0 && boards.length < 32, `track ${id}`)
    for (const board of boards) {
      const point = new Vector3(board.position.x, 0, board.position.z)
      const index = samples.reduce((nearest, sample, index) =>
        sample.distanceToSquared(point) < samples[nearest].distanceToSquared(point) ? index : nearest, 0)
      assert.ok(samples[index].distanceTo(point) > 9.35)
      assert.ok(board.getWorldDirection(new Vector3()).dot(track.getTangentAt(index / 640)) < -.8)
    }
    cleanup()
  }
})

test('cleanup removes course objects, disposes shared resources once, and restores the scene', () => {
  const scene = new Scene()
  const background = new Color(0x112233)
  const fog = new FogExp2(0x223344, 0.1)
  const environment = new Texture()
  const existing = new Object3D()
  scene.background = background
  scene.fog = fog
  scene.environment = environment
  scene.add(existing)

  const cleanup = courses.course(scene, 1)
  const resources = new Map()
  scene.traverse(object => {
    if (!object.isMesh) return
    for (const resource of [object.geometry, object.material, object.material.map, object.material.bumpMap,
      object.material.roughnessMap, object.isInstancedMesh && object]) {
      if (!resource || resources.has(resource)) continue
      resources.set(resource, 0)
      resource.addEventListener('dispose', () => resources.set(resource, resources.get(resource) + 1))
    }
  })
  assert.ok(resources.size > 0)
  cleanup()
  cleanup()

  assert.deepEqual(scene.children, [existing])
  assert.equal(scene.background, background)
  assert.equal(scene.fog, fog)
  assert.equal(scene.environment, environment)
  for (const calls of resources.values()) assert.equal(calls, 1)
})
