import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { lanSession } from './src/lan-session.ts'
import { initPhysics } from './src/physics.ts'
import { attachRaces } from '../server/src/races.ts'
import { inviteLink, readInviteCode, readRoom } from './src/lan-state.ts'

const { WebSocket, WebSocketServer } = createRequire(new URL('../server/package.json', import.meta.url))('ws')
const lobby = { type: 'lobby', code: '012345', you: 2, trackId: 4,
  players: [{ id: 1, name: 'Ayu', carId: 5, color: 0 }, { id: 2, name: 'Bima', carId: 1, color: 0xffffff }] }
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
  const race = { type: 'race', code: lobby.code, you: lobby.you,
    players: lobby.players.map(({ id, name }) => ({ id, name, ...snapshot, x: id })) }
  const expected = { ...race, trackId: 0, tick: 7,
    players: race.players.map(player => ({ ...player, carId: 0, color: player.id === 1 ? 0xff541e : 0x59c9ff,
      ack: null, vx: 0, vz: 0, revision: 0 })) }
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

const invalidSelections = [{ carId: -1 }, { carId: 6 }, { carId: 2.5 }, { carId: '2' }, { carId: null },
  { color: -1 }, { color: 0x1000000 }, { color: 1.5 }, { color: '#ffffff' }, { color: null }]

test('rejects invalid lobby selections and track IDs', () => {
  for (const selection of invalidSelections) {
    assert.equal(readRoom(JSON.stringify({ ...lobby, players: [{ ...lobby.players[1], ...selection }] })), null)
  }
  for (const trackId of [-1, 6, 1.5, '4', null]) {
    assert.equal(readRoom(JSON.stringify({ ...lobby, trackId })), null)
  }
})

async function raceServer(t) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  attachRaces(server)
  t.after(() => {
    for (const socket of server.clients) socket.terminate()
    return new Promise(resolve => server.close(resolve))
  })
  await once(server, 'listening')
  const url = `ws://127.0.0.1:${server.address().port}`
  const connect = async () => {
    const socket = new WebSocket(url)
    await once(socket, 'open')
    return socket
  }
  return { connect, url }
}

const send = (socket, message) => socket.send(JSON.stringify(message))
const receive = async socket => JSON.parse((await once(socket, 'message'))[0].toString())

async function exchange(socket, request) {
  const reply = receive(socket)
  send(socket, request)
  return reply
}

test('keeps server-selected tracks and player selections isolated across simultaneous rooms', { timeout: 5000 }, async t => {
  await initPhysics()
  const { connect } = await raceServer(t)
  const first = await connect(), second = await connect(), guest = await connect(), otherGuest = await connect()
  const firstRoom = await exchange(first, { type: 'create', name: 'Ayu', carId: 5, color: 0, trackId: 99 })
  const secondRoom = await exchange(second, { type: 'create', name: 'Dewi', carId: 3, color: 0xffffff })
  assert.ok(Number.isInteger(firstRoom.trackId) && firstRoom.trackId >= 0 && firstRoom.trackId <= 5)
  assert.ok(Number.isInteger(secondRoom.trackId) && secondRoom.trackId >= 0 && secondRoom.trackId <= 5)
  assert.notEqual(firstRoom.trackId, secondRoom.trackId)
  const hostRoster = receive(first)
  const joined = await exchange(guest, { type: 'join', name: 'Bima', code: firstRoom.code })
  assert.deepEqual(await hostRoster, { ...joined, you: 1 })
  assert.equal(joined.trackId, firstRoom.trackId)
  assert.deepEqual(joined.players, [{ id: 1, name: 'Ayu', carId: 5, color: 0 },
    { id: 2, name: 'Bima', carId: 0, color: 0x59c9ff }])
  assert.deepEqual(secondRoom.players, [{ id: 1, name: 'Dewi', carId: 3, color: 0xffffff }])
  const otherRoster = await exchange(otherGuest, { type: 'join', name: 'Citra', code: secondRoom.code, carId: 1, color: 0x123456 })
  const raced = receive(guest)
  const otherRaced = receive(otherGuest)
  send(first, { type: 'start' })
  send(second, { type: 'start' })
  const frame = await raced
  assert.equal(frame.type, 'race')
  assert.equal(frame.trackId, joined.trackId)
  assert.deepEqual(frame.players.map(({ id, name, carId, color }) => ({ id, name, carId, color })), joined.players)
  const otherFrame = await otherRaced
  assert.equal(otherFrame.type, 'race')
  assert.equal(otherFrame.trackId, secondRoom.trackId)
  assert.deepEqual(otherFrame.players.map(({ id, name, carId, color }) => ({ id, name, carId, color })), otherRoster.players)
})

test('rejects invalid create and join selections before changing a roster', { timeout: 5000 }, async t => {
  const { connect } = await raceServer(t)
  const host = await connect()
  const room = await exchange(host, { type: 'create', name: 'Ayu' })
  for (const type of ['create', 'join']) {
    for (const selection of invalidSelections) {
      const socket = await connect()
      const closed = once(socket, 'close')
      assert.equal((await exchange(socket, { type, name: 'Bima', code: room.code, ...selection })).type, 'error')
      assert.equal((await closed)[0], 1008)
    }
  }
  const joined = await exchange(await connect(), { type: 'join', name: 'Bima', code: room.code })
  assert.deepEqual(joined.players.map(player => player.id), [1, 2])
})

test('sends the garage selection and enriches binary session frames from the lobby roster', { timeout: 5000 }, async t => {
  await initPhysics()
  const { connect, url } = await raceServer(t)
  const selection = { carId: 4, color: 0x13579b }
  const previousWindow = globalThis.window, previousLocation = globalThis.location
  globalThis.location = new URL(url.replace('ws:', 'http:'))
  globalThis.window = { setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => JSON.stringify(selection) } }
  let session
  t.after(() => {
    session?.close()
    globalThis.window = previousWindow
    globalThis.location = previousLocation
  })

  const guest = await connect()
  guest.binaryType = 'arraybuffer'
  const [created, joined, raced] = [Promise.withResolvers(), Promise.withResolvers(), Promise.withResolvers()]
  session = lanSession({ type: 'create', name: 'Ayu' }, room => {
    if (room.type === 'race') raced.resolve(room)
    else if (room.players.length === 2) joined.resolve(room)
    else created.resolve(room)
  }, reason => {
    for (const pending of [created, joined, raced]) pending.resolve({ type: 'error', reason })
  })
  const first = await created.promise
  assert.equal(first.type, 'lobby')
  const roster = await exchange(guest, { type: 'join', name: 'Bima', code: first.code, binary: true, carId: 2, color: 0 })
  assert.deepEqual(roster.players[0], { id: 1, name: 'Ayu', ...selection })
  await joined.promise
  const packet = once(guest, 'message')
  session.start()
  const [raw, binary] = await packet
  assert.equal(binary, true)
  assert.equal(raw.byteLength, 8 + 2 * 40)
  const frame = await raced.promise
  assert.equal(frame.type, 'race')
  assert.equal(frame.trackId, roster.trackId)
  assert.deepEqual(frame.players.map(({ id, name, carId, color }) => ({ id, name, carId, color })), roster.players)
})
