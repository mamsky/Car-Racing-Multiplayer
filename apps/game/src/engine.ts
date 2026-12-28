import * as T from 'three'
import { vehicle, step, type Input } from './physics.ts'
import { race } from './race.ts'
import { replay } from './ghost.ts'
import { course, nextTrack } from './course.ts'
import { makeCar } from './car.ts'
import { frameBudget } from './frame-budget.ts'
import { graphics, readQuality } from './graphics.ts'
import { chaseCamera, effects, playerLights } from './effects.ts'
import { rain } from './rain.ts'
import type { LiveDriver, LiveRace } from './lan-state.ts'
import { readSelection, type Selection } from './selection.ts'

export type Display = ReturnType<ReturnType<typeof race>['snapshot']>

type Prediction = {
  readonly car: ReturnType<typeof vehicle>
  readonly controls: Map<number, Input>
  ack: number | null
  revision: number | null
  order: number[]
}

function carResources(body: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>(), materials = new Set<T.Material>()
  body.traverse(part => {
    if (!(part instanceof T.Mesh)) return
    geometries.add(part.geometry)
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) materials.add(material)
  })
  return { geometries, materials }
}

function disposeCar(body: T.Object3D) {
  body.removeFromParent()
  const { geometries, materials } = carResources(body)
  for (const item of geometries) item.dispose()
  for (const item of materials) item.dispose()
}

function ghostCar(selection: Selection) {
  const body = makeCar(selection.color, selection.carId).body
  const { materials } = carResources(body)
  const tint = new T.MeshBasicMaterial({color:0x85ecff,transparent:true,opacity:.28,depthWrite:false})
  body.traverse(part => { if (part instanceof T.Mesh) part.material = tint })
  for (const material of materials) material.dispose()
  body.visible = false
  return body
}

function raceCar(selection: Selection) {
  const model = makeCar(selection.color, selection.carId)
  model.body.traverse(part => {
    if (part instanceof T.Mesh && !(part.material instanceof T.MeshBasicMaterial)) part.castShadow = true
  })
  return model
}

function signedTravel(offset: T.Vector3, yaw: number) {
  const forward = -offset.x * Math.sin(yaw) - offset.z * Math.cos(yaw)
  return Math.sign(forward) * Math.hypot(offset.x, offset.z)
}

const brakeGlow = { idle:.65, active:3 } as const

