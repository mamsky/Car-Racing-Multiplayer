import { randomBytes, randomInt } from 'node:crypto'
import { Ajv } from 'ajv'
import { WebSocket, type WebSocketServer } from 'ws'
import { resumeMs } from '@tiltracer/config'
import { decode, message, parse, type Failure, type Relay, type Request, type Response, type Role } from '@tiltracer/protocol'
import schema from '../../../phase1/protocol.schema.json' with { type: 'json' }

const ajv = new Ajv({ validateFormats: false }).addSchema(schema)
const ref = (name: string) => ({ $ref: `${schema.$id}#/definitions/${name}` })
const valid = ajv.compile<Request>({ oneOf: ['hostCreate','ctrlJoin','approvalResponseEvent','signalMessage','relayMessage'].map(ref) })
const event = ajv.compile(ref('eventMessage'))
const token = () => randomBytes(16).toString('hex')
const events = {
  desktop: new Set(['config','game_state','pose','haptic','pause','resume','ping','pong']),
  controller: new Set(['hello','calibrated','input_mode','ready','pause','resume','ping','pong'])
}

function relayKind(role: Role, data: Relay) {
  if (data.payloadEncoding === 'base64') {
    return role === 'controller' && /^[A-Za-z0-9+/]{16}$/.test(data.payload) &&
      decode(Uint8Array.from(Buffer.from(data.payload, 'base64')).buffer) !== null ? 'input' : undefined
  }
  const value = parse(data.payload)
  if (message(value) && events[role].has(value.type) && event(value)) return value.type === 'pose' ? 'pose' : 'event'
}

interface Room {
  code: string; token: string; hostToken: string; expiresAt: number
  desktop?: WebSocket; controller?: WebSocket; resumeToken?: string
  hostDeadline?: number; phoneDeadline?: number
  pending?: { socket: WebSocket; id: string; until: number }
}

function send(socket: WebSocket | undefined, data: Response, latest = false) {
  if (socket?.readyState !== WebSocket.OPEN) return
  if (socket.bufferedAmount > 65536) return socket.terminate()
  if (latest && socket.bufferedAmount) return
  socket.send(JSON.stringify(data))
}

function reject(socket: WebSocket, reason: Failure) {
  send(socket, { type: 'join:error', reason })
  socket.close(1000)
}

