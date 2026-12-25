import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { WebSocket, WebSocketServer } from 'ws'
import { attachRooms } from './src/rooms.ts'

const pose = { type: 'pose', seq: 65535, x: -2.5, z: 8.25, yaw: 7, speed: 123.5 }
const send = (socket, message) => socket.send(JSON.stringify(message))
const receive = async socket => JSON.parse((await once(socket, 'message'))[0].toString())

async function pair(t) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
  attachRooms(server, 'http://127.0.0.1')
  t.after(async () => {
    for (const socket of server.clients) socket.terminate()
    const closed = once(server, 'close')
    server.close()
    await closed
  })
  await once(server, 'listening')
  const url = `ws://127.0.0.1:${server.address().port}`
  const desktop = new WebSocket(url)
  await once(desktop, 'open')
  const created = receive(desktop)
  send(desktop, { type: 'host:create', version: 1 })
  const { token } = await created
  const controller = new WebSocket(url)
  await once(controller, 'open')
  const joined = receive(controller)
  send(controller, { type: 'ctrl:join', version: 1, token })
  assert.equal((await joined).type, 'join:ok')
  return { desktop, controller }
}

const relay = (to, payload) => ({ type: 'relay', to, payloadEncoding: 'json', payload })

test('relays desktop poses unchanged across uint16 wrap', { timeout: 3000 }, async t => {
  const { desktop, controller } = await pair(t)
  for (const seq of [65535, 0]) {
    const received = receive(controller)
    const frame = { ...pose, seq }
    send(desktop, relay('controller', JSON.stringify(frame)))
    assert.deepEqual(await received, relay('controller', JSON.stringify(frame)))
  }
})

const invalid = {
  'sequence overflow': JSON.stringify({ ...pose, seq: 65536 }),
  'fractional sequence': JSON.stringify({ ...pose, seq: 0.5 }),
  'negative sequence': JSON.stringify({ ...pose, seq: -1 }),
  'missing speed': JSON.stringify({ ...pose, speed: undefined }),
  'negative speed': JSON.stringify({ ...pose, speed: -1 }),
  'nonfinite yaw': '{"type":"pose","seq":0,"x":0,"z":0,"yaw":1e309,"speed":0}',
  'extra property': JSON.stringify({ ...pose, extra: true })
}

for (const [reason, payload] of Object.entries(invalid)) {
  test(`rejects desktop pose with ${reason}`, { timeout: 3000 }, async t => {
    const { desktop } = await pair(t)
    const closed = once(desktop, 'close')
    send(desktop, relay('controller', payload))
    assert.equal((await closed)[0], 1008)
  })
}

test('rejects pose sent by controller', { timeout: 3000 }, async t => {
  const { controller } = await pair(t)
  const closed = once(controller, 'close')
  send(controller, relay('desktop', JSON.stringify(pose)))
  assert.equal((await closed)[0], 1008)
})
