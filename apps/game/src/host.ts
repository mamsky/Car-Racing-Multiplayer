import { maxBytes, resumeMs } from '@tiltracer/config'
import { decode, message, newer, parse, type Frame, type PoseEvent, type Request } from '@tiltracer/protocol'

export type HostState = {
  phase: 'waiting' | 'approval' | 'connected' | 'driving' | 'paused' | 'offline' | 'expired' | 'finished'
  rtt?: number
  code: string; joinUrl: string; transport: string; hint: string
}
export const storageKey = 'tiltracer.host'
type SelectedPose = PoseEvent & { readonly trackId?: number; readonly carId?: number }

export function host(change: (state: HostState) => void, { multiplayer = false }: { readonly multiplayer?: boolean } = {}) {
  let state: HostState = { phase: 'waiting', code: '', joinUrl: '', transport: 'Mode Relay', hint: 'Membuka room...' }
  let token = multiplayer ? null : sessionStorage.getItem(storageKey)
  let socket: WebSocket, peer: RTCPeerConnection | undefined, events: RTCDataChannel | undefined
  let approval = '', paired = false, closed = false, retryUntil = 0
  let pendingTimer = 0, retry = 0, upgrade = 0, lastInput = 0
  let frame: Frame | null = null, lastSeq: number | undefined, pingAt = -1
  let poseSeq = 0, nextPoseAt = -Infinity

  function update(next: Partial<HostState>) {
    state = { ...state, ...next }
    if (!closed) change(state)
  }
  function remember(next: string | null) {
    token = next
    if (multiplayer) return
    if (next === null) sessionStorage.removeItem(storageKey)
    else sessionStorage.setItem(storageKey, next)
  }
  function send(data: Request) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data))
  }
  function event(data: object, direct = state.transport === 'WebRTC') {
    const latest = 'type' in data && data.type === 'pose'
    if (direct && events?.readyState === 'open') {
      if (latest && events.bufferedAmount) return
      events.send(JSON.stringify(data))
      return
    }
    if (latest && socket.bufferedAmount) return
    const payload = JSON.stringify(data)
    send({ type: 'relay', to: 'controller', payloadEncoding: 'json', payload })
  }
  function fallback() {
    clearTimeout(upgrade)
    const old = peer
    peer = events = undefined
    old?.close()
    if (state.transport !== 'Mode Relay') update({ transport: 'Mode Relay' })
  }
  function input(raw: unknown) {
    if (!paired || !(raw instanceof ArrayBuffer)) return
    const next = decode(raw)
    if (!next || !newer(next.seq, lastSeq)) return
    lastSeq = next.seq
    if (state.phase === 'paused') return
    lastInput = performance.now()
    frame = next
  }
  function offer() {
    if (!window.RTCPeerConnection) return
    const pc = new RTCPeerConnection({ iceServers: [] })
    peer = pc
    const lost = () => { if (peer === pc) fallback() }
    upgrade = window.setTimeout(lost, 5000)
    const channel = pc.createDataChannel('input', { ordered: false, maxRetransmits: 0 })
    const reliable = pc.createDataChannel('events', { ordered: true })
    events = reliable
    channel.binaryType = 'arraybuffer'
    channel.onmessage = e => { if (peer === pc) input(e.data) }
    reliable.onmessage = e => { if (peer === pc) receive(e.data, true) }
    for (const ch of [channel, reliable]) {
      ch.onclose = ch.onerror = lost
      ch.onopen = () => {
        if (peer !== pc || channel.readyState !== 'open' || reliable.readyState !== 'open') return
        clearTimeout(upgrade)
        update({ transport: 'WebRTC' })
      }
    }
    pc.onconnectionstatechange = () => {
      if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) lost()
    }
    pc.onicecandidate = ({ candidate }) => {
      if (peer === pc) send({ type: 'signal', to: 'controller', candidate: candidate?.candidate ?? null })
    }
    void pc.createOffer().then(async description => {
      await pc.setLocalDescription(description)
      if (peer === pc && description.sdp) send({ type: 'signal', to: 'controller', sdpType: 'offer', sdp: description.sdp })
    }).catch(lost)
  }
  function pause(reason: 'manual' | 'hidden' | 'watchdog' | 'remote' = 'manual') {
    if (state.phase !== 'driving' && state.phase !== 'connected') return
    frame = null
    update({ phase: 'paused', hint: reason === 'watchdog' ? 'Input HP terhenti.' : 'Kontrol dijeda.' })
    if (reason !== 'remote') event({ type: 'pause', reason })
  }
  function drive() {
    lastInput = performance.now()
    update({ phase: 'driving', hint: 'HP terhubung' })
    if (!multiplayer && document.hidden) pause('hidden')
  }
  function receive(text: unknown, direct: boolean) {
    if (typeof text !== 'string' || text.length > maxBytes) return
    const data = parse(text)
    if (!message(data) || (!paired && data.type !== 'hello')) return
    const now = Math.floor(performance.now())
    switch (data.type) {
      case 'hello':
        if (paired || direct || data.version !== 1) return
        paired = true
        nextPoseAt = -Infinity
        clearTimeout(pendingTimer)
        update({ phase: 'connected', hint: 'Pilih setir atau lanjutkan di HP.' })
        try { offer() } catch (error) {
          if (!(error instanceof DOMException)) throw error
          fallback()
        }
        break
      case 'ping':
        if (Number.isSafeInteger(data.tSendMs) && Number(data.tSendMs) >= 0)
          event({ type: 'pong', tSendMs: data.tSendMs, tRecvMs: now, tRespondMs: now }, direct)
        break
      case 'pong':
        if (pingAt >= 0 && data.tSendMs === pingAt) {
          update({ rtt: now - pingAt })
          pingAt = -1
        }
        break
      case 'input_mode': case 'calibrated':
        if (state.phase === 'connected') update({ hint: 'Setir siap. Tekan GAS di HP.' })
        break
      case 'ready': if (state.phase === 'connected' || state.phase === 'finished') drive(); break
      case 'pause': pause('remote'); break
      case 'resume': if (state.phase === 'connected' || state.phase === 'paused') drive(); break
    }
  }
  function disconnect() {
    paired = false
    frame = null
    lastSeq = undefined
    clearTimeout(pendingTimer)
    fallback()
  }
  function connect() {
    const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws')
    socket = ws
    const timeout = window.setTimeout(() => ws.close(), 8000)
    let signals = Promise.resolve()
    ws.onopen = () => send({ type: 'host:create', version: 1, ...(token ? { hostToken: token } : {}) })
    ws.onmessage = e => {
      if (closed || typeof e.data !== 'string') return
      const data = parse(e.data)
      if (!message(data)) return
      switch (data.type) {
        case 'room:created': {
          const prefix = `${location.origin}/c#t=`
          if (typeof data.code !== 'string' || !/^\d{4}$/.test(data.code) || typeof data.joinUrl !== 'string' ||
              typeof data.hostToken !== 'string' || !data.joinUrl.startsWith(prefix) ||
              !/^[a-f0-9]{32}$/.test(data.joinUrl.slice(prefix.length))) return ws.close()
          clearTimeout(timeout)
          remember(data.hostToken)
          retryUntil = 0
          update({ phase: 'waiting', code: data.code, joinUrl: data.joinUrl, hint: 'Menunggu HP...' })
          break
        }
        case 'join:approval_request':
          if (typeof data.attemptId !== 'string') return
          approval = data.attemptId
          clearTimeout(pendingTimer)
          update({ phase: 'approval', hint: 'Izinkan HP yang memasukkan kode ini?' })
          pendingTimer = window.setTimeout(() => update({ phase: 'waiting', hint: 'Permintaan kedaluwarsa. Coba lagi.' }), 30000)
          break
        case 'peer:left':
          disconnect()
          update({ phase: 'offline', hint: 'HP terputus. Menunggu koneksi ulang selama 60 detik.' })
          break
        case 'relay':
          if (typeof data.payload !== 'string') return
          if (data.payloadEncoding === 'json') receive(data.payload, false)
          else if (/^[a-zA-Z0-9+/]{16}$/.test(data.payload)) input(Uint8Array.from(atob(data.payload), c => c.charCodeAt(0)).buffer)
          break
        case 'signal': {
          const pc = peer
          if (!pc) return
          signals = signals.then(async () => {
            if (peer !== pc) return
            if (data.sdpType === 'answer' && typeof data.sdp === 'string') await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp })
            else if (typeof data.candidate === 'string') await pc.addIceCandidate({ candidate: data.candidate, sdpMLineIndex: 0 })
          }).catch(() => { if (peer === pc) fallback() })
          break
        }
        case 'join:error':
          remember(null)
          disconnect()
          update({ phase: 'expired', hint: data.reason === 'RATE_LIMITED' ? 'Terlalu banyak room. Tunggu satu menit.' : 'Room tidak tersedia.' })
          break
      }
    }
    ws.onclose = e => {
      clearTimeout(timeout)
      if (closed) return
      disconnect()
      if (state.phase === 'expired') return
      retryUntil ||= Date.now() + resumeMs
      if (e.code !== 4001 && token && Date.now() < retryUntil) {
        update({ phase: 'offline', hint: 'Menghubungkan kembali ke server...' })
        retry = window.setTimeout(connect, 1000)
      } else {
        remember(null)
        update({ phase: 'expired', hint: e.code === 4001 ? 'Room kedaluwarsa.' : 'Koneksi gagal. Periksa server.' })
      }
    }
  }
  const watchdog = window.setInterval(() => {
    if (state.phase === 'driving' && performance.now() - lastInput > 1000) pause('watchdog')
  }, 100)
  const ping = window.setInterval(() => {
    if (!paired) return
    pingAt = Math.floor(performance.now())
    event({type:'ping',tSendMs:pingAt})
  },1000)
  change(state)
  connect()
  return {
    pause,
    pose({ x, z, yaw, kmh, trackId, carId }: Pick<SelectedPose, 'x' | 'z' | 'yaw' | 'trackId' | 'carId'> & { readonly kmh: number }) {
      if (!paired) return
      const now = performance.now()
      if (now < nextPoseAt) return
      nextPoseAt = now - nextPoseAt >= 100 ? now + 100 : nextPoseAt + 100
      const data: SelectedPose = { type: 'pose', seq: poseSeq, x, z, yaw, speed: kmh,
        ...(trackId === undefined ? {} : { trackId }), ...(carId === undefined ? {} : { carId }) }
      poseSeq = (poseSeq + 1) & 65535
      event(data)
    },
    haptic(pattern:string,intensity:number) { if (paired) event({type:'haptic',pattern,intensity}) },
    raceState(status:'COUNTDOWN'|'RACING'|'PAUSED'|'FINISHED',lap:number,time:number,countdown?:number) {
      if (!paired) return false
      event({type:'game_state',state:status,lap,raceTimeMs:Math.round(time*1000),countdown})
      if (status === 'FINISHED' && state.phase === 'driving') {
        frame = null
        update({phase:'finished'})
      }
      return true
    },
    resume() {
      if (state.phase !== 'paused' && state.phase !== 'finished') return
      event({ type: 'resume' })
      drive()
    },
    approve(approved: boolean) {
      if (state.phase !== 'approval') return
      clearTimeout(pendingTimer)
      send({ type: 'join:approval_response', attemptId: approval, approved })
      update({ phase: 'waiting', hint: approved ? 'Menghubungkan HP...' : 'Permintaan ditolak. Menunggu HP...' })
    },
    read() { return state.phase === 'driving' && performance.now() - lastInput <= 250 ? frame : null },
    close() {
      closed = true
      clearInterval(ping)
      clearInterval(watchdog)
      clearTimeout(retry)
      disconnect()
      remember(null)
      socket.close()
    }
  }
}
