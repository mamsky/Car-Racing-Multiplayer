import { decodeRace, encode } from '@tiltracer/protocol'
import type { Input } from './physics.ts'
import { readRoom, type LiveDriver, type LiveRace, type Lobby, type Room } from './lan-state.ts'
import { readSelection } from './selection.ts'

type Request = { readonly type: 'create'; readonly name: string }
  | { readonly type: 'join'; readonly name: string; readonly code: string }

export function lanSession(request: Request, update: (room: Room) => void, fail: (reason: string, closed: boolean) => void) {
  const selection = readSelection()
  const url = new URL('/race', location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  socket.binaryType = 'arraybuffer'
  const frame = new DataView(new ArrayBuffer(12))
  const events = new AbortController()
  const options = { signal: events.signal }
  let seq = 0, room: Room | undefined, closed = false
  let roster: Lobby | undefined
  let pingTimer: number | undefined, pingId = 0
  let pendingPing: { readonly id: number; readonly at: number } | undefined
  let ping: number | null = null, jitter: number | null = null, gap: number | null = null
  let arrival: number | undefined

  function close() {
    if (closed) return
    closed = true
    events.abort()
    window.clearTimeout(timeout)
    window.clearInterval(pingTimer)
    socket.close()
  }
  function disconnect(reason: string) {
    if (closed) return
    close()
    fail(reason, true)
  }
  const timeout = window.setTimeout(() => disconnect('Server balapan tidak merespons. Coba lagi.'), 10000)

  function accept(message: Room, now: number) {
    if (room && (message.code !== room.code || message.you !== room.you)) return false
    if (message.type === 'lobby') {
      if (room?.type === 'race') return false
      roster = message
    } else {
      const tickGap = room?.type === 'race' ? message.tick - room.tick : 0
      if (room?.type === 'race' && (tickGap < 0 || (tickGap === 0 && (
        message.players.length >= room.players.length
        || !message.players.every(player => room?.players.some(previous => previous.id === player.id))
      )))) return false
      if (tickGap > 0 && arrival !== undefined) {
        const elapsed = now - arrival
        const variation = Math.abs(elapsed - tickGap * 1000 / 60)
        jitter = jitter === null ? variation : jitter + (variation - jitter) / 16
        gap = gap === null ? elapsed : gap + (elapsed - gap) / 16
      }
      if (arrival === undefined || tickGap > 0) arrival = now
    }
    window.clearTimeout(timeout)
    room = message
    update(message)
    return true
  }

  function acceptRace(frame: Omit<LiveRace, 'trackId' | 'players'> & {
    readonly players: readonly Omit<LiveDriver, 'name' | 'carId' | 'color'>[]
  }, lobby: Lobby, now: number) {
    const players: LiveDriver[] = []
    for (const player of frame.players) {
      const member = lobby.players.find(driver => driver.id === player.id)
      if (!member) return false
      players.push({ ...player, ...member })
    }
    return accept({ ...frame, trackId: lobby.trackId, players }, now)
  }

  socket.addEventListener('open', () => socket.send(JSON.stringify({ ...request, ...selection, binary: true })), options)
  socket.addEventListener('message', (event: MessageEvent<unknown>) => {
    const now = performance.now()
    if (event.data instanceof ArrayBuffer && roster) {
      const decoded = decodeRace(event.data)
      if (!decoded || !decoded.players.some(player => player.id === roster?.you)) return
      const players = decoded.players.map(player => ({ ...player, delta: null, record: false }))
      if (acceptRace({ type: 'race', code: roster.code, you: roster.you, tick: decoded.tick, players }, roster, now)
        && !closed && pingTimer === undefined) {
        pingTimer = window.setInterval(() => {
          if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 0) return
          pendingPing = { id: pingId++, at: performance.now() }
          socket.send(JSON.stringify({ type: 'ping', id: pendingPing.id }))
        }, 1000)
      }
      return
    }
    if (typeof event.data !== 'string') return
    const message = readRoom(event.data, room?.type === 'race' ? room.tick + 3 : 0)
    if (!message) return
    switch (message.type) {
      case 'error':
        if (room) fail(message.reason, false)
        else disconnect(message.reason)
        return
      case 'pong':
        if (pendingPing && message.id === pendingPing.id) {
          ping = now - pendingPing.at
          pendingPing = undefined
        }
        return
      case 'race':
        if (pingTimer !== undefined) return
        if (roster) acceptRace(message, roster, now)
        else accept(message, now)
        return
      case 'lobby':
        accept(message, now)
        return
    }
  }, options)
  socket.addEventListener('close', () => disconnect('Koneksi balapan terputus. Buat atau gabung room lagi.'), options)
  socket.addEventListener('error', () => disconnect('Tidak bisa terhubung ke server balapan. Periksa Wi-Fi dan alamat game.'), options)
  return {
    close,
    metrics() {
      return { ping, jitter, hz: !closed && gap && arrival !== undefined && performance.now() - arrival < 1000 ? 1000 / gap : 0 }
    },
    start() {
      if (!closed && socket.readyState === WebSocket.OPEN && room?.type === 'lobby'
        && room.players[0]?.id === room.you && room.players.length >= 2) socket.send(JSON.stringify({ type: 'start' }))
    },
    send(input: Input): number | undefined {
      if (closed || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 0) return
      const sent = seq
      socket.send(encode({ ...input, seq: sent, tPhoneMs: performance.now() }, frame))
      seq = (seq + 1) & 65535
      return sent
    },
  }
}
