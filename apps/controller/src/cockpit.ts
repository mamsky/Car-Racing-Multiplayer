import { dialAngle, estimateRpm, rpmMax, speedMax } from './hud.ts'
import { poseStream } from './pose.ts'

export function cockpit(pad: HTMLElement) {
  const canvas = pad.querySelector('canvas')
  const speed = pad.querySelector('#speed-value')
  const rpm = pad.querySelector('#rpm-value')
  const speedNeedle = pad.querySelector<HTMLElement | SVGElement>('#speed-needle')
  const rpmNeedle = pad.querySelector<HTMLElement | SVGElement>('#rpm-needle')
  const status = pad.querySelector<HTMLElement>('#telemetry')
  if (!canvas || !speed || !rpm || !speedNeedle || !rpmNeedle || !status) throw new ReferenceError('cockpit')
  const stream = poseStream()
  let draw: ReturnType<typeof import('./windshield.ts')['windshield']>
  let frame = 0, entered = false, unavailable = false
  let previousSpeed: number | null | undefined = null

  const render = (now: number) => {
    if (pad.hidden) { frame = 0; return }
    frame = requestAnimationFrame(render)
    const pose = stream.sample(now)
    canvas.hidden = !pose || !draw
    status.hidden = Boolean(pose && draw)
    const message = unavailable ? 'Tampilan lintasan tidak tersedia' : 'Menunggu posisi mobil dari PC'
    if (status.textContent !== message) status.textContent = message
    const kmh = pose ? Math.round(pose.speed) : undefined
    if (kmh !== previousSpeed) {
      previousSpeed = kmh
      const estimate = kmh === undefined ? undefined : estimateRpm(kmh)
      speed.textContent = kmh?.toString() ?? '--'
      rpm.textContent = estimate?.toString() ?? '--'
      speedNeedle.style.transform = `rotate(${dialAngle(kmh ?? 0, speedMax)}deg)`
      rpmNeedle.style.transform = `rotate(${dialAngle(estimate ?? 0, rpmMax)}deg)`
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
