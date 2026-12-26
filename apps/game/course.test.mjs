import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Color, FogExp2, Object3D, Scene } from 'three'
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

test('cleanup removes course objects, disposes shared resources once, and restores the scene', () => {
  const scene = new Scene()
  const background = new Color(0x112233)
  const fog = new FogExp2(0x223344, 0.1)
  const existing = new Object3D()
  scene.background = background
  scene.fog = fog
  scene.add(existing)

  const cleanup = courses.course(scene, 1)
  const resources = new Map()
  scene.traverse(object => {
    if (!object.isMesh) return
    for (const resource of [object.geometry, object.material, object.material.map, object.isInstancedMesh && object]) {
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
  for (const calls of resources.values()) assert.equal(calls, 1)
})
