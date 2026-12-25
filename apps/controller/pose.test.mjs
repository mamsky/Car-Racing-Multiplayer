import assert from 'node:assert/strict'
import { test } from 'node:test'
import { poseStream } from './src/pose.ts'

const packet = { type: 'pose', seq: 65535, x: 0, z: 10, yaw: 3.1, speed: 20 }

test('interpolates position, speed and shortest yaw through sequence wrap', () => {
  const stream = poseStream()
  stream.push(packet, 100)
  stream.push({ ...packet, seq: 0, x: 4, z: 2, yaw: -3.1, speed: 40 }, 200)

  assert.deepEqual(stream.sample(250), { x: 2, z: 6, yaw: Math.PI, speed: 30 })
})

test('rejects stale, duplicate and invalid pose packets without extending freshness', () => {
  const stream = poseStream()
  stream.push(packet, 100)
  for (const change of [{ seq: 65534 }, { seq: 65535 }, { seq: 65536 }, { seq: 1.5 },
    { seq: 0, yaw: Infinity }, { seq: 0, x: '4' }, { seq: 0, speed: -1 }]) {
    stream.push({ ...packet, ...change, z: 999 }, 200)
  }

  assert.equal(stream.sample(250)?.z, 10)
  assert.equal(stream.sample(601), undefined)
})

test('clears interpolation and accepts a new sequence after reset', () => {
  const stream = poseStream()
  stream.push(packet, 100)
  stream.reset()

  assert.equal(stream.sample(150), undefined)
  stream.push({ ...packet, seq: 40000, z: 30 }, 160)
  assert.equal(stream.sample(160)?.z, 30)
})

test('snaps to a reset position instead of travelling across the course', () => {
  const stream = poseStream()
  stream.push(packet, 100)
  stream.push({ ...packet, seq: 0, x: 230 }, 200)

  assert.equal(stream.sample(200)?.x, 230)
})
