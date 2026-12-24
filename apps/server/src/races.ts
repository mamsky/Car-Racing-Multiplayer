import { randomInt } from 'node:crypto'
import { WebSocket, type WebSocketServer } from 'ws'
import { decode, message, parse, type Frame } from '@tiltracer/protocol'
import { race } from '../../game/src/race.ts'
import { step, vehicle, type Input } from '../../game/src/physics.ts'

const ids = [1, 2, 3, 4] as const
const neutral: Readonly<Input> = { steer: 0, throttle: 0, brake: 0, buttons: 0 }
const tickMs = step * 1000
const lobbyMs = 10 * 60_000
const raceMs = 30 * 60_000
const maxRooms = 128
const maxActiveRaces = 16

type PlayerId = (typeof ids)[number]
type Snapshot = ReturnType<ReturnType<typeof race>['snapshot']>
type Sim = { readonly run: ReturnType<typeof race>; readonly free: () => void }
type Player = {
  readonly id: PlayerId
  readonly name: string
  readonly socket: WebSocket
  sim?: Sim
  result?: Snapshot
  input?: { readonly frame: Frame; readonly at: number }
}
type Room = {
  readonly code: string
  readonly players: Player[]
  started: boolean
  expiresAt: number
}

function broadcast(room: Room, reliable = false) {
  const players = room.players.map(({ id, name, sim, result }) => ({
    id, name, ...(result ?? sim?.run.snapshot())
  }))
  const type = room.started ? 'race' : 'lobby'
  for (const { id: you, socket } of room.players) {
    if (socket.readyState !== WebSocket.OPEN) continue
    if (socket.bufferedAmount > 65_536) socket.terminate()
    else if (reliable || !room.started || socket.bufferedAmount === 0) {
      socket.send(JSON.stringify({ type, code: room.code, you, players }))
    }
  }
}

function reject(socket: WebSocket, reason: string) {
  if (socket.readyState !== WebSocket.OPEN) return
  socket.send(JSON.stringify({ type: 'error', reason }))
  socket.close(1008)
}

function free(player: Player) {
  player.sim?.free()
  delete player.sim
}

