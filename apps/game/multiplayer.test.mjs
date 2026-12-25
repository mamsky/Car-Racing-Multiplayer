import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inviteLink, readInviteCode, readRoom } from './src/lan-state.ts'

const lobby = { type: 'lobby', code: '012345', you: 2, players: [{ id: 1, name: 'Ayu' }, { id: 2, name: 'Bima' }] }
const snapshot = { lap: 3, laps: [30, 32, 34], time: 96, finished: true, count: -1,
  kmh: 150, nitro: 0.5, steer: 0, x: 2, z: -8, yaw: 0, passed: 48, delta: null, record: false, notice: '' }

test('keeps lobby order and leading zeroes', () => {
  assert.deepEqual(readRoom(JSON.stringify(lobby)), lobby)
})

test('keeps the invite code as six digits including the leading zero', () => {
  assert.equal(readInviteCode('?join=012345'), '012345')
})

test('ignores missing, ambiguous, or malformed invite codes', () => {
  for (const search of ['', '?join=', '?join=12345', '?join=0123456', '?join=01234a',
    '?join=012345%0A', '?join=+012345', '?join=０１２３４５', '?join=012345&join=123456']) {
    assert.equal(readInviteCode(search), null, search)
  }
})

test('builds an invite at the game origin with the exact room code', () => {
  assert.equal(inviteLink('https://race.example:8443', lobby.code), 'https://race.example:8443/?join=012345')
})

test('keeps authoritative finish and poses for each driver', () => {
  const race = { ...lobby, type: 'race', tick: 0,
    players: lobby.players.map(player => ({ ...player, ...snapshot, ack: null, vx: 0, vz: 0, revision: 0, x: player.id })) }
  assert.deepEqual(readRoom(JSON.stringify(race)), race)
})

test('fills defaults for legacy race frames and legacy tick', () => {
  const race = { ...lobby, type: 'race',
    players: lobby.players.map(player => ({ ...player, ...snapshot, x: player.id })) }
  const expected = { ...lobby, type: 'race', tick: 7,
    players: lobby.players.map(player => ({ ...player, ...snapshot, ack: null, vx: 0, vz: 0, revision: 0, x: player.id })) }
  assert.deepEqual(readRoom(JSON.stringify(race), 7), expected)
})

test('rejects a race without poses', () => {
  assert.equal(readRoom(JSON.stringify({ ...lobby, type: 'race' })), null)
})

test('rejects a roster without the local driver', () => {
  assert.equal(readRoom(JSON.stringify({ ...lobby, you: 3 })), null)
})

test('rejects a race with a malformed acknowledgement', () => {
  const race = { ...lobby, type: 'race',
    players: lobby.players.map(player => ({ ...player, ...snapshot, ack: 70000, x: player.id })) }
  assert.equal(readRoom(JSON.stringify(race)), null)
})

test('rejects a race with a malformed revision', () => {
  const race = { ...lobby, type: 'race',
    players: lobby.players.map(player => ({ ...player, ...snapshot, revision: -1, x: player.id })) }
  assert.equal(readRoom(JSON.stringify(race)), null)
})
