import { randomInt } from 'node:crypto'
import { WebSocket, type WebSocketServer } from 'ws'
import { decode, encodeRace, message, newer, parse, type Frame, type RacePlayer } from '@tiltracer/protocol'
import { readRaceSelection, type RaceSelection } from '../../../packages/protocol/src/race.ts'
import { nextTrack } from '../../game/src/course.ts'
import { race } from '../../game/src/race.ts'
import { step, roomPhysics, type Input } from '../../game/src/physics.ts'

const ids = [1, 2, 3, 4] as const
const neutral: Readonly<Input> = { steer: 0, throttle: 0, brake: 0, buttons: 0 }
const tickMs = step * 1000
const lobbyMs = 10 * 60_000
const raceMs = 30 * 60_000
const maxRooms = 128
const maxActiveRaces = 16

type PlayerId = (typeof ids)[number]
type Sim = { readonly run: ReturnType<typeof race>; readonly free: () => void }
type Player = RaceSelection & {
  readonly id: PlayerId
  readonly name: string
  readonly socket: WebSocket
  readonly binary: boolean
  sim?: Sim
  result?: ReturnType<typeof snapshot>
  input?: { readonly frame: Frame; readonly at: number }
  ack: number | null
  resetPending: boolean
  resetPulse: boolean
}
type Room = {
  readonly code: string
  readonly trackId: number
  readonly players: Player[]
  started: boolean
  tick: number
  expiresAt: number
}

function snapshot(run: Sim['run']) {
  return { state: run.snapshot(), vx: run.pose.vx, vz: run.pose.vz, revision: run.revision }
}

