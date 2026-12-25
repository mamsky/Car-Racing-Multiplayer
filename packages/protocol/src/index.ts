export { decodeRace, encodeRace, type RacePlayer } from './race.ts'

export type Role = 'desktop' | 'controller'
export type Failure = 'FULL' | 'NOT_FOUND' | 'RATE_LIMITED' | 'EXPIRED'
export type Join = { code: string } | { token: string } | { resumeToken: string }
export type Signal = { type: 'signal'; to: Role } & (
  { sdp: string; sdpType: 'offer' | 'answer' } | { candidate: string | null }
)
export type Relay = { type: 'relay'; to: Role; payloadEncoding: 'base64' | 'json'; payload: string }
export type PoseEvent = {
  readonly type: 'pose'
  readonly seq: number
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly speed: number
}
export type Request =
  | { type: 'host:create'; version: 1; hostToken?: string }
  | ({ type: 'ctrl:join'; version: 1 } & Join)
  | { type: 'join:approval_response'; approved: boolean; attemptId: string }
  | Relay | Signal
export type Response =
  | { type: 'room:created'; code: string; joinUrl: string; token: string; hostToken: string; expiresAt: number }
  | { type: 'join:approval_request'; code: string; attemptId: string; requestedAt: number }
  | { type: 'join:ok'; resumeToken: string }
  | { type: 'join:error'; reason: Failure }
  | { type: 'peer:left' | 'peer:rejoined'; role: Role }
  | Relay | Signal

export interface Frame {
  seq: number
  tPhoneMs: number
  steer: number
  throttle: number
  brake: number
  buttons: number
}

export function newer(seq: number, last: number | undefined) {
  if (last === undefined) return true
  const delta = (seq - last) & 65535
  return delta > 0 && delta < 32768
}

const pedal = (n: number) => Math.max(0, Math.min(255, Math.round(n)))

// Signed unit steering, byte pedals and a three-bit button mask.
export function encode(f: Frame, view = new DataView(new ArrayBuffer(12))) {
  const brake = pedal(f.brake)
  view.setUint8(0, 1)
  view.setUint8(1, f.buttons & 7)
  view.setUint16(2, f.seq, true)
  view.setUint32(4, f.tPhoneMs, true)
  view.setInt16(8, Math.round(Math.max(-1, Math.min(1, f.steer)) * 32767), true)
  view.setUint8(10, brake ? 0 : pedal(f.throttle))
  view.setUint8(11, brake)
  return view.buffer
}

export function decode(buffer: ArrayBuffer): Frame | null {
  if (buffer.byteLength !== 12) return null
  const v = new DataView(buffer)
  const steer = v.getInt16(8, true)
  if (v.getUint8(0) !== 1 || v.getUint8(1) > 7 || steer === -32768) return null
  return {
    buttons: v.getUint8(1), seq: v.getUint16(2, true), tPhoneMs: v.getUint32(4, true),
    steer: steer / 32767, throttle: v.getUint8(11) ? 0 : v.getUint8(10), brake: v.getUint8(11)
  }
}

export function parse(text: string): unknown {
  try { return JSON.parse(text) }
  catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

export function message(value: unknown): value is Record<string, unknown> & {type: string} {
  return typeof value === 'object' && value !== null && 'type' in value && typeof value.type === 'string'
}
