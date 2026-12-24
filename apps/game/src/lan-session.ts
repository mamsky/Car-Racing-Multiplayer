import { encode } from '@tiltracer/protocol'
import type { Input } from './physics.ts'
import { readRoom, type Room } from './lan-state.ts'

type Request = { readonly type: 'create'; readonly name: string }
  | { readonly type: 'join'; readonly name: string; readonly code: string }

export function lanSession(request: Request, update: (room: Room) => void, fail: (reason: string, closed: boolean) => void) {
  const url = new URL('/race', location.href)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  const frame = new DataView(new ArrayBuffer(12))
  let seq = 0, room: Room | undefined, closed = false

  function close() {
    closed = true
    window.clearTimeout(timeout)
    socket.close()
  }
  function disconnect(reason: string) {
    if (closed) return
    close()
    fail(reason, true)
  }
  const timeout = window.setTimeout(() => disconnect('Server balapan tidak merespons. Coba lagi.'), 10000)
  socket.addEventListener('open', () => { if (!closed) socket.send(JSON.stringify(request)) })
  socket.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (closed || typeof event.data !== 'string') return
    const message = readRoom(event.data)
    if (!message) return
    if (message.type === 'error') {
      if (room) fail(message.reason, false)
      else disconnect(message.reason)
      return
    }
    if (room && (message.code !== room.code || message.you !== room.you || (room.type === 'race' && message.type === 'lobby'))) return
    window.clearTimeout(timeout)
    room = message
    update(message)
  })
  socket.addEventListener('close', () => disconnect('Koneksi balapan terputus. Buat atau gabung room lagi.'))
  socket.addEventListener('error', () => disconnect('Tidak bisa terhubung ke server balapan. Periksa Wi-Fi dan alamat game.'))
  return {
    close,
    start() {
      if (!closed && socket.readyState === WebSocket.OPEN && room?.type === 'lobby'
        && room.players[0]?.id === room.you && room.players.length >= 2) socket.send(JSON.stringify({ type: 'start' }))
    },
    send(input: Input) {
      if (closed || socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 0) return
      socket.send(encode({ ...input, seq, tPhoneMs: performance.now() }, frame))
      seq = (seq + 1) & 65535
    },
  }
}
