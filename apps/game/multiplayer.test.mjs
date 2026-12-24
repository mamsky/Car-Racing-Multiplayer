import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readRoom } from './src/lan-state.ts'

const lobby = { type: 'lobby', code: '012345', you: 2, players: [{ id: 1, name: 'Ayu' }, { id: 2, name: 'Bima' }] }
const snapshot = { lap: 3, laps: [30, 32, 34], time: 96, finished: true, count: -1,
  kmh: 150, nitro: 0.5, steer: 0, x: 2, z: -8, yaw: 0, passed: 48, delta: null, record: false, notice: '' }

test('keeps lobby order and leading zeroes', () => {
  assert.deepEqual(readRoom(JSON.stringify(lobby)), lobby)
})

test('keeps authoritative finish and poses for each driver', () => {
  const race = { ...lobby, type: 'race', players: lobby.players.map(player => ({ ...player, ...snapshot, x: player.id })) }
  assert.deepEqual(readRoom(JSON.stringify(race)), race)
})

test('rejects a race without poses', () => {
  assert.equal(readRoom(JSON.stringify({ ...lobby, type: 'race' })), null)
})

test('rejects a roster without the local driver', () => {
  assert.equal(readRoom(JSON.stringify({ ...lobby, you: 3 })), null)
})
