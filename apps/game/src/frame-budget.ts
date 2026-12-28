const windowMs = 1000
const stallMs = 250
const lowFps = 50
const recoveryFps = 57
const lowWindows = 2
const recoveryWindows = 3
const minPercent = 60
const fullPercent = 100
const stepPercent = 10

export function frameBudget() {
  let percent = fullPercent
  let fps = 0
  let previous: number | undefined
  let windowStart = 0
  let intervals = 0
  let streak = 0
  let previousStall = false

  function restart(now: number | undefined) {
    previous = now
    windowStart = now ?? 0
    intervals = 0
    streak = 0
    previousStall = false
  }

  return {
    get scale() { return percent / fullPercent },
    get fps() { return fps },
    reset() {
      percent = fullPercent
      fps = 0
      restart(undefined)
    },
    frame(now: number, hidden: boolean): boolean {
      if (hidden) {
        restart(undefined)
        return false
      }
      if (previous === undefined || now < previous) {
        restart(now)
        return false
      }
      if (now === previous) return false
      const stalled = now - previous >= stallMs
      if (stalled && !previousStall) {
        restart(now)
        previousStall = true
        return false
      }
      previousStall = stalled
      previous = now
      intervals++
      const elapsed = now - windowStart
      if (elapsed < windowMs) return false

      fps = intervals * 1000 / elapsed
      intervals = 0
      windowStart = now

      if (fps < lowFps && percent > minPercent) {
        streak = Math.min(0, streak) - 1
        if (streak > -lowWindows) return false
        percent -= stepPercent
      } else if (fps > recoveryFps && percent < fullPercent) {
        streak = Math.max(0, streak) + 1
        if (streak < recoveryWindows) return false
        percent += stepPercent
      } else {
        streak = 0
        return false
      }
      streak = 0
      return true
    }
  }
}
