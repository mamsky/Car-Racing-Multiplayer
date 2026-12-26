import { defaults, inputHz } from '@tiltracer/config'
import { encode } from '@tiltracer/protocol'
import { cockpit, fullscreen } from './cockpit.ts'
import { session } from './session.ts'
import { oneEuro, roll, steering } from './steering.ts'

function el<T extends HTMLElement = HTMLElement>(id: string) {
  const node = document.querySelector<T>(`#${id}`)
  if (!node) throw new ReferenceError(id)
  return node
}
const pad = el('pad'), hint = el('hint'), status = el('status')
const slider = el<HTMLInputElement>('steer'), code = el<HTMLInputElement>('code')
const submit = el<HTMLButtonElement>('submit'), neutral = el<HTMLButtonElement>('neutral')
const sensor = el<HTMLButtonElement>('sensor'), center = el<HTMLButtonElement>('center')
const guide = el<HTMLDialogElement>('guide'), steerZone = el('steer-zone')
const settings = { ...defaults }
const view = new DataView(new ArrayBuffer(12))
const held = new Map<number, string>()
let mode: 'gyro' | 'touch' | undefined, active = false, ready = false, paired = false
let raw: number | null = null, zero = 0, steer = 0, seq = 0, filter = oneEuro()
const viewPanel = cockpit(pad)
let steerPointer: number | undefined
let steerOrigin = 0
const portrait = matchMedia('(orientation: portrait)')
let sensorTimer = 0, permissionAttempt = 0, resuming = false
let lock: WakeLockSentinel | undefined
let lastPulse = -Infinity, flash = 0
const patterns = new Map([['collision_light',[30]],['collision_hard',[80,40,80]],['go',[150]],['nitro',[20]]])
function pulse(name:unknown) {
  const pattern = typeof name === 'string' && patterns.get(name)
  const now = performance.now()
  if (!pattern || !active || document.hidden || now-lastPulse<150) return
  lastPulse = now
  if (!navigator.vibrate?.(pattern) && (name==='collision_light' || name==='collision_hard')) {
    pad.classList.add('impact')
    clearTimeout(flash)
    flash = window.setTimeout(()=>pad.classList.remove('impact'),180)
  }
}

