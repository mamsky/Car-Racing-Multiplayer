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
    if (event.repeat) return
    keys.set(event.code, control)
    if (control === 'reset') resetPending = true
  }, options)
  window.addEventListener('keyup', event => keys.delete(event.code), options)
  window.addEventListener('blur', clear, options)
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear() }, options)
  const timer = window.setInterval(() => { if (active()) transmit() }, 1000 / 30)
  return {
    hold(pointer: number, control: Control) {
      if (!active()) return
      pointers.set(pointer, control)
      if (control === 'reset') resetPending = true
    },
    release(pointer: number) { pointers.delete(pointer) },
    close() {
      clear()
      window.clearInterval(timer)
      events.abort()
    },
  }
}