export function engine(canvas: HTMLCanvasElement, read: () => Input | null, haptic: Parameters<typeof race>[1]) {
  const camera = new T.PerspectiveCamera(65,1,.1,1400)
  const scene = new T.Scene()
  const render = graphics(canvas, scene), { renderer } = render
  const particles = effects(scene), lights = playerLights(), chase = chaseCamera(camera)
  const quality = readQuality(), weather = rain(scene, quality)
  const detail = { low: .48, medium: .68, high: .85, ultra: 1 }[quality]
  let trackId = 0, soloTrack = 0, previousSoloTrack = -1, selection = readSelection()
  let disposeCourse = course(scene, trackId)
  render.attachCourse()
  let car = raceCar(selection), ghost = ghostCar(selection)
  scene.add(car.body,ghost)
  let physics = vehicle(soloTrack, selection.carId), pose = physics.pose
  let run = race(physics,haptic,undefined,soloTrack,selection.carId)
  const previous = {...pose}
  const snapshot = () => ({...run.snapshot(), trackId: soloTrack, carId: selection.carId})
  let publish: ((data:ReturnType<typeof snapshot>)=>void) | undefined
  let lastUpdate = -Infinity
  const travel = new T.Vector3()
  let driving = false, preview = true, redraw = true
  let snap = true, liveBrake = 0, soloBrake = 0
  const impacts = new Set<number>()
  let time = performance.now(), elapsed = 0
  let live: LiveRace | null = null
  const budget = frameBudget()
  const fleet = new Map<number, ReturnType<typeof makeCar> & Selection>()
  let prediction: Prediction | null = null

  function dropPrediction() {
    prediction?.car.free()
    prediction = null
    liveBrake = 0
  }

  function showTrack(next: number) {
    if (next === trackId) return
    render.detachCourse()
    disposeCourse()
    disposeCourse = course(scene, next)
    render.attachCourse()
    trackId = next
  }

  function older(later: number, earlier: number) {
    const delta = (later - earlier + 65536) % 65536
    return delta > 0 && delta < 32768
  }

  function reconcile(you: LiveDriver) {
    if (!prediction) {
      prediction = { car: vehicle(trackId, you.carId), controls: new Map(), ack: you.ack, revision: you.revision, order: [] }
    }
    const { car, controls } = prediction
    if (prediction.revision !== you.revision) {
      prediction.revision = you.revision
      prediction.ack = you.ack
    } else if (you.ack !== null && (prediction.ack === null || older(you.ack, prediction.ack))) {
      prediction.ack = you.ack
    }
    const ack = prediction.ack
    while (ack !== null && prediction.order.length > 0 && older(ack, prediction.order[0]!)) {
      const done = prediction.order.shift()
      if (done !== undefined) controls.delete(done)
    }
    car.reset({ x: you.x, z: you.z, yaw: you.yaw }, true)
    car.pose.vx = you.vx
    car.pose.vz = you.vz
    car.pose.speed = Math.hypot(you.vx, you.vz)
    car.pose.nitro = you.nitro
    for (const seq of prediction.order) {
      const input = controls.get(seq)
      if (input) car.advance(input)
    }
  }

  function predict(input: Input, seq: number) {
    if (!live) return
    const you = live.players.find(player => player.id === live?.you)
    if (!you || you.finished) return
    if (!prediction) return
    liveBrake = input.brake
    const { car, controls, order } = prediction
    controls.set(seq, input)
    order.push(seq)
    if (order.length > 240) {
      const stale = order.shift()
      if (stale !== undefined) controls.delete(stale)
    }
    car.advance(input)
  }

  function resize() {
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
    render.resize(budget.scale)
    particles.resize(canvas.height, detail * budget.scale)
    weather.resize(budget.scale)
    redraw = true
  }
  resize()
  window.addEventListener('resize',resize)
  canvas.addEventListener('webglcontextrestored',resize)
  function reset() {
    run = race(physics,haptic,undefined,soloTrack,selection.carId)
    Object.assign(previous,pose)
    elapsed = soloBrake = 0
    snap = true
    particles.reset(trackId)
    weather.reset()
    lights.reset()
    car.lights.emissiveIntensity = brakeGlow.idle
    for (const wheel of car.front) wheel.rotation.y = 0
    redraw = true
  }
  const neutral = { throttle:0,brake:0,steer:0,buttons:0 }
  function drawLive(frame: LiveRace, delta: number) {
    const alpha = 1 - Math.exp(-24 * delta)
    const driver = frame.players.find(player => player.id === frame.you)
    const local = prediction?.car.pose
    const tracked = fleet.get(frame.you)
    if (driver && tracked && Math.hypot((local?.x ?? driver.x) - tracked.body.position.x,
      (local?.z ?? driver.z) - tracked.body.position.z) > 12) snap = true
    if (snap) { particles.reset(trackId); weather.reset() }
    let speed = 0
    for (const player of frame.players) {
      const existing = fleet.get(player.id)
      const model = existing ?? { ...raceCar(player), carId: player.carId, color: player.color }
      if (!existing) {
        fleet.set(player.id,model)
        scene.add(model.body)
      }
      const { body, front } = model
      const local = player.id === frame.you ? prediction?.car.pose : undefined
      const x = local?.x ?? player.x, z = local?.z ?? player.z, yaw = local?.yaw ?? player.yaw
      const jump = !existing || Math.hypot(x - body.position.x, z - body.position.z) > 12
      travel.copy(body.position).negate()
      const turn = yaw - body.rotation.y
      body.rotation.y = jump ? yaw : body.rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha
      body.position.x = jump ? x : T.MathUtils.lerp(body.position.x, x, alpha)
      body.position.z = jump ? z : T.MathUtils.lerp(body.position.z, z, alpha)
      if (!jump) model.spinWheels(signedTravel(travel.add(body.position), body.rotation.y))
      for (const wheel of front) wheel.rotation.y = -.45 * player.steer
      const focus = player.id === frame.you
      const brake = focus ? liveBrake / 255 : 0
      const motion = {
        speed: local?.speed ?? player.kmh / 3.6, vx: local?.vx ?? player.vx, vz: local?.vz ?? player.vz,
        boost: local?.boost || player.notice === 'Nitro', drift: local?.drift || player.notice === 'Drift',
        brake, focus, impact: delta > 0 && impacts.delete(player.id) && !jump && !snap,
      }
      if (focus) {
        model.lights.emissiveIntensity = T.MathUtils.lerp(brakeGlow.idle, brakeGlow.active, brake)
        speed = motion.speed
        chase(body, motion, { delta, snap: jump || snap })
        lights.update(model, brake)
        if (delta > 0 || jump || snap) weather.update(delta, motion)
        render.follow(body.position)
      }
      if (delta > 0 && (!player.finished || focus)) particles.trail(body, motion, delta)
    }
    snap = false
    camera.updateProjectionMatrix()
    if (delta > 0) particles.update(delta)
    render.draw(camera, speed)
  }
  function tick(now: number) {
    const delta = Math.max(0,Math.min((now-time)/1000,step*5))
    time = now
    if (live) {
      if (budget.frame(now, document.hidden)) resize()
      drawLive(live, document.hidden ? 0 : delta)
      return
    }
    if (!driving && !redraw) return
    if (driving && budget.frame(now, document.hidden)) resize()
    redraw = false
    if (driving) elapsed += delta
    let impact = false
    while (elapsed >= step) {
      const input = read() ?? neutral
      Object.assign(previous,pose)
      const revision = run.revision
      run.tick(input)
      if (Math.hypot(previous.x-pose.x,previous.z-pose.z)>2 || Math.abs(previous.yaw-pose.yaw)>Math.PI) {
        Object.assign(previous,pose)
        snap = true
      }
      if (run.revision !== revision) {
        if (run.snapshot().notice === 'Kembali ke checkpoint') {
          Object.assign(previous, pose)
          snap = true
        }
        else impact = true
      }
      soloBrake = input.brake
      car.lights.emissiveIntensity = T.MathUtils.lerp(brakeGlow.idle, brakeGlow.active, soloBrake / 255)
      for (const wheel of car.front) wheel.rotation.y = -.45*pose.steer
      elapsed -= step
      if (run.finished) { driving = false; elapsed = 0; break }
    }
    const mix = preview || snap || run.finished ? 1 : elapsed/step
    const {lerp} = T.MathUtils
    const yaw = lerp(previous.yaw,pose.yaw,mix)
    car.body.rotation.y = yaw
    travel.copy(car.body.position).negate()
    car.body.position.set(lerp(previous.x,pose.x,mix),0,lerp(previous.z,pose.z,mix))
    if (!snap) car.spinWheels(signedTravel(travel.add(car.body.position), yaw))
    render.follow(car.body.position)
    replay(ghost,preview ? null : run.best,run.seconds)
    if (preview) {
      camera.position.set(3.35,1.95,4.9)
      camera.lookAt(innerWidth > 850 ? -3.9 : 0,1,-.6)
      camera.fov = 49
    } else {
      if (snap) { particles.reset(trackId); weather.reset() }
      const motion = { ...pose, brake: soloBrake / 255, focus: true, impact: impact && !snap }
      chase(car.body, motion, { delta: driving ? delta : 0, snap })
      if (driving) {
        particles.trail(car.body, motion, delta)
        particles.update(delta)
        weather.update(delta, motion)
      }
    }
    snap = preview
    lights.update(car, soloBrake / 255)
    camera.updateProjectionMatrix()
    render.draw(camera, driving && !preview ? pose.speed : 0)
    if (!preview && (now-lastUpdate>=33 || run.finished)) {
      lastUpdate = now
      publish?.(snapshot())
    }
  }
  renderer.setAnimationLoop(tick)
  return {
    snapshot,
    fps: () => budget.fps,
    subscribe(listener: (data:ReturnType<typeof snapshot>)=>void) { publish = listener },
    newRace() {
      const next = readSelection()
      const nextId = nextTrack(previousSoloTrack)
      previousSoloTrack = nextId
      if (soloTrack !== nextId || selection.carId !== next.carId) {
        physics.free()
        physics = vehicle(nextId, next.carId)
        pose = physics.pose
      }
      if (selection.carId !== next.carId || selection.color !== next.color) {
        disposeCar(car.body)
        disposeCar(ghost)
        car = raceCar(next)
        ghost = ghostCar(next)
        scene.add(car.body, ghost)
      }
      soloTrack = nextId
      selection = next
      showTrack(soloTrack)
      reset()
    },
    live(frame: LiveRace | null) {
      if (frame === null && live === null) return
      const changed = frame?.trackId !== live?.trackId || frame?.code !== live?.code || frame?.you !== live?.you
      if (changed) {
        const scale = budget.scale
        budget.reset()
        if (scale !== budget.scale) resize()
        showTrack(frame?.trackId ?? soloTrack)
        car.body.visible = frame === null
        ghost.visible = false
        dropPrediction()
        impacts.clear()
        if (!frame) { particles.reset(trackId); weather.reset() }
        lights.reset()
        snap = true
        redraw = true
      }
      for (const [id, model] of fleet) {
        const player = frame?.players.find(candidate => candidate.id === id)
        if (!changed && player?.carId === model.carId && player.color === model.color) continue
        impacts.delete(id)
        disposeCar(model.body)
        fleet.delete(id)
      }
      const previousDriver = live?.players.find(player => player.id === live?.you)
      if (frame && !changed) for (const player of frame.players) {
        const before = live?.players.find(candidate => candidate.id === player.id)
        if (before && player.revision !== before.revision && player.notice === 'Benturan') impacts.add(player.id)
      }
      live = frame
      if (frame) {
        const you = frame.players.find(player => player.id === frame.you)
        if (previousDriver?.carId !== you?.carId || previousDriver?.color !== you?.color) {
          dropPrediction()
          lights.reset()
          snap = true
        }
        if (you?.revision !== previousDriver?.revision && you?.notice === 'Kembali ke checkpoint') snap = true
        if (you && !you.finished) reconcile(you)
        else dropPrediction()
      }
    },
    predict,
    mode(mode: 'menu'|'pause'|'drive') {
      driving = mode === 'drive'
      if (!driving) budget.frame(time,true)
      if (mode === 'menu') { preview = true; reset() }
      if (driving) {
        run.resume()
        preview = false
        time = performance.now()
        lastUpdate = -Infinity
        publish?.(snapshot())
      }
      redraw = true
    },
    dispose() {
      renderer.setAnimationLoop(null)
      window.removeEventListener('resize',resize)
      canvas.removeEventListener('webglcontextrestored',resize)
      lights.dispose()
      particles.dispose()
      weather.dispose()
      dropPrediction()
      physics.free()
      disposeCar(car.body)
      disposeCar(ghost)
      for (const model of fleet.values()) disposeCar(model.body)
      fleet.clear()
      disposeCourse()
      render.dispose()
    }
  }
}
