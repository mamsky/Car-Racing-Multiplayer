import { maxBytes, resumeMs } from '@tiltracer/config'
import { message, parse, type Join, type Request } from '@tiltracer/protocol'

interface Hooks {
  connected(): void
  offline(reason: string, retry: boolean): void
  transport(name: string): void
  event(data: Record<string, unknown> & { type: string }): void
}

export function session(hooks: Hooks) {
  let socket: WebSocket | undefined, resumeToken: string | undefined
  let until = 0, delay = 500, connected = false
  let peer: RTCPeerConnection | undefined, input: RTCDataChannel | undefined, events: RTCDataChannel | undefined
  let upgradeTimeout = 0, direct = false, lastReply = 0

  function send(data: Request) {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data))
  }
  function fallback() {
    clearTimeout(upgradeTimeout)
    const old = peer
    peer = input = events = undefined
    direct = false
    old?.close()
    hooks.transport('Mode Relay')
  }
  function relay(payload: string, payloadEncoding: 'base64' | 'json') {
    send({ type: 'relay', to: 'desktop', payloadEncoding, payload })
  }
  function event(data: object) {
    if (!connected) return
    const text = JSON.stringify(data)
    if (direct && events?.readyState === 'open') events.send(text)
    else relay(text, 'json')
  }
  function frame(buffer: ArrayBuffer, finalRelease = false) {
    if (!connected) return
    if (direct && input?.readyState === 'open') {
      if (finalRelease || !input.bufferedAmount) input.send(buffer)
    } else if (finalRelease || !socket?.bufferedAmount) relay(btoa(String.fromCharCode(...new Uint8Array(buffer))), 'base64')
  }
  function receive(raw: unknown) {
    if (typeof raw !== 'string' || raw.length > maxBytes) return
    const data = parse(raw)
    if (!message(data)) return
    const now = Math.floor(performance.now())
    if (data.type === 'ping' && Number.isSafeInteger(data.tSendMs)) {
      event({ type: 'pong', tSendMs: data.tSendMs, tRecvMs: now, tRespondMs: now })
    } else {
      if (data.type === 'pong') lastReply = now
      hooks.event(data)
    }
  }

  // Desktop offers a single data-only connection (ICE m-line 0).
  async function signal(pc: RTCPeerConnection, data: Record<string, unknown>) {
    if (data.sdpType === 'offer' && typeof data.sdp === 'string') {
      await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp })
      const answer = await pc.createAnswer()
      await pc.setLocalDescription(answer)
      if (peer === pc && answer.sdp) send({ type: 'signal', to: 'desktop', sdpType: 'answer', sdp: answer.sdp })
    } else if (typeof data.candidate === 'string') {
      await pc.addIceCandidate({ candidate: data.candidate, sdpMLineIndex: 0 })
    }
  }
  function upgrade() {
    if (!window.RTCPeerConnection) return
    const pc = new RTCPeerConnection({ iceServers: [] })
    peer = pc
    upgradeTimeout = window.setTimeout(fallback, 5000)
    const lost = () => { if (peer === pc) fallback() }
    pc.onconnectionstatechange = () => {
      if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) lost()
    }
    pc.onicecandidate = ({ candidate }) => {
      if (peer === pc) send({ type: 'signal', to: 'desktop', candidate: candidate?.candidate ?? null })
    }
    pc.ondatachannel = ({ channel }) => {
      if (peer !== pc) return channel.close()
      if (channel.label === 'input' && !channel.ordered && channel.maxRetransmits === 0) input = channel
      else if (channel.label === 'events' && channel.ordered && channel.maxRetransmits === null && channel.maxPacketLifeTime === null) {
        events = channel
        channel.onmessage = e => { if (direct && peer === pc) receive(e.data) }
      } else return channel.close()
      channel.onclose = channel.onerror = lost
      const check = () => {
        if (peer !== pc || input?.readyState !== 'open' || events?.readyState !== 'open') return
        clearTimeout(upgradeTimeout)
        direct = true
        lastReply = performance.now()
        hooks.transport('WebRTC')
      }
      channel.onopen = check
      check()
    }
  }
  function online() {
    connected = true
    until = 0
    delay = 500
    lastReply = performance.now()
    fallback()
    hooks.connected()
    if (typeof RTCPeerConnection === 'function') {
      try { upgrade() } catch (err) {
        if (!(err instanceof DOMException)) throw err
        fallback()
      }
    }
  }
  window.setInterval(() => {
    if (!connected || document.hidden) return
    const now = performance.now()
    if (direct && now - lastReply > 3000) fallback()
    if (now - lastReply > 8000) return socket?.close()
    event({ type: 'ping', tSendMs: Math.floor(now) })
  }, 1000)

  function join(credentials: Join) {
    const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
    socket = ws
    const timeout = window.setTimeout(() => ws.close(), 'code' in credentials ? 35000 : 5000)
    let error = 'Server tidak terjangkau. Periksa koneksi.'
    let queue = Promise.resolve()
    ws.onopen = () => send({ type: 'ctrl:join', version: 1, ...credentials })
    ws.onmessage = e => {
      if (ws !== socket || typeof e.data !== 'string') return
      const data = parse(e.data)
      if (!message(data)) return
      switch (data.type) {
        case 'join:ok':
          if (typeof data.resumeToken !== 'string') return ws.close()
          clearTimeout(timeout)
          resumeToken = data.resumeToken
          online()
          break
        case 'join:error':
          switch (data.reason) {
            case 'FULL': error = 'Room sudah memiliki pengendali.'; break
            case 'EXPIRED': error = 'Sesi kedaluwarsa. Buat room baru.'; resumeToken = undefined; break
            case 'RATE_LIMITED': error = 'Terlalu banyak percobaan. Coba lagi dalam satu menit.'; break
            default: error = 'Room tidak ditemukan atau permintaan ditolak.'
          }
          ws.close()
          break
        case 'peer:left':
          connected = false
          fallback()
          hooks.offline('Menunggu PC tersambung kembali...', true)
          break
        case 'peer:rejoined': online(); break
        case 'relay': if (connected && data.payloadEncoding === 'json') receive(data.payload); break
        case 'signal': {
          const pc = peer
          if (pc) queue = queue.then(() => signal(pc, data)).catch(() => { if (peer === pc) fallback() })
        }
      }
    }
    ws.onclose = e => {
      clearTimeout(timeout)
      if (ws !== socket) return
      connected = false
      fallback()
      socket = undefined
      if (e.code === 4001) { resumeToken = undefined; error = 'Room kedaluwarsa.' }
      if (!until) until = Date.now() + resumeMs
      const token = resumeToken
      if (token && Date.now() + delay < until && e.code !== 1008) {
        hooks.offline('Menghubungkan kembali...', true)
        window.setTimeout(() => join({ resumeToken: token }), delay)
        delay = Math.min(delay * 2, 4000)
      } else {
        hooks.offline(token ? 'Sesi terputus. Buat room baru.' : error, false)
        resumeToken = undefined
        until = 0
      }
    }
  }
  return { join, event, frame }
}
