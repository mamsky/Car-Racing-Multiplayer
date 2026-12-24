import type { Display } from './engine.ts'

type DriverId = 1 | 2 | 3 | 4
type Driver = { readonly id: DriverId; readonly name: string }
export type LiveDriver = Driver & Readonly<Display>
type RoomBase = { readonly code: string; readonly you: DriverId }
type Lobby = RoomBase & { readonly type: 'lobby'; readonly players: readonly Driver[] }
export type LiveRace = RoomBase & { readonly type: 'race'; readonly players: readonly LiveDriver[] }
export type Room = Lobby | LiveRace
type Message = Room | { readonly type: 'error'; readonly reason: string }

function id(value: unknown): value is DriverId {
  return value === 1 || value === 2 || value === 3 || value === 4
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function driver(value: unknown): value is Record<string, unknown> & Driver {
  return object(value) && id(value['id']) && typeof value['name'] === 'string'
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function liveDriver(value: Driver & Record<string, unknown>): value is LiveDriver & Record<string, unknown> {
  const { lap, laps, time, finished, count, kmh, nitro, steer, x, z, yaw, passed, delta, record, notice } = value
  return finite(lap) && Array.isArray(laps) && laps.length <= 3 && laps.every(finite) && finite(time)
    && typeof finished === 'boolean' && finite(count) && finite(kmh) && finite(nitro) && finite(steer)
    && finite(x) && finite(z) && finite(yaw) && finite(passed) && (delta === null || finite(delta))
    && typeof record === 'boolean' && typeof notice === 'string'
}

export function readRoom(text: string): Message | null {
  let value: unknown
  try { value = JSON.parse(text) }
  catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
  if (!object(value)) return null
  const { type, reason, code, you, players } = value
  if (type === 'error') return typeof reason === 'string' ? { type, reason } : null
  if (typeof code !== 'string' || !/^\d{6}$/.test(code) || !id(you) || !Array.isArray(players)
    || players.length > 4 || !players.every(driver)) return null
  const ids = new Set(players.map(player => player.id))
  if (ids.size !== players.length || !ids.has(you)) return null
  if (type === 'lobby') return { type, code, you, players }
  if (type === 'race' && players.every(liveDriver)) return { type, code, you, players }
  return null
}