function broadcast(room: Room, reliable = true, moving = false) {
  const binaryDue = reliable || moving || room.tick % 2 === 0
  const jsonDue = reliable || room.tick % 3 === 0
  if (!room.players.some(player => player.binary ? binaryDue : jsonDue)) return
  const cars: RacePlayer[] = []
  const players = room.players.map(({ id, name, carId, color, sim, result, ack }) => {
    const car = sim ? snapshot(sim.run) : result
    if (car && binaryDue) cars.push({ id, ack, vx: car.vx, vz: car.vz, revision: car.revision, ...car.state })
    return { id, name, ...car?.state, carId, color }
  })
  const type = room.started ? 'race' : 'lobby'
  let packet: ArrayBuffer | undefined
  for (const { id: you, socket, binary } of room.players) {
    if (socket.readyState !== WebSocket.OPEN) continue
    if (socket.bufferedAmount > 65_536) socket.terminate()
    else if (reliable || socket.bufferedAmount === 0) {
      if (room.started && binary) {
        if (binaryDue) socket.send(packet ??= encodeRace({ tick: room.tick, players: cars }))
      } else if (jsonDue) socket.send(JSON.stringify({ type, code: room.code, you, trackId: room.trackId, players }))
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
  const active = new Map<Room, ReturnType<typeof roomPhysics>>()
  const alive = new WeakSet<WebSocket>()
  let previousTrack = -1

  function release(room: Room) {
    active.get(room)?.free()
    active.delete(room)
  }

  function retire(room: Room) {
    rooms.delete(room.code)
    for (const player of room.players) free(player)
    release(room)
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
      if (room.players.every(member => member.sim === undefined)) release(room)
      broadcast(room)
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
        const { player } = membership
        const previous = player.input
        if (!player.sim || !newer(frame.seq, previous?.frame.seq)) return
        if (!previous || now - previous.at >= 250) player.resetPending = false
        if ((frame.buttons & 4) && (!previous || now - previous.at >= 250 || !(previous.frame.buttons & 4))) {
          player.resetPending = true
        }
        player.input = { frame, at: now }
        return
      }

      if (!Buffer.isBuffer(raw) || raw.length > 512) return deny('Pesan tidak valid.')
      const data = parse(raw.toString())
      if (!message(data)) return deny('Pesan tidak valid.')
      if (data.type === 'ping') {
        if (!membership?.player.binary || !Number.isSafeInteger(data.id) || Object.keys(data).length !== 2) {
          return deny('Pesan tidak valid.')
        }
        return socket.send(JSON.stringify({ type: 'pong', id: data.id }))
      }
      if (data.type === 'start') {
        const room = membership?.room
        // Join order is preserved even when a vacated player ID is reused.
        if (!room || room.players[0]?.socket !== socket) return deny('Hanya host yang boleh memulai balapan.')
        if (room.started) return deny('Balapan sudah dimulai.')
        if (room.players.filter(player => player.socket.readyState === WebSocket.OPEN).length < 2) {
          return deny('Balapan memerlukan minimal dua pemain.')
        }
        if (active.size >= maxActiveRaces) return deny('Server sudah mencapai batas balapan aktif.')
        const physics = roomPhysics(room.trackId)
        for (const player of room.players) {
          const car = physics.vehicle(room.trackId, player.carId)
          player.sim = { run: race(car, () => {}, (player.id - 2.5) * 4, room.trackId, player.carId), free: car.free }
        }
        room.started = true
        room.expiresAt = performance.now() + raceMs
        active.set(room, physics)
        return broadcast(room)
      }

      if (membership || (data.type !== 'create' && data.type !== 'join')) return deny('Permintaan ruang tidak valid.')
      if (data.binary !== undefined && typeof data.binary !== 'boolean') return deny('Pesan tidak valid.')
      const name = typeof data.name === 'string' ? data.name.trim() : ''
      if (!name || name.length > 16 || /[\u0000-\u001f\u007f]/u.test(name)) return deny('Nama harus berisi 1–16 karakter yang valid.')

      let room: Room | undefined
      if (data.type === 'create') {
        if (rooms.size >= maxRooms) return deny('Server sudah mencapai batas ruang balapan.')
        let code: string
        do { code = String(randomInt(1_000_000)).padStart(6, '0') } while (rooms.has(code))
        room = { code, trackId: nextTrack(previousTrack), players: [], started: false, tick: 0, expiresAt: now + lobbyMs }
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
      const selection = readRaceSelection({ carId: data.carId, color: data.color }, id)
      if (!selection) return deny('Pilihan mobil tidak valid.')
      if (data.type === 'create') {
        previousTrack = room.trackId
        rooms.set(room.code, room)
      }
      const player = { id, name, ...selection, socket, binary: data.binary === true,
        ack: null, resetPending: false, resetPulse: false }
      room.players.push(player)
      membership = { room, player }
      clearTimeout(idle)
      broadcast(room)
    })
  })

  let previous = performance.now(), accumulated = 0
  const simulation = setInterval(() => {
    const now = performance.now()
    // Bound catch-up work after an event-loop stall; physics always gets fixed steps.
    accumulated = Math.min(accumulated + now - previous, 5 * tickMs)
    previous = now
    while (accumulated >= tickMs) {
      accumulated -= tickMs
      for (const [room, physics] of active) {
        room.tick++
        let running = false, moving = false, newResult = false
        for (const player of room.players) {
          if (!player.sim) continue
          const { run } = player.sim
          const input = player.input
          const frame = input && now - input.at < 250 && player.socket.readyState === WebSocket.OPEN ? input.frame : null
          const pulse = !!frame && player.resetPending && !player.resetPulse
          const controls = frame ?? neutral
          const buttons = (controls.buttons & ~4) | (pulse ? 4 : 0)
          if (run.prepare(buttons === controls.buttons ? controls : { ...controls, buttons })) {
            running = true
            player.resetPulse = pulse
            if (pulse || !frame) player.resetPending = false
            if (frame) player.ack = frame.seq
          }
        }
        if (running) physics.step()
        for (const player of room.players) {
          if (!player.sim) continue
          const { run } = player.sim
          run.finish()
          if (run.finished) {
            player.result = snapshot(run)
            newResult = true
            free(player)
          } else if (run.pose.speed > 0.01) moving = true
        }
        const finished = room.players.every(player => player.sim === undefined)
        broadcast(room, newResult, moving)
        if (finished) release(room)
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
