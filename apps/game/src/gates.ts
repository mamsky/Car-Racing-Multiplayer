import { trackFor } from './course.ts'

type Point = { readonly x:number; readonly z:number }
type Gate = Point & { readonly yaw:number; readonly dx:number; readonly dz:number }
const gateCount = 16

export class Gates {
  private readonly gates: readonly Gate[]
  passed = 0
  constructor(trackId = 0) {
    const track = trackFor(trackId)
    this.gates = Array.from({length:gateCount}, (_,index) => {
      if (index === gateCount - 1) return {x:0,z:-9.75,yaw:-0,dx:0,dz:-1}
      const distance = (index+1)/gateCount
      const {x,z} = track.getPointAt(distance)
      const {x:dx,z:dz} = track.getTangentAt(distance)
      return {x,z,yaw:Math.atan2(-dx,-dz),dx,dz}
    })
  }
  cross(a:Point,b:Point) {
    const gate = this.gates[this.passed%gateCount]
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
    const last = this.gates[(this.passed-1)%gateCount]
    return last ? {x:last.x,z:last.z,yaw:last.yaw} : {x:0,z:0,yaw:0}
  }
}
