import { poseStream } from './pose.ts'

export function cockpit(pad: HTMLElement, readSteer: () => number) {
  const canvas = pad.querySelector('canvas')
  const speed = pad.querySelector('#speed')
  const rpm = pad.querySelector('#rpm')
  const tach = pad.querySelector<HTMLElement>('#tach-fill')
  const status = pad.querySelector<HTMLElement>('#telemetry')
  const rim = pad.querySelector<SVGSVGElement>('#wheel-rim')
  if (!canvas || !speed || !rpm || !tach || !status || !rim) throw new ReferenceError('cockpit')
  const stream = poseStream()
  let draw: ReturnType<typeof import('./windshield.ts')['windshield']>
  let frame = 0, entered = false, unavailable = false, previousSteer = NaN

  const render = (now: number) => {
    if (pad.hidden) { frame = 0; return }
    frame = requestAnimationFrame(render)
    const steer = readSteer()
    if (steer !== previousSteer) {
      rim.style.transform = `rotate(${steer * 105}deg)`
      previousSteer = steer
    }
    const pose = stream.sample(now)
    canvas.hidden = !pose || !draw
    status.hidden = Boolean(pose && draw)
    const message = unavailable ? 'Tampilan lintasan tidak tersedia' : 'Menunggu posisi mobil dari PC'
    if (status.textContent !== message) status.textContent = message
    const kmh = pose ? Math.min(999, Math.round(pose.speed)) : undefined
    const estimate = kmh === undefined ? undefined : Math.min(8500, 900 + kmh * 30)
    const speedText = kmh?.toString() ?? '--', rpmText = estimate?.toString() ?? '--'
    if (speed.textContent !== speedText) speed.textContent = speedText
    if (rpm.textContent !== rpmText) {
      rpm.textContent = rpmText
      tach.style.transform = `scaleX(${(estimate ?? 0) / 8500})`
    }
    if (pose) draw?.(pose)
  }

  const show = () => {
    if (!entered) {
      entered = true
      void import('./windshield.ts').then(({ windshield }) => {
        draw = windshield(canvas)
        unavailable = !draw
      }, () => { unavailable = true })
    }
    if (!frame) frame = requestAnimationFrame(render)
  }

  return { ...stream, show }
}

export async function fullscreen(toggle = false) {
  try {
    if (document.fullscreenElement) {
      if (toggle) await document.exitFullscreen()
      return
    }
    await document.documentElement.requestFullscreen?.()
    const orientation: ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> } = screen.orientation
    if (document.fullscreenElement) await orientation?.lock?.('landscape')
  } catch (error) {
    if (!(error instanceof Error)) throw error
  }
}