export function attachRooms(server: WebSocketServer, origin: string) {
  const rooms = new Map<string, Room>()
  const sessions = new Map<WebSocket, Room>()
  const attempts = new Map<string, number[]>()
  const alive = new WeakSet<WebSocket>()

  function permit(key: string, limit: number) {
    const now = Date.now()
    const recent = (attempts.get(key) ?? []).filter(t => t > now - 60_000)
    if (recent.length >= limit) return false
    attempts.set(key, [...recent, now])
    return true
  }

  function pair(room: Room, socket: WebSocket) {
    if (socket.readyState !== WebSocket.OPEN) return
    const resumed = Boolean(room.resumeToken)
    room.resumeToken ??= token()
    room.controller = socket
    delete room.phoneDeadline
    sessions.set(socket, room)
    send(socket, { type: 'join:ok', resumeToken: room.resumeToken })
    if (resumed) send(room.desktop, { type: 'peer:rejoined', role: 'controller' })
  }

  function accept(socket: WebSocket, data: Request, ip: string) {
    const now = Date.now()
    const current = sessions.get(socket)
    const role = current?.desktop === socket ? 'desktop' : 'controller'
    if (current?.pending?.socket === socket) return socket.close(1008)
    switch (data.type) {
      case 'host:create': {
        if (current) return socket.close(1008)
        let room: Room
        if (data.hostToken) {
          const previous = [...rooms.values()].find(r => r.hostToken === data.hostToken)
          if (!previous?.hostDeadline || previous.hostDeadline <= now || (previous.phoneDeadline ?? Infinity) <= now) return reject(socket, 'EXPIRED')
          room = previous
          delete room.hostDeadline
        } else {
          if (rooms.size >= 512 || !permit(`host:${ip}`, 30)) return reject(socket, 'RATE_LIMITED')
          let code: string
          do { code = String(randomInt(10000)).padStart(4, '0') } while (rooms.has(code))
          room = { code, token: token(), hostToken: token(), expiresAt: now + 600_000 }
          rooms.set(code, room)
        }
        room.desktop = socket
        sessions.set(socket, room)
        const { code, token: join, hostToken, expiresAt } = room
        send(socket, { type: 'room:created', code, token: join, hostToken, expiresAt, joinUrl: `${origin}/c#t=${join}` })
        send(room.controller, { type: 'peer:rejoined', role: 'desktop' })
        return
      }
      case 'ctrl:join': {
        if (current) return socket.close(1008)
        if ('code' in data && (!permit(ip, 5) || !permit('global', 100))) return reject(socket, 'RATE_LIMITED')
        const room = 'code' in data ? rooms.get(data.code) : [...rooms.values()].find(r =>
          'token' in data ? r.token === data.token : r.resumeToken === data.resumeToken)
        if (!room) return reject(socket, 'NOT_FOUND')
        if (!room.desktop || room.desktop.readyState !== WebSocket.OPEN) return reject(socket, 'NOT_FOUND')
        if ('resumeToken' in data) {
          if (room.controller) return reject(socket, 'FULL')
          if (!room.phoneDeadline || now >= room.phoneDeadline) return reject(socket, 'EXPIRED')
          return pair(room, socket)
        }
        if (now >= room.expiresAt) return reject(socket, 'EXPIRED')
        if (room.resumeToken || room.pending) return reject(socket, 'FULL')
        if ('token' in data) return pair(room, socket)
        const id = token()
        room.pending = { socket, id, until: now + 30_000 }
        sessions.set(socket, room)
        send(room.desktop, { type: 'join:approval_request', code: room.code, attemptId: id, requestedAt: now })
        return
      }
      case 'join:approval_response': {
        if (!current || role !== 'desktop') return socket.close(1008)
        const pending = current.pending
        if (pending?.id !== data.attemptId) return
        delete current.pending
        if (now >= Math.min(current.expiresAt, pending.until)) return reject(pending.socket, 'EXPIRED')
        if (!data.approved) return reject(pending.socket, 'NOT_FOUND')
        return pair(current, pending.socket)
      }
      case 'signal':
      case 'relay': {
        if (!current || current[role] !== socket || data.to === role) return socket.close(1008)
        if (data.type === 'signal') return send(current[data.to], data)
        const kind = relayKind(role, data)
        if (!kind) return socket.close(1008)
        send(current[data.to], data, kind !== 'event')
      }
    }
  }

  server.on('connection', (socket, req) => {
    const ip = req.socket.remoteAddress ?? 'unknown'
    const idle = setTimeout(() => { if (!sessions.has(socket)) socket.close(1008) }, 10_000)
    alive.add(socket)
    socket.on('pong', () => alive.add(socket))
    socket.on('error', () => socket.terminate())
    let start = Date.now(), count = 0
    socket.on('message', (raw, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return
      if (Date.now() - start >= 1000) { count = 0; start = Date.now() }
      if (binary || ++count > 150) return socket.close(1008)
      const data = parse(raw.toString())
      if (!valid(data)) return socket.close(1008, 'Invalid message or version')
      accept(socket, data, ip)
    })
    socket.once('close', () => {
      clearTimeout(idle)
      const room = sessions.get(socket)
      sessions.delete(socket)
      if (!room) return
      if (room.pending?.socket === socket) delete room.pending
      if (room.desktop === socket) {
        delete room.desktop
        room.hostDeadline = Date.now() + resumeMs
        if (room.pending) reject(room.pending.socket, 'NOT_FOUND')
        send(room.controller, { type: 'peer:left', role: 'desktop' })
      } else if (room.controller === socket) {
        delete room.controller
        room.phoneDeadline = Date.now() + resumeMs
        send(room.desktop, { type: 'peer:left', role: 'controller' })
      }
    })
  })

  const heartbeat = setInterval(() => {
    for (const socket of server.clients) {
      if (!alive.delete(socket)) socket.terminate()
      else if (socket.readyState === WebSocket.OPEN) socket.ping()
    }
  }, 5000)
  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [key, times] of attempts) if ((times.at(-1) ?? 0) <= now - 60_000) attempts.delete(key)
    for (const room of rooms.values()) {
      if (room.pending && now >= Math.min(room.pending.until, room.expiresAt)) {
        reject(room.pending.socket, 'EXPIRED')
        delete room.pending
      }
      if (now >= Math.min(room.hostDeadline ?? Infinity, room.phoneDeadline ?? Infinity,
        room.resumeToken ? Infinity : room.expiresAt)) {
        rooms.delete(room.code)
        room.desktop?.close(4001, 'Expired')
        room.controller?.close(4001, 'Expired')
      }
    }
  }, 1000)
  server.once('close', () => { clearInterval(heartbeat); clearInterval(sweep) })
}
