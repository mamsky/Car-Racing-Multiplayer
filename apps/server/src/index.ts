import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { isIPv4 } from 'node:net'
import { createServer as createSecureServer } from 'node:https'
import { resolve } from 'node:path'
import express from 'express'
import { WebSocketServer } from 'ws'
import { maxBytes } from '@tiltracer/config'
import { attachRooms } from './rooms.ts'
import { attachRaces } from './races.ts'
import { initPhysics } from '../../game/src/physics.ts'

const { TLS_CERT, TLS_KEY, PUBLIC_ORIGIN, TUNNEL_PORT, LAN_IP, CONTAINER_LAN } = process.env
const local = 'http://127.0.0.1:8443'
const isLanIp = (ip: string): boolean => isIPv4(ip) &&
  (ip.startsWith('10.') || ip.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip))
const lan = LAN_IP !== undefined && isLanIp(LAN_IP) ? `http://${LAN_IP}:8444` : null
const url = new URL(lan ?? PUBLIC_ORIGIN ?? local)
const tls = TLS_CERT && TLS_KEY ? { cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) } : null
if (TUNNEL_PORT !== undefined) {
  if (LAN_IP !== undefined || !/^[1-9]\d{0,4}$/.test(TUNNEL_PORT) || Number(TUNNEL_PORT) > 65535 ||
      Boolean(TLS_CERT) !== Boolean(TLS_KEY) || url.protocol !== 'https:' || PUBLIC_ORIGIN !== url.origin) {
    throw new TypeError('Tunnel: gunakan TUNNEL_PORT 1-65535 dengan PUBLIC_ORIGIN=https://domain tanpa path, opsional TLS_CERT+TLS_KEY')
  }
} else if (LAN_IP !== undefined) {
  if (lan === null || TLS_CERT !== undefined || TLS_KEY !== undefined || PUBLIC_ORIGIN !== undefined) {
    throw new TypeError('LAN_IP memerlukan IPv4 privat (RFC1918) tanpa TLS_CERT, TLS_KEY, PUBLIC_ORIGIN atau TUNNEL_PORT')
  }
} else if (tls ? url.protocol !== 'https:' : TLS_CERT || TLS_KEY || url.origin !== local) {
  throw new TypeError('LAN memerlukan TLS_CERT, TLS_KEY dan PUBLIC_ORIGIN=https://IP:8443')
}
const app = express()
app.disable('x-powered-by')
app.use((req, res, next) => {
  const scripts = req.path === '/' || req.path === '/index.html' ? "script-src 'self' 'wasm-unsafe-eval'; " : ''
  res.set({
    'Content-Security-Policy': `default-src 'self'; ${scripts}connect-src 'self' ${url.origin.replace(/^http/, 'ws')}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY'
  })
  next()
})
const dist = resolve(import.meta.dirname, '../../controller/dist')
app.get(['/controller','/c'], (_req, res) => res.sendFile(resolve(dist, 'index.html')))
app.use('/c', express.static(dist))
app.use(express.static(resolve(import.meta.dirname, '../../game/dist')))
app.get('/favicon.ico', (_req, res) => res.sendStatus(204))
const server = tls ? createSecureServer(tls, app) : createServer(app)
await initPhysics()
const options = { noServer: true, maxPayload: maxBytes, perMessageDeflate: false }
const pairing = new WebSocketServer(options)
const races = new WebSocketServer(options)
attachRooms(pairing, url.origin)
attachRaces(races)
server.on('upgrade', (req, socket, head) => {
  const ws = req.url === '/ws' ? pairing : req.url === '/race' ? races : null
  if (!ws || req.headers.origin !== url.origin || req.headers.host !== url.host || ws.clients.size >= 1024) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    return
  }
  ws.handleUpgrade(req, socket, head, client => ws.emit('connection', client, req))
})
const port = Number(TUNNEL_PORT ?? (url.port || 443))
if (CONTAINER_LAN === '1' && !lan) throw new TypeError('Container memerlukan LAN_IP privat milik host Docker')
if (tls && url.port === '') throw new TypeError('TLS_CERT/TLS_KEY memerlukan port eksplisit pada PUBLIC_ORIGIN, misalnya https://domain:443')
const bind = tls || CONTAINER_LAN === '1' ? '0.0.0.0' : lan ? LAN_IP : '127.0.0.1'
server.listen(port, bind, () => console.log(`Game & multiplayer: ${url.origin}/\nSetir solo: ${url.origin}/controller`))
