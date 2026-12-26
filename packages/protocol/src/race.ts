export type RacePlayerId = 1 | 2 | 3 | 4
export type RaceSelection = { readonly carId: number; readonly color: number }

export const defaultTrackId = 0
const defaultColors = { 1: 0xff541e, 2: 0x59c9ff, 3: 0xc0ff52, 4: 0xff9485 } as const

export function isTrackId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 5
}

export function readRaceSelection(value: { readonly carId?: unknown; readonly color?: unknown },
  playerId: RacePlayerId): RaceSelection | null {
  const { carId = 0, color = defaultColors[playerId] } = value
  return typeof carId === 'number' && Number.isInteger(carId) && carId >= 0 && carId <= 5
    && typeof color === 'number' && Number.isInteger(color) && color >= 0 && color <= 0xffffff
    ? { carId, color } : null
}

export type RacePlayer = {
  readonly id: RacePlayerId
  readonly ack: number | null
  readonly vx: number
  readonly vz: number
  readonly revision: number
  readonly lap: number
  readonly time: number
  readonly laps: number[]
  readonly finished: boolean
  readonly count: number
  readonly kmh: number
  readonly nitro: number
  readonly steer: number
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly passed: number
  readonly notice: string
}

export type RacePacket = { readonly tick: number; readonly players: RacePlayer[] }
const headerBytes = 8
const carBytes = 40
const magic = 0x5452
const version = 1
const hasAck = 0x80
const notices = [
  '', 'Drift', 'Nitro', 'Benturan', 'Kembali ke checkpoint',
  'Reset dalam 1 dtk', 'Reset dalam 2 dtk', 'Reset dalam 3 dtk',
  'Lap 1 selesai', 'Lap 2 selesai', 'Lap 3 selesai'
]

export function encodeRace({ tick, players }: RacePacket): ArrayBuffer {
  const bytes = players.reduce((size, car) => size + carBytes + 4 * car.laps.length, headerBytes)
  const view = new DataView(new ArrayBuffer(bytes))
  view.setUint16(0, magic)
  view.setUint8(2, version)
  view.setUint8(3, players.length)
  view.setUint32(4, tick, true)
  let offset = headerBytes
  for (const car of players) {
    view.setUint8(offset, car.id)
    view.setUint8(offset + 1, notices.indexOf(car.notice) | (car.ack === null ? 0 : hasAck))
    view.setUint16(offset + 2, car.ack ?? 0, true)
    view.setUint32(offset + 4, car.revision, true)
    view.setUint32(offset + 8, Math.round(car.time * 60), true)
    view.setFloat32(offset + 12, car.x, true)
    view.setFloat32(offset + 16, car.z, true)
    view.setFloat32(offset + 20, car.yaw, true)
    view.setFloat32(offset + 24, car.vx, true)
    view.setFloat32(offset + 28, car.vz, true)
    view.setUint16(offset + 32, car.kmh, true)
    view.setUint16(offset + 34, Math.round(car.nitro * 65535), true)
    view.setInt16(offset + 36, Math.round(car.steer * 32767), true)
    view.setUint8(offset + 38, car.passed)
    view.setInt8(offset + 39, car.count)
    offset += carBytes
    for (const lap of car.laps) {
      view.setUint32(offset, Math.round(lap * 60), true)
      offset += 4
    }
  }
  return view.buffer
}

export function decodeRace(buffer: ArrayBuffer): RacePacket | null {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < headerBytes) return null
  const view = new DataView(buffer)
  const size = view.getUint8(3)
  if (view.getUint16(0) !== magic || view.getUint8(2) !== version || size < 1 || size > 4) return null
  const tick = view.getUint32(4, true)
  const players: RacePlayer[] = []
  let offset = headerBytes
  for (let index = 0; index < size; index++) {
    if (offset + carBytes > buffer.byteLength) return null
    const id = view.getUint8(offset)
    if ((id !== 1 && id !== 2 && id !== 3 && id !== 4) || players.some(car => car.id === id)) return null
    const flags = view.getUint8(offset + 1)
    const notice = notices[flags & ~hasAck]
    const seq = view.getUint16(offset + 2, true)
    if (notice === undefined || (!(flags & hasAck) && seq !== 0)) return null
    const ack = flags & hasAck ? seq : null
    const revision = view.getUint32(offset + 4, true)
    const elapsed = view.getUint32(offset + 8, true)
    const x = view.getFloat32(offset + 12, true)
    const z = view.getFloat32(offset + 16, true)
    const yaw = view.getFloat32(offset + 20, true)
    const vx = view.getFloat32(offset + 24, true)
    const vz = view.getFloat32(offset + 28, true)
    const kmh = view.getUint16(offset + 32, true)
    const nitro = view.getUint16(offset + 34, true) / 65535
    const steer = view.getInt16(offset + 36, true) / 32767
    const passed = view.getUint8(offset + 38)
    const count = view.getInt8(offset + 39)
    if (![x, z, yaw, vx, vz].every(Number.isFinite) || steer < -1 || passed > 48 ||
        count < -1 || count > 3 || elapsed > tick || (count > 0 && elapsed !== 0)) return null
    offset += carBytes
    const completed = Math.floor(passed / 16)
    if (offset + 4 * completed > buffer.byteLength) return null
    const laps: number[] = []
    let total = 0
    for (let lap = 0; lap < completed; lap++) {
      const duration = view.getUint32(offset, true)
      total += duration
      if (!duration || total > elapsed) return null
      laps.push(duration / 60)
      offset += 4
    }
    const finished = completed === 3
    if (finished && total !== elapsed) return null
    players.push({ id, ack, vx, vz, revision, lap: Math.min(3, completed + 1), time: elapsed / 60,
      laps, finished, count, kmh, nitro, steer, x, z, yaw, passed, notice })
  }
  return offset === buffer.byteLength ? { tick, players } : null
}
