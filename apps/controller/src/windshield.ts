import { trackFor } from '../../game/src/course.ts'
import type { Pose } from './pose.ts'

type Point = { readonly x: number; readonly y: number; readonly z: number }
type Section = { readonly x: number; readonly z: number; readonly rightX: number; readonly rightZ: number }
const steps = 640
const near = .28
const far = 280
const eye = 1.16
const themes = [
  { sky: '#a6daf4', haze: '#c8e4eb', horizon: '#a1bc83', land: '#8eb565', accent: '#c0ff52', kerb: '#ff4c32' },
  { sky: '#11172e', haze: '#1a2647', land: '#28364a', accent: '#64fce8' },
  { sky: '#f4d6e6', haze: '#f2d9df', land: '#94a779', accent: '#f6a2bc' },
  { sky: '#fab897', haze: '#ffba94', land: '#c8a075', accent: '#ffb56a' },
  { sky: '#d0a276', haze: '#d0a276', land: '#aa724b', accent: '#ffd991' },
  { sky: '#b7cbd0', haze: '#b7cbd0', land: '#566f62', accent: '#b6e6de' },
] as const satisfies readonly { sky: string; haze: string; horizon?: string; land: string; accent: string; kerb?: string }[]

function courseSegments(trackId: number) {
  const track = trackFor(trackId)
  const sections = track.getSpacedPoints(steps).map(({ x, z }, index): Section => {
    const tangent = track.getTangentAt(index / steps)
    return { x, z, rightX: -tangent.z, rightZ: tangent.x }
  })
  return sections.flatMap((from, index) => {
    const to = sections[index + 1]
    return to ? [{ from, to, index }] : []
  })
}

export function windshield(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return undefined
  let width = 0, height = 0, pitch = 0, background: CanvasGradient | undefined
  let last: Pose | undefined
  let activeTrack: number | undefined
  let segments: ReturnType<typeof courseSegments> = []

  return (pose: Pose) => {
    const density = Math.min(devicePixelRatio, 1.5)
    const nextWidth = Math.round(canvas.clientWidth * density), nextHeight = Math.round(canvas.clientHeight * density)
    if (!nextWidth || !nextHeight) return
    const trackId = pose.trackId ?? 0
    const switched = trackId !== activeTrack
    if (switched) {
      segments = courseSegments(trackId)
      activeTrack = trackId
    }
    const theme = themes[trackId] ?? themes[0]
    const resized = nextWidth !== width || nextHeight !== height
    if (resized) {
      width = canvas.width = nextWidth
      height = canvas.height = nextHeight
      pitch = height * .44
    }
    if (resized || switched) {
      background = ctx.createLinearGradient(0, 0, 0, height)
      background.addColorStop(0, theme.sky)
      background.addColorStop(.44, theme.haze)
      background.addColorStop(.445, 'horizon' in theme ? theme.horizon : theme.haze)
      background.addColorStop(1, theme.land)
    } else if (last && last.x === pose.x && last.z === pose.z && last.yaw === pose.yaw) return
    last = pose
    ctx.fillStyle = background ?? theme.sky
    ctx.fillRect(0, 0, width, height)
    const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw)
    const focal = height * .95
    const camera = ({ x, y, z }: Point): Point => {
      const dx = x - pose.x, dz = z - pose.z
      return { x: dx * cos - dz * sin, y: y - eye, z: -dx * sin - dz * cos }
    }
    const along = (section: Section, offset: number, y: number) => camera({
      x: section.x + section.rightX * offset, y, z: section.z + section.rightZ * offset
    })
    const polygon = (vertices: readonly Point[], color: string) => {
      let prev = vertices.at(-1)
      if (!prev) return
      ctx.beginPath()
      for (const next of vertices) {
        if ((prev.z >= near) !== (next.z >= near)) {
          const mix = (near - prev.z) / (next.z - prev.z)
          ctx.lineTo(width / 2 + (prev.x + (next.x - prev.x) * mix) * focal / near,
            pitch - (prev.y + (next.y - prev.y) * mix) * focal / near)
        }
        if (next.z >= near) ctx.lineTo(width / 2 + next.x * focal / next.z, pitch - next.y * focal / next.z)
        prev = next
      }
      ctx.closePath()
      ctx.fillStyle = color
      ctx.fill()
    }

    const visible = segments.flatMap(({ from, to, index }) => {
      const a = along(from, 0, 0), b = along(to, 0, 0)
      const depth = (a.z + b.z) / 2
      const side = (a.x + b.x) / 2
      return depth >= -12 && depth <= far && Math.abs(side) < Math.max(0, depth) * width / (2 * focal) + 14
        ? [{ from, to, index, depth }] : []
    }).sort((a, b) => b.depth - a.depth)
    for (const { from, to, index, depth } of visible) {
      const strip = (left: number, right: number, color: string) => polygon(
        [along(from, left, 0), along(from, right, 0), along(to, right, 0), along(to, left, 0)], color)
      strip(-8.9, 8.9, '#677574')
      strip(-5.9, 5.9, '#414751')
      for (const side of [-1, 1]) {
        strip(6 * side - .12, 6 * side + .12, '#faf9dd')
        strip(6.5 * side - .4, 6.5 * side + .4, index % 2 ? ('kerb' in theme ? theme.kerb : theme.accent) : '#faf9dd')
        const edge = side * 9.35
        polygon([along(from, edge, 0), along(to, edge, 0), along(to, edge, .84), along(from, edge, .84)],
          index % 12 < 3 ? '#e55133' : '#d4d9db')
      }
      if (depth > 60) {
        ctx.globalAlpha = Math.min(.8, (depth - 60) / far)
        strip(-8.9, 8.9, theme.haze)
        ctx.globalAlpha = 1
      }
    }

    for (let row = 0; row < 2; row++) {
      for (let tile = 0; tile < 24; tile++) {
        const x = -6 + tile / 2, z = -10.25 + row / 2
        polygon([{ x, y: .014, z }, { x: x + .5, y: .014, z },
          { x: x + .5, y: .014, z: z + .5 }, { x, y: .014, z: z + .5 }].map(camera),
        (tile + row) % 2 ? '#f6faf9' : '#161a1c')
      }
    }
    const gantry = (left: number, right: number, bottom: number, top: number, color: string) => polygon(
      [{ x: left, y: bottom, z: -10 }, { x: right, y: bottom, z: -10 },
        { x: right, y: top, z: -10 }, { x: left, y: top, z: -10 }].map(camera), color)
    gantry(-7.925, -7.275, 0, 6, '#202731')
    gantry(7.275, 7.925, 0, 6, '#202731')
    gantry(-8, 8, 4.825, 6.375, '#202731')
    gantry(-8, 8, 4.825, 4.945, theme.accent)
  }
}
