import R from '@dimforge/rapier3d-compat'
import type { Frame } from '@tiltracer/protocol'
import { trackFor } from './course.ts'
import { cars } from './profiles.ts'

export type Input = Pick<Frame,'steer'|'throttle'|'brake'|'buttons'>
export type Pose = { x:number; z:number; yaw:number }
export const step = 1/60
export const initPhysics = () => R.init()
const rotation = (yaw:number) => ({x:0,y:Math.sin(yaw/2),z:0,w:Math.cos(yaw/2)})

function createWorld(trackId:number) {
  const track = trackFor(trackId)
  const samples = track.getSpacedPoints(320)
  const world = new R.World({x:0,y:0,z:0})
  world.timestep = step
  for (const side of [-1,1]) {
    const edge = samples.map((point,i) => {
      const d = track.getTangentAt(i/320)
      return point.clone().set(point.x-side*9.35*d.z,0,point.z+side*9.35*d.x)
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
  return {world,track,samples}
}

export function roomPhysics(trackId:number = 0) {
  const circuit = createWorld(trackId), {world} = circuit
  function vehicle(circuitId:number = trackId, carId:number = 0) {
    if (circuitId!==trackId) throw new RangeError('Vehicle circuit must match its physics room')
    return createVehicle(circuit,true,carId)
  }
  return {vehicle,step:()=>world.step(),free:()=>world.free()}
}

export function vehicle(trackId:number = 0, carId:number = 0) {
  return createVehicle(createWorld(trackId),false,carId)
}

function createVehicle({world,track,samples}:ReturnType<typeof createWorld>,shared:boolean,carId:number) {
  const profile = cars[carId] ?? cars[0]
  const awd = profile.drive==='AWD'
  const grip = profile.grip/91, steering = 1+(profile.handling-94)*.004
  const limit = profile.topSpeed/3.6
  const aero = Math.sqrt(.72)/limit
  const engine = Math.atanh(aero*100/3.6)/(aero*profile.zeroTo100)
  const staticFront = awd ? .55 : .48
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic().lockRotations().setCcdEnabled(true))
  const collider = world.createCollider(R.ColliderDesc.cuboid(1,.54,2.12).setMass(1200).setFriction(.15).setRestitution(.12),body)
  const pose = {x:0,z:0,yaw:0,vx:0,vz:0,speed:0,steer:0,nitro:1,boost:false,drift:false}
  let charge = 120, depleted = false
  let velocityBefore = {x:0,z:0}
  function freeSpawn(at:Pose) {
    world.propagateModifiedBodyPositionsToColliders()
    const nearby:R.Collider[] = []
    world.forEachCollider(other => {
      const position = other.translation()
      if (other.handle!==collider.handle && Math.hypot(position.x-at.x,position.z-at.z)<40) nearby.push(other)
    })
    const cos = Math.cos(at.yaw), sin = Math.sin(at.yaw), facing = rotation(at.yaw)
    for (const depth of [0,5,-5,10,-10,15,-15,20,-20]) {
      for (const offset of [0,-3,3,-6,6]) {
        const x = at.x+offset*cos-depth*sin, z = at.z-offset*sin-depth*cos
        if (nearby.every(other => !other.contactShape(collider.shape,{x,y:0,z},facing,.15))) return {x,z,yaw:at.yaw}
      }
    }
    return null
  }
  function reset(at:Pose, fresh = false) {
    const target = shared && !fresh ? freeSpawn(at) : at
    if (!target) return false
    if (fresh) { charge = 120; depleted = false }
    Object.assign(pose,target,{vx:0,vz:0,speed:0,steer:0,boost:false,drift:false,nitro:charge/120})
    body.setTranslation({x:target.x,y:0,z:target.z},true)
    body.setRotation(rotation(target.yaw),true)
    body.setLinvel({x:0,y:0,z:0},true)
    velocityBefore = {x:0,z:0}
    return true
  }
  function prepare(input:Input) {
    const hand = Boolean(input.buttons & 2)
    const gas = input.brake ? 0 : input.throttle/255
    if (!(input.buttons & 1)) depleted = false
    pose.boost = Boolean(input.buttons & 1) && gas>0 && !depleted && charge>=1
    pose.steer += (input.steer-pose.steer)*.18
    const brake = input.brake/255
    const frontLoad = staticFront+.10*brake-.07*gas
    const turn = Math.min(pose.speed*.14,1.65-pose.speed*.009)*steering
    pose.yaw -= pose.steer*turn*(1+(frontLoad-staticFront)*.45)*(hand ? 1.38 : 1)*step
    const sin = Math.sin(pose.yaw), cos = Math.cos(pose.yaw)
    const velocity = body.linvel()
    // Resolve longitudinal engine/brakes and lateral tire grip in car space.
    const forward = -sin*velocity.x-cos*velocity.z
    const airSpeed = aero*pose.speed
    const lateralGrip = (hand ? 2.2*frontLoad/staticFront : 14)*(grip+.18*airSpeed**2)
    const slip = (cos*velocity.x-sin*velocity.z)*Math.exp(-lateralGrip*step)
    pose.drift = hand && Math.abs(slip)>2 && pose.speed>7
    charge = pose.boost ? charge-1 : Math.min(120,charge+(pose.drift ? .55 : .095))
    if (charge<1) depleted = true
    pose.nitro = charge/120
    const drivenLoad = awd ? 1 : 1-frontLoad
    const traction = 1-Math.abs(pose.steer)*.25*(1-drivenLoad)/grip
    const accel = gas*engine*(pose.boost ? 1.7 : 1)*traction - (hand ? 4 : 0)
    const drag = engine*airSpeed**2 + (brake ? 24*grip*brake : gas ? 0 : 3)
    const speed = Math.max(0,forward+(accel-drag)*step)
    const scale = Math.min(1,(pose.boost ? 1.18 : 1)*limit/Math.max(.01,Math.hypot(speed,slip)))
    const x = (cos*slip-sin*speed)*scale, z = (-sin*slip-cos*speed)*scale
    body.setRotation(rotation(pose.yaw),true)
    body.setLinvel({x,y:0,z},true)
    velocityBefore = {x,z}
  }
  function finish() {
    const after = body.linvel(), position = body.translation()
    pose.x = position.x
    pose.z = position.z
    pose.vx = after.x
    pose.vz = after.z
    pose.speed = Math.hypot(after.x,after.z)
    let impulse = body.mass()*Math.hypot(after.x-velocityBefore.x,after.z-velocityBefore.z)
    let wallImpulse = impulse
    if (shared) {
      wallImpulse = 0
      world.contactPairsWith(collider,other => {
        let contact = 0
        world.contactPair(collider,other,manifold => {
          for (let index=0; index<manifold.numContacts(); index++) contact += manifold.contactImpulse(index)
        })
        if (!other.parent()) wallImpulse += contact
        impulse = Math.max(impulse,contact)
      })
    }
    if (wallImpulse>1200) {
      const tangent = track.getTangentAt(closest(pose,samples))
      const diff = Math.atan2(-tangent.x,-tangent.z)-pose.yaw
      pose.yaw += Math.atan2(Math.sin(diff),Math.cos(diff))*.32
    }
    return impulse
  }
  function advance(input:Input) {
    prepare(input)
    world.step()
    return finish()
  }
  return {pose,advance,prepare,finish,reset,step:()=>world.step(),free:()=>shared ? world.removeRigidBody(body) : world.free()}
}

function closest(pose:Pose,samples:ReturnType<typeof createWorld>['samples']) {
  let best = Infinity, index = 0
  samples.forEach((p,i) => {
    const distance = (pose.x-p.x)**2+(pose.z-p.z)**2
    if (distance<best) { best = distance; index = i }
  })
  return index/(samples.length-1)
}
