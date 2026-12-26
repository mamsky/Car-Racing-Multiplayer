import { Quaternion, type Object3D } from 'three'
import type { Pose } from './physics.ts'

const key = (trackId: number, carId: number) => `tiltracer.3lap.v1.${trackId}.${carId}`
export type Run = { splits:number[]; samples:number[][] }
export function loadBest(trackId = 0, carId = 0): Run | null {
  try {
    const stored = localStorage.getItem(key(trackId, carId))
      ?? (trackId === 0 && carId === 0 ? localStorage.getItem('tiltracer.arunika.3lap.v1') : null)
    const saved:unknown = JSON.parse(stored ?? 'null')
    if (!saved || typeof saved !== 'object' || !('splits' in saved) || !('samples' in saved)) return null
    const {splits,samples} = saved
    if (!Array.isArray(splits) || splits.length!==48 || !splits.every((s,i)=>Number.isFinite(s) && s>(splits[i-1]??0))) return null
    if (!Array.isArray(samples) || samples.length!==Math.floor(splits[47]*20+1e-6)+1 ||
        !samples.every(p=>Array.isArray(p) && p.length===7 && p.every(Number.isFinite))) return null
    return {splits,samples}
  } catch (err) {
    if (err instanceof DOMException || err instanceof SyntaxError) return null
    throw err
  }
}

export function saveBest(run:Run, trackId = 0, carId = 0) {
  try { localStorage.setItem(key(trackId, carId),JSON.stringify(run)); return true }
  catch (err) {
    if (err instanceof DOMException) return false
    throw err
  }
}

export function sample({x,z,yaw}:Pose) {
  return [x,0,z,0,Math.sin(yaw/2),0,Math.cos(yaw/2)]
}

const next = new Quaternion()
export function replay(body:Object3D, best:Run|null, seconds:number) {
  const index = seconds*20, i = Math.floor(index), t = index-i
  const a = best?.samples[i], b = best?.samples[i+1] ?? a
  body.visible = Boolean(a && b)
  if (!a || !b) return
  const [x=0,,z=0] = a, [u=x,,v=z] = b
  const mix = Math.hypot(u-x,v-z)>5 ? 0 : t
  body.position.set(x+(u-x)*mix,0,z+(v-z)*mix)
  body.quaternion.fromArray(a,3).slerp(next.fromArray(b,3),mix)
}