export function attachRaces(server: WebSocketServer): void {
  const rooms = new Map<string, Room>()
  const active = new Set<Room>()
  const alive = new WeakSet<WebSocket>()

  function retire(room: Room) {
    active.delete(room)
    rooms.delete(room.code)
    for (const player of room.players) free(player)
  }

  server.on('connection', socket => {
    let membership: { readonly room: Room; readonly player: Player } | undefined
    let count = 0, windowEnd = 0
    socket.binaryType = 'arraybuffer'
    alive.add(socket)
    socket.on('pong', () => alive.add(socket))
    socket.on('error', () => socket.terminate())
    const idle = setTimeout(() => reject(socket, 'Waktu untuk masuk habis.'), 10_000).unref()

    function leave() {
      if (!membership) return
      const { room, player } = membership
      membership = undefined
      free(player)
      room.players.splice(room.players.indexOf(player), 1)
      if (rooms.get(room.code) !== room) return
      if (room.players.length === 0) return retire(room)
      if (room.players.every(member => member.sim === undefined)) active.delete(room)
      broadcast(room, true)
    }

    function deny(reason: string) {
      reject(socket, reason)
      leave()
    }

    socket.once('close', () => { clearTimeout(idle); leave() })
    socket.on('message', (raw, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      const now = performance.now()
      if (now >= windowEnd) { count = 0; windowEnd = now + 1000 }
      if (++count > 150) return deny('Terlalu banyak pesan.')
      if (binary) {
        if (!membership) return deny('Masuk ke ruang balapan terlebih dahulu.')
        const frame = raw instanceof ArrayBuffer ? decode(raw) : null
        if (!frame) return deny('Data kontrol tidak valid.')
        if (membership.player.sim) membership.player.input = { frame, at: now }
        return
      }

      if (!Buffer.isBuffer(raw) || raw.length > 512) return deny('Pesan tidak valid.')
      const data = parse(raw.toString())
      if (!message(data)) return deny('Pesan tidak valid.')
      if (data.type === 'start') {
        const room = membership?.room
        // Join order is preserved even when a vacated player ID is reused.
        if (!room || room.players[0]?.socket !== socket) return deny('Hanya host yang boleh memulai balapan.')
        if (room.started) return deny('Balapan sudah dimulai.')
        if (room.players.filter(player => player.socket.readyState === WebSocket.OPEN).length < 2) {
          return deny('Balapan memerlukan minimal dua pemain.')
        }
        if (active.size >= maxActiveRaces) return deny('Server sudah mencapai batas balapan aktif.')
        for (const player of room.players) {
          const car = vehicle()
          player.sim = { run: race(car, () => {}, (player.id - 2.5) * 4), free: car.free }
        }
        room.started = true
        room.expiresAt = performance.now() + raceMs
        active.add(room)
        return broadcast(room, true)
      }

      if (membership || (data.type !== 'create' && data.type !== 'join')) return deny('Permintaan ruang tidak valid.')
      const name = typeof data.name === 'string' ? data.name.trim() : ''
      if (!name || name.length > 16 || /[\u0000-\u001f\u007f]/u.test(name)) return deny('Nama harus berisi 1–16 karakter yang valid.')

      let room: Room | undefined
      if (data.type === 'create') {
        if (rooms.size >= maxRooms) return deny('Server sudah mencapai batas ruang balapan.')
        let code: string
        do { code = String(randomInt(1_000_000)).padStart(6, '0') } while (rooms.has(code))
        room = { code, players: [], started: false, expiresAt: now + lobbyMs }
        rooms.set(code, room)
      } else {
        if (typeof data.code !== 'string' || data.code.length !== 6 || !/^\d{6}$/.test(data.code)) {
          return deny('Kode balapan harus berisi enam digit.')
        }
        room = rooms.get(data.code)
        if (!room || now >= room.expiresAt) return deny('Ruang balapan tidak ditemukan atau sudah kedaluwarsa.')
        if (room.started) return deny('Balapan sudah dimulai.')
      }
      const id = ids.find(candidate => room.players.every(player => player.id !== candidate))
      if (id === undefined) return deny('Ruang balapan sudah penuh.')
      const player = { id, name, socket }
      room.players.push(player)
      membership = { room, player }
      clearTimeout(idle)
      broadcast(room)
    })
  })

  let previous = performance.now(), accumulated = 0, tick = 0
  const simulation = setInterval(() => {
    const now = performance.now()
    // Bound catch-up work after an event-loop stall; physics always gets fixed steps.
    accumulated = Math.min(accumulated + now - previous, 5 * tickMs)
    previous = now
    while (accumulated >= tickMs) {
      accumulated -= tickMs
      const publish = ++tick % 3 === 0
      for (const room of active) {
        for (const player of room.players) {
          if (!player.sim) continue
          const { run } = player.sim
          const input = player.input
          run.tick(input && now - input.at < 250 && player.socket.readyState === WebSocket.OPEN ? input.frame : neutral)
          if (run.finished) {
            player.result = run.snapshot()
            free(player)
          }
        }
        const finished = room.players.every(player => player.sim === undefined)
        if (publish || finished) broadcast(room, finished)
        if (finished) active.delete(room)
      }
    }
  }, tickMs / 2).unref()

  const heartbeat = setInterval(() => {
    const now = performance.now()
    for (const room of rooms.values()) {
      if (now < room.expiresAt) continue
      retire(room)
      for (const { socket } of room.players) reject(socket, 'Waktu ruang balapan habis.')
    }
    for (const socket of server.clients) {
      if (!alive.delete(socket)) socket.terminate()
      else if (socket.readyState === WebSocket.OPEN) socket.ping()
    }
  }, 5000).unref()

  server.once('close', () => {
    clearInterval(simulation)
    clearInterval(heartbeat)
    for (const room of rooms.values()) retire(room)
  })
}
