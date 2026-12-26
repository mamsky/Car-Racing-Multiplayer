import type { Display } from './engine.ts'
import { defaultTrackId, isTrackId, readRaceSelection, type RacePlayerId, type RaceSelection } from '../../../packages/protocol/src/race.ts'

type Driver = RaceSelection & { readonly id: RacePlayerId; readonly name: string }
export type LiveDriver = Driver & Readonly<Display> & {
  readonly ack: number | null
  readonly vx: number
  readonly vz: number
  readonly revision: number
}
type RoomBase = { readonly code: string; readonly you: RacePlayerId; readonly trackId: number }
export type Lobby = RoomBase & { readonly type: 'lobby'; readonly players: readonly Driver[] }
export type LiveRace = RoomBase & { readonly type: 'race'; readonly tick: number; readonly players: readonly LiveDriver[] }
export type Room = Lobby | LiveRace
type Message = Room | { readonly type: 'error'; readonly reason: string } | { readonly type: 'pong'; readonly id: number }

export function readInviteCode(search: string): string | null {
  const [code, duplicate] = new URLSearchParams(search).getAll('join')
  return duplicate === undefined && code?.length === 6 && /^\d{6}$/.test(code) ? code : null
}

export function inviteLink(origin: string, code: string): string {
  const url = new URL('/', origin)
  url.searchParams.set('join', code)
  return url.href
}

function id(value: unknown): value is RacePlayerId {
  return value === 1 || value === 2 || value === 3 || value === 4
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function uint(value: unknown, max: number): value is number {
  return finite(value) && Number.isInteger(value) && value >= 0 && value <= max
}

function liveDriver(driver: Driver, value: Record<string, unknown>): LiveDriver | null {
  const { lap, laps, time, finished, count, kmh, nitro, steer, x, z, yaw, passed, delta, record, notice,
    ack = null, vx = 0, vz = 0, revision = 0 } = value
  return finite(lap) && Array.isArray(laps) && laps.length <= 3 && laps.every(finite) && finite(time)
    && typeof finished === 'boolean' && finite(count) && finite(kmh) && finite(nitro) && finite(steer)
    && finite(x) && finite(z) && finite(yaw) && finite(passed) && (delta === null || finite(delta))
    && typeof record === 'boolean' && typeof notice === 'string'
    && (ack === null || uint(ack, 65535)) && finite(vx) && finite(vz) && uint(revision, 0xffffffff)
    ? { ...driver, lap, laps, time, finished, count, kmh, nitro, steer, x, z, yaw, passed, delta, record, notice,
      ack, vx, vz, revision }
    : null
}

export function readRoom(text: string, legacyTick = 0): Message | null {
  let value: unknown
  try { value = JSON.parse(text) }
  catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
  if (!object(value)) return null
  const { type, reason, code, you, players, trackId = defaultTrackId, tick = legacyTick } = value
  if (type === 'error') return typeof reason === 'string' ? { type, reason } : null
  if (type === 'pong') return uint(value['id'], Number.MAX_SAFE_INTEGER) ? { type, id: value['id'] } : null
  if (type !== 'lobby' && type !== 'race') return null
  if (typeof code !== 'string' || !/^\d{6}$/.test(code) || !id(you) || !isTrackId(trackId)
    || !Array.isArray(players) || players.length > 4) return null
  const ids = new Set<RacePlayerId>()
  const drivers: Driver[] = [], live: LiveDriver[] = []
  for (const player of players) {
    if (!object(player)) return null
    const { id: playerId, name, carId, color } = player
    if (!id(playerId) || typeof name !== 'string' || ids.has(playerId)) return null
    const selection = readRaceSelection({ carId, color }, playerId)
    if (!selection) return null
    const driver = { id: playerId, name, ...selection }
    ids.add(playerId)
    if (type === 'lobby') drivers.push(driver)
    else {
      const state = liveDriver(driver, player)
      if (!state) return null
      live.push(state)
    }
  }
  if (!ids.has(you)) return null
  if (type === 'lobby') return { type, code, you, trackId, players: drivers }
  return uint(tick, 0xffffffff) ? { type, code, you, trackId, tick, players: live } : null
}
