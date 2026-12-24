import { createInterface } from 'node:readline'
import { WebSocket } from 'ws'
import { decode, message, newer, parse, type Request } from '@tiltracer/protocol'

const origin = new URL(process.env.PUBLIC_ORIGIN ?? 'http://127.0.0.1:8443').origin
const ws = new WebSocket(origin.replace(/^http/, 'ws') + '/ws', { origin, handshakeTimeout: 5000 })
const input = createInterface({ input: process.stdin })
const send = (data: Request) => ws.send(JSON.stringify(data))
let attempt: string | undefined, seq: number | undefined
let last = 0, printed = 0, neutral = true, paused = true
input.on('line', line => {
  if (attempt && /^[yn]$/i.test(line.trim())) {
    send({ type: 'join:approval_response', attemptId: attempt, approved: line.trim().toLowerCase() === 'y' })
    attempt = undefined
  }
})
ws.on('open', () => send({ type: 'host:create', version: 1 }))
ws.on('message', raw => {
  const data = parse(raw.toString())
  if (!message(data)) return
  switch (data.type) {
    case 'room:created': console.log(`Kode: ${data.code}\n${data.joinUrl}`); break
    case 'join:approval_request':
      if (typeof data.attemptId === 'string') attempt = data.attemptId
      console.log('Izinkan HP masuk? [y/n]')
      break
    case 'peer:left': console.log('HP terputus'); break
    case 'peer:rejoined': console.log('HP tersambung kembali'); break
    case 'join:error': console.error(data.reason); break
    case 'relay': {
      if (typeof data.payload !== 'string') return
      if (data.payloadEncoding === 'json') {
        const e = parse(data.payload)
        if (!message(e)) return
        if (e.type === 'ping') {
          const now = Math.floor(performance.now())
          send({ type: 'relay', to: 'controller', payloadEncoding: 'json', payload: JSON.stringify({ type: 'pong', tSendMs: e.tSendMs, tRecvMs: now, tRespondMs: now }) })
        } else console.log(e)
        return
      }
      const f = decode(Uint8Array.from(Buffer.from(data.payload, 'base64')).buffer)
      if (!f || !newer(f.seq, seq)) return
      seq = f.seq
      last = performance.now()
      neutral = paused = false
      if (last - printed >= 100) {
        printed = last
        console.log(`seq=${seq} setir=${f.steer.toFixed(2)} gas=${f.throttle} rem=${f.brake} tombol=${f.buttons}`)
      }
    }
  }
})
const watchdog = setInterval(() => {
  const age = performance.now() - last
  if (!neutral && age >= 250) { neutral = true; console.log('Netral: setir=0 gas=0 rem=0 tombol=0') }
  if (!paused && age >= 1000) { paused = true; console.log('Jeda: input terhenti') }
}, 25)
ws.on('error', err => { console.error(err.message); process.exitCode = 1 })
ws.on('close', code => { clearInterval(watchdog); input.close(); console.log(`Room ditutup (${code})`) })
