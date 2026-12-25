import type { Input } from './physics.ts'

export type Control = 'left' | 'right' | 'gas' | 'brake' | 'nitro' | 'drift' | 'reset'

const bindings = new Map<string, Control>([
  ['KeyA', 'left'], ['ArrowLeft', 'left'], ['KeyD', 'right'], ['ArrowRight', 'right'],
  ['KeyW', 'gas'], ['ArrowUp', 'gas'], ['KeyS', 'brake'], ['ArrowDown', 'brake'],
  ['ShiftLeft', 'nitro'], ['ShiftRight', 'nitro'], ['Space', 'drift'], ['KeyR', 'reset'],
])

export function lanInput(active: () => boolean, send: (input: Input) => void) {
  const keys = new Map<string, Control>()
  const pointers = new Map<number, Control>()
  let resetPending = false
  const events = new AbortController()
  const options = { signal: events.signal }
  const period = 1000 / 60
  let due = performance.now() + period
  let timer = window.setTimeout(tick, Math.ceil(period))

  function tick() {
    const now = performance.now()
    if (now >= due) {
      due += (Math.floor((now - due) / period) + 1) * period
      if (active()) transmit()
    }
    if (!events.signal.aborted) timer = window.setTimeout(tick, Math.ceil(due - performance.now()))
  }

  const transmit = () => {
    const held = new Set([...keys.values(), ...pointers.values()])
    const on = (control: Control) => Number(held.has(control))
    send({ steer: on('right') - on('left'), throttle: on('gas') * 255, brake: on('brake') * 255,
      buttons: on('nitro') | on('drift') << 1 | Number(resetPending || held.has('reset')) << 2 })
    resetPending = false
  }
  const clear = () => {
    keys.clear()
    pointers.clear()
    resetPending = false
    if (active()) transmit()
  }
  window.addEventListener('keydown', event => {
    if (!active() || event.altKey || event.ctrlKey || event.metaKey) return
    if (event.code === 'Space' && event.target instanceof HTMLButtonElement) return
    const control = bindings.get(event.code)
    if (!control) return
    event.preventDefault()
    if (event.repeat || keys.has(event.code)) return
    keys.set(event.code, control)
    if (control === 'reset') resetPending = true
    transmit()
  }, options)
  window.addEventListener('keyup', event => { if (keys.delete(event.code) && active()) transmit() }, options)
  window.addEventListener('blur', clear, options)
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear() }, options)
  return {
    hold(pointer: number, control: Control) {
      if (events.signal.aborted || !active() || pointers.get(pointer) === control) return
      pointers.set(pointer, control)
      if (control === 'reset') resetPending = true
      transmit()
    },
    release(pointer: number) { if (pointers.delete(pointer) && active()) transmit() },
    close() {
      if (events.signal.aborted) return
      events.abort()
      window.clearTimeout(timer)
      clear()
    },
  }
}