function show(id: string, text = '') {
  for (const name of ['join', 'choice', 'calibration', 'paused', 'finished']) el(name).hidden = name !== id
  el('setup').hidden = id === 'pad'
  pad.hidden = id !== 'pad'
  if (id === 'pad') viewPanel.show()
  if (id === 'choice') sensor.disabled = !isSecureContext
  status.textContent = id === 'choice' && !isSecureContext
    ? 'Gyro memerlukan HTTPS tepercaya. Gunakan Setir Sentuh.' : text
  window.scrollTo(0, 0)
}
async function wake() {
  if (document.hidden || !paired || (lock && !lock.released)) return
  const power = el('power')
  if (!navigator.wakeLock) { power.textContent = 'Wake Lock tidak tersedia'; return }
  try {
    const current = await navigator.wakeLock.request('screen')
    if (!paired || document.hidden) return void current.release()
    lock = current
    power.textContent = 'Layar tetap aktif'
    current.onrelease = () => { if (current === lock) power.textContent = 'Wake Lock nonaktif' }
  } catch (err) {
    if (!(err instanceof DOMException)) throw err
    power.textContent = 'Wake Lock ditolak'
  }
}
function stopSensor() {
  permissionAttempt++
  clearTimeout(sensorTimer)
  sensorTimer = 0
  window.removeEventListener('deviceorientation', sample)
  raw = null
  sensor.disabled = false
}
function awaitSensor() {
  if (sensorTimer) return
  sensorTimer = window.setTimeout(() => {
    sensorTimer = 0
    if (!paired || (!active && el('calibration').hidden)) return
    stopSensor()
    pause('manual')
    mode = undefined
    show('choice', 'Tidak ada data sensor. Gunakan Setir Sentuh.')
  }, 1500)
}
function sample(e: DeviceOrientationEvent) {
  if (guide.open) return
  if (e.beta === null || e.gamma === null || !Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) {
    raw = null
    neutral.disabled = center.disabled = true
    slider.valueAsNumber = steer = filter(0)
    if (active || !el('calibration').hidden) {
      const target = active ? hint : el('angle')
      target.textContent = 'Menunggu data sensor...'
      awaitSensor()
    }
    return
  }
  clearTimeout(sensorTimer)
  sensorTimer = 0
  raw = roll(e.beta, e.gamma)
  neutral.disabled = center.disabled = raw === null
  const flat = 'HP terlalu datar. Tegakkan sedikit.'
  if (!active) {
    el('angle').textContent = raw === null ? flat : `Sudut: ${Math.round(raw * 180 / Math.PI)}°`
    return
  }
  hint.textContent = raw === null ? flat : ready ? '' : 'Tekan GAS untuk siap'
  if (raw !== null) {
    steer = filter(steering(raw, zero, settings))
    slider.valueAsNumber = Math.round(steer * 100)
  }
  // A stationary phone may stop emitting events. Only expire a held turn.
  if (steer !== 0) awaitSensor()
}
function calibrate() {
  if (raw === null) return
  clearTimeout(sensorTimer)
  sensorTimer = 0
  zero = raw
  filter = oneEuro()
  slider.valueAsNumber = steer = 0
  link.event({ type: 'calibrated', neutralRoll: zero })
}
function start(next: 'touch' | 'gyro') {
  if (!paired) return
  if (next === 'touch') stopSensor()
  mode = next
  active = true
  center.disabled = mode === 'gyro' && raw === null
  if (center.disabled) awaitSensor()
  slider.disabled = mode === 'gyro'
  pad.classList.toggle('touch', mode === 'touch')
  el('mode').textContent = mode === 'gyro' ? 'Sensor' : 'Setir sentuh'
  hint.textContent = ready ? '' : 'Tekan GAS untuk siap'
  link.event({ type: 'input_mode', mode })
  if (mode === 'gyro') link.event({ type: 'calibrated', neutralRoll: zero })
  if (resuming) link.event({ type: 'resume' })
  resuming = false
  show('pad')
  void wake()
}
function transmit(finalRelease = false) {
  const keys = new Set(held.values())
  link.frame(encode({ seq, tPhoneMs: performance.now(), steer,
    throttle: keys.has('gas') ? 255 : 0, brake: keys.has('brake') ? 255 : 0,
    buttons: Number(keys.has('nitro')) | Number(keys.has('handbrake')) << 1 | Number(keys.has('reset')) << 2
  }, view), finalRelease)
  seq = (seq + 1) & 65535
}
function release() {
  clearTimeout(sensorTimer)
  sensorTimer = 0
  held.clear()
  const pointer = steerPointer
  steerPointer = undefined
  if (pointer !== undefined && steerZone.hasPointerCapture(pointer)) steerZone.releasePointerCapture(pointer)
  for (const b of pad.querySelectorAll('.held')) b.classList.remove('held')
  slider.valueAsNumber = steer = 0
  filter = oneEuro()
}
function pause(reason: 'manual' | 'hidden' | 'remote') {
  if (!active) return
  active = false
  resuming = ready
  release()
  transmit(true)
  if (ready && reason !== 'remote') link.event({ type: 'pause', reason })
  show('paused')
}
const link = session({
  connected() {
    viewPanel.reset()
    paired = true
    link.event({ type: 'hello', version: 1, capabilities: {
      gyro: isSecureContext && 'DeviceOrientationEvent' in window, vibrate: 'vibrate' in navigator,
      pointerEvents: 'PointerEvent' in window, wakeLock: 'wakeLock' in navigator
    } })
    show(mode ? 'paused' : 'choice', 'Terhubung ke PC')
  },
  offline(reason, retry) {
    viewPanel.reset()
    paired = active = false
    release()
    void lock?.release()
    if (!retry) {
      mode = undefined
      el('race').textContent = ''
      ready = false
      Object.assign(settings, defaults)
      pad.classList.remove('swap')
    }
    if (mode !== 'gyro') stopSensor()
    resuming = ready
    submit.disabled = code.disabled = false
    show(retry ? 'waiting' : 'join', reason)
  },
  transport(name) { el('transport').textContent = name },
  event(data) {
    switch (data.type) {
      case 'pose': viewPanel.push(data, performance.now()); break
      case 'haptic': pulse(data.pattern); break
      case 'game_state':
        if (data.state === 'FINISHED' && typeof data.raceTimeMs === 'number') {
          active = false
          release()
          el('total').textContent = `Waktu total: ${(data.raceTimeMs/1000).toFixed(3)} detik`
          show('finished')
        } else if (data.state === 'COUNTDOWN' && typeof data.countdown === 'number') {
          if (!active && mode && !document.hidden && !el('finished').hidden) start(mode)
          el('race').textContent = String(data.countdown || 'GO!')
        } else if (data.state === 'RACING' && typeof data.lap === 'number') {
          el('race').textContent = `Lap ${data.lap}/3`
        }
        break
      case 'pong':
        if (typeof data.tSendMs === 'number') el('rtt').textContent = `${Math.max(0, Math.round(performance.now() - data.tSendMs))} ms`
        break
      case 'pause': pause('remote'); break
      case 'resume': if (mode && !el('paused').hidden && !document.hidden) { resuming = false; start(mode) }; break
      case 'config': {
        const { maxSteerDeg, deadzoneDeg, expo, leftHanded } = data
        if (typeof maxSteerDeg === 'number' && maxSteerDeg >= 25 && maxSteerDeg <= 60) settings.maxSteerDeg = maxSteerDeg
        if (typeof deadzoneDeg === 'number' && deadzoneDeg >= 0 && deadzoneDeg <= 8) settings.deadzoneDeg = deadzoneDeg
        if (typeof expo === 'number' && expo >= 1 && expo <= 2.5) settings.expo = expo
        if (typeof leftHanded === 'boolean') pad.classList.toggle('swap', leftHanded)
      }
    }
  }
})
el('join').onsubmit = e => {
  e.preventDefault()
  if (submit.disabled || !/^\d{4}$/.test(code.value)) return
  submit.disabled = code.disabled = true
  status.textContent = 'Menunggu persetujuan di PC...'
  link.join({ code: code.value })
}
const token = new URLSearchParams(location.hash.slice(1)).get('t')
if (token !== null) {
  history.replaceState(null, '', location.pathname)
  if (/^[a-f0-9]{32}$/.test(token)) {
    show('waiting', 'Menghubungkan ke PC...')
    link.join({ token })
  } else status.textContent = 'Tautan tidak valid. Gunakan kode room.'
}
sensor.onclick = async () => {
  const attempt = ++permissionAttempt
  sensor.disabled = true
  const denied = 'Aktifkan izin gerak di pengaturan situs atau pilih Setir Sentuh.'
  const unavailable = 'Tidak ada data sensor. Gunakan Setir Sentuh.'
  const orientation: (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> }) | undefined = window.DeviceOrientationEvent
  if (!orientation || !isSecureContext) { status.textContent = unavailable; return }
  try {
    const permission = orientation.requestPermission ? await orientation.requestPermission() : 'granted'
    if (attempt !== permissionAttempt) return
    if (permission !== 'granted') { status.textContent = denied; sensor.disabled = false; return }
  } catch (err) {
    if (!(err instanceof Error)) throw err
    if (attempt === permissionAttempt) { status.textContent = denied; sensor.disabled = false }
    return
  }
  void wake()
  show('calibration')
  neutral.disabled = true
  el('angle').textContent = 'Membaca sensor...'
  window.addEventListener('deviceorientation', sample)
  awaitSensor()
}
el('touch').onclick = el('alternative').onclick = () => { start('touch'); if (active) void fullscreen() }
neutral.onclick = () => { if (raw !== null) { zero = raw; start('gyro'); if (active) void fullscreen() } }
center.onclick = () => { if (mode === 'gyro') calibrate(); else slider.valueAsNumber = steer = 0 }
el('pause').onclick = () => pause('manual')
el('guide-open').onclick = () => {
  release()
  if (active) transmit(true)
  guide.showModal()
}
el('resume').onclick = () => { if (mode) { start(mode); if (active) void fullscreen() } }
const fullscreenButton = el('fullscreen')
fullscreenButton.hidden = !document.fullscreenEnabled
fullscreenButton.onclick = () => { void fullscreen(true) }
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? 'Keluar layar penuh' : 'Layar penuh'
  fullscreenButton.setAttribute('aria-label', label)
  fullscreenButton.title = label
})
el('again').onclick = () => {
  if (!mode || !paired) return
  start(mode)
  link.event({type:'ready'})
}
el('change').onclick = () => { stopSensor(); mode = undefined; show('choice') }
slider.oninput = () => {
  if (guide.open) slider.valueAsNumber = 0
  else if (mode === 'touch') steer = slider.valueAsNumber / 100
}
slider.onpointerdown = e => slider.setPointerCapture(e.pointerId)
slider.onpointerup = slider.onpointercancel = slider.onlostpointercapture = slider.onkeyup = () => {
  if (mode === 'touch') slider.valueAsNumber = steer = 0
}
steerZone.onpointerdown = e => {
  if (!active || guide.open || mode !== 'touch' || steerPointer !== undefined || e.button !== 0) return
  steerPointer = e.pointerId
  steerOrigin = portrait.matches ? e.clientY : e.clientX
  steerZone.setPointerCapture(steerPointer)
}
steerZone.onpointermove = e => {
  if (e.pointerId !== steerPointer) return
  const position = portrait.matches ? e.clientY : e.clientX
  steer = Math.max(-1, Math.min(1, (position - steerOrigin) / (steerZone.clientWidth / 2)))
  slider.valueAsNumber = Math.round(steer * 100)
}
steerZone.onpointerup = steerZone.onpointercancel = steerZone.onlostpointercapture = e => {
  if (e.pointerId !== steerPointer) return
  steerPointer = undefined
  slider.valueAsNumber = steer = 0
}
pad.oncontextmenu = e => e.preventDefault()
for (const button of pad.querySelectorAll<HTMLButtonElement>('button[data-key]')) {
  const key = button.dataset.key
  if (!key) continue
  function set(id: number, down: boolean) {
    if (!active || guide.open || !key) return
    if (down) held.set(id, key)
    else if (!held.delete(id)) return
    button.classList.toggle('held', [...held.values()].includes(key))
    if (down && key === 'gas' && !ready) {
      ready = true
      hint.textContent = ''
      link.event({ type: 'ready' })
    }
    transmit()
  }
  button.onpointerdown = e => { button.setPointerCapture(e.pointerId); set(e.pointerId, true) }
  button.onpointerup = button.onpointercancel = button.onlostpointercapture = e => set(e.pointerId, false)
  button.onkeydown = e => { if (!e.repeat && [' ', 'Enter'].includes(e.key)) set(-1, true) }
  button.onkeyup = button.onblur = () => set(-1, false)
}
window.addEventListener('blur', () => { if (active) release() })
window.addEventListener('pagehide', () => pause('hidden'))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause('hidden')
  else if (mode) void wake()
})
window.setInterval(() => { if (active && !document.hidden) transmit() }, 1000 / inputHz)
