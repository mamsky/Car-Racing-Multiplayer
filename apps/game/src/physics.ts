import R from '@dimforge/rapier3d-compat'
import type { Frame } from '@tiltracer/protocol'
import { track } from './course.ts'

export type Input = Pick<Frame,'steer'|'throttle'|'brake'|'buttons'>
export type Pose = { x:number; z:number; yaw:number }
export const step = 1/60
export const initPhysics = () => R.init()
const rotation = (yaw:number) => ({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)})

export function vehicle() {
  const world = new R.World({x:0,y:0,z:0})
  world.timestep = step
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic().lockRotations().setCcdEnabled(true))
  world.createCollider(R.ColliderDesc.cuboid(1,.54,2.12).setMass(1200).setFriction(.15).setRestitution(.12),body)
  for (const side of [-1,1]) {
    const edge = track.getSpacedPoints(320).map((point,i) => {
      const d = track.getTangentAt(i/320)
      point.x -= side*9.35*d.z
      point.z += side*9.35*d.x
      return point
    })
    edge.forEach((p,i) => {
      const q = edge[i+1]
      if (!q) return
      world.createCollider(R.ColliderDesc.cuboid(.26,1,p.distanceTo(q)/2+.08)
        .setTranslation((p.x+q.x)/2,0,(p.z+q.z)/2)
        .setRotation(rotation(Math.atan2(q.x-p.x,q.z-p.z))))
    })
    world.createCollider(R.ColliderDesc.cuboid(.325,1,.325).setTranslation(side*7.6,0,-10))
  }
  const pose = {x:0,z:0,yaw:0,speed:0,steer:0,nitro:1,boost:false,drift:false}
  let charge = 120, depleted = false
  function reset(at:Pose, fresh = false) {
    if (fresh) { charge = 120; depleted = false }
    Object.assign(pose,at,{speed:0,steer:0,boost:false,drift:false,nitro:charge/120})
    body.setTranslation({x:at.x,y:0,z:at.z},true)
    body.setRotation(rotation(at.yaw),true)
    body.setLinvel({x:0,y:0,z:0},true)
  }
  function advance(input:Input) {
    const hand = Boolean(input.buttons & 2)
    const gas = input.brake ? 0 : input.throttle/255
    if (!(input.buttons & 1)) depleted = false
    pose.boost = Boolean(input.buttons & 1) && gas>0 && !depleted && charge>=1
    pose.steer += (input.steer-pose.steer)*.18
    const turn = Math.min(pose.speed*.14,1.65-pose.speed*.009)
    pose.yaw -= pose.steer*turn*(hand ? 1.38 : 1)*step
    const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw)
    const velocity = body.linvel()
    // Resolve longitudinal engine/brakes and lateral tire grip in car space.
    const forward = -sin*velocity.x-cos*velocity.z
    const slip = (cos*velocity.x-sin*velocity.z)*Math.exp(-(hand ? 2.2 : 14)*step)
    pose.drift = hand && Math.abs(slip)>2 && pose.speed>7
    charge = pose.boost ? charge-1 : Math.min(120,charge+(pose.drift ? .55 : .095))
    if (charge<1) depleted = true
    pose.nitro = charge/120
    const accel = gas*(pose.boost ? 16 : 7) - (hand ? 4 : 0)
    const drag = input.brake ? 24*input.brake/255 : gas ? 0 : 3
    const speed = Math.max(0,forward+(accel-drag)*step)
    const limit = (pose.boost ? 260 : 220)/3.6
    const scale = Math.min(1,limit/Math.max(.01,Math.hypot(speed,slip)))
    const x = (cos*slip-sin*speed)*scale, z = (-sin*slip-cos*speed)*scale
    body.setRotation(rotation(pose.yaw),true)
    body.setLinvel({x,y:0,z},true)
    world.step()
    const after = body.linvel(), position = body.translation()
    pose.x = position.x
    pose.z = position.z
    pose.speed = Math.hypot(after.x,after.z)
    // Only wall contacts change horizontal momentum during the solver step.
    const impulse = body.mass()*Math.hypot(after.x-x,after.z-z)
    if (impulse>1200) {
      const tangent = track.getTangentAt(closest(pose))
      const diff = Math.atan2(-tangent.x,-tangent.z)-pose.yaw
      pose.yaw += Math.atan2(Math.sin(diff),Math.cos(diff))*.32
    }
    return impulse
  }
  return {pose,advance,reset,free:()=>world.free()}
}

const samples = track.getSpacedPoints(320)
function closest(pose:Pose) {
  let best = Infinity, index = 0
  samples.forEach((p,i) => {
    const distance = (pose.x-p.x)**2+(pose.z-p.z)**2
    if (distance<best) { best = distance; index = i }
  })
  return index/320
}
