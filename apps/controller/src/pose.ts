export type Pose = {
  readonly x: number
  readonly z: number
  readonly yaw: number
  readonly speed: number
  readonly trackId?: number
  readonly carId?: number
}

type Sample = Pose & { readonly seq: number; readonly time: number }
const frameMs = 100
const staleMs = 500
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const selectionId = (value: unknown): value is number => finite(value) && Number.isInteger(value) && value >= 0 && value <= 5

export function poseStream() {
  const samples: Sample[] = []
  function push(data: Readonly<Record<string, unknown>>, time: number) {
    const { type, seq, x, z, yaw, speed, trackId, carId } = data
    if (type !== 'pose' || !finite(seq) || !Number.isInteger(seq) || seq < 0 || seq > 65535 ||
      !finite(x) || !finite(z) || !finite(yaw) || !finite(speed) || speed < 0 ||
      (trackId !== undefined && !selectionId(trackId)) || (carId !== undefined && !selectionId(carId))) return
    const last = samples.at(-1)
    if (last) {
      const ahead = (seq - last.seq) & 65535
      if (!ahead || ahead >= 32768) return
      const gap = time - last.time
      if (trackId !== last.trackId || carId !== last.carId || gap >= staleMs ||
        Math.hypot(x - last.x, z - last.z) > 4 + gap * .1) samples.length = 0
    }
    samples.push({ seq, time, x, z, yaw: yaw % (2 * Math.PI), speed,
      ...(trackId === undefined ? {} : { trackId }), ...(carId === undefined ? {} : { carId }) })
    if (samples.length > 8) samples.shift()
  }

  function sample(now: number): Pose | undefined {
    const last = samples.at(-1)
    if (!last || now - last.time >= staleMs) return
    const target = now - frameMs
    const toIndex = samples.findIndex(entry => entry.time > target)
    if (toIndex < 0) return last
    const to = samples[toIndex], from = samples[toIndex - 1]
    if (!to || !from) return to
    const ratio = (target - from.time) / (to.time - from.time)
    const turn = to.yaw - from.yaw
    const blend = (start: number, end: number) => start * (1 - ratio) + end * ratio
    return {
      x: blend(from.x, to.x), z: blend(from.z, to.z), speed: blend(from.speed, to.speed),
      yaw: from.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * ratio,
      ...(to.trackId === undefined ? {} : { trackId: to.trackId }),
      ...(to.carId === undefined ? {} : { carId: to.carId })
    }
  }

  return { push, sample, reset: () => { samples.length = 0 } }
}
