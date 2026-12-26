export const speedMax = 420
export const rpmMax = 9000

export function dialAngle(value: number, max: number) {
  return Math.max(0, Math.min(1, value / max)) * 270 - 135
}

export function estimateRpm(kmh: number) {
  return Math.min(rpmMax, 900 + Math.max(0, kmh) * 30)
}
