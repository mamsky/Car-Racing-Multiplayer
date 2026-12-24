import { track } from './course.ts'

type Point = { x:number; z:number }
const gates = Array.from({length:16}, (_,i) => {
  const u = (i+1)/16
  const p = i===15 ? {x:0,z:-9.75} : track.getPointAt(u)
  const d = i===15 ? {x:0,z:-1} : track.getTangentAt(u)
  return {x:p.x,z:p.z,yaw:Math.atan2(-d.x,-d.z),dx:d.x,dz:d.z}
})

export class Gates {
  passed = 0
  cross(a:Point,b:Point) {
    const gate = gates[this.passed%16]
    if (!gate) return false
    const {x,z,dx,dz} = gate
    const from = (a.x-x)*dx+(a.z-z)*dz, to = (b.x-x)*dx+(b.z-z)*dz
    if (from>=0 || to<0) return false
    const t = from/(from-to)
    if (Math.hypot(a.x+(b.x-a.x)*t-x,a.z+(b.z-a.z)*t-z)>9.1) return false
    this.passed++
    return true
  }
  spawn() {
    const last = gates[(this.passed-1)%16]
    return last ? {x:last.x,z:last.z,yaw:last.yaw} : {x:0,z:0,yaw:0}
  }
}
