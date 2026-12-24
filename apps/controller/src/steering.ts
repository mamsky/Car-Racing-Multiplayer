import { defaults } from '@tiltracer/config'

export function roll(beta: number | null, gamma: number | null) {
  if (beta === null || gamma === null || !Number.isFinite(beta) || !Number.isFinite(gamma)) return null
  const b = beta * Math.PI / 180, g = gamma * Math.PI / 180
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b)
  return Math.hypot(x, y) < 0.3 ? null : Math.atan2(y, x)
}

export function steering(angle: number, neutral: number, settings = defaults) {
  const d = angle - neutral
  const degrees = Math.atan2(Math.sin(d), Math.cos(d)) * 180 / Math.PI
  const { maxSteerDeg, deadzoneDeg, expo } = settings
  // Wrapping across +/- pi can shift a boundary by several floating-point units.
  const angleDeg = Math.abs(degrees)
  if (angleDeg <= deadzoneDeg + 1e-10) return 0
  if (angleDeg >= maxSteerDeg - 1e-10) return Math.sign(degrees)
  return Math.sign(degrees) * ((angleDeg - deadzoneDeg) / (maxSteerDeg - deadzoneDeg)) ** expo
}

export function oneEuro() {
  let last = performance.now(), previous = 0, velocity = 0, output = 0
  return (value: number) => {
    const now = performance.now()
    if (value === 0) {
      previous = velocity = output = 0
      last = now
      return 0
    }
    const dt = Math.max(0.001, (now - last) / 1000)
    const alpha = (hz: number) => 1 / (1 + 1 / (2 * Math.PI * hz * dt))
    velocity += alpha(1) * ((value - previous) / dt - velocity)
    output += alpha(1.5 + 3 * Math.abs(velocity)) * (value - output)
    previous = value
    last = now
    return output
  }
}
