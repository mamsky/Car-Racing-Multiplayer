import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dialAngle, estimateRpm, rpmMax, speedMax } from './src/hud.ts'

test('speed dial maps zero, midpoint and 420 km/h to the sweep', () => {
  assert.deepEqual([0, 210, 420].map(speed => dialAngle(speed, speedMax)), [-135, 0, 135])
})

test('RPM dial maps zero, midpoint and 9000 RPM to the sweep', () => {
  assert.deepEqual([0, 4500, 9000].map(rpm => dialAngle(rpm, rpmMax)), [-135, 0, 135])
})

test('needles stop at their endpoints when telemetry exceeds the scale', () => {
  assert.equal(dialAngle(-1, speedMax), -135)
  assert.equal(dialAngle(500, speedMax), 135)
  assert.equal(dialAngle(-1, rpmMax), -135)
  assert.equal(dialAngle(10000, rpmMax), 135)
})

test('estimated RPM starts at idle, rises with speed and caps at redline', () => {
  assert.deepEqual([0, 120, 420].map(estimateRpm), [900, 4500, 9000])
})
