import * as T from 'three'
import { vehicle, step, type Input } from './physics.ts'
import { race } from './race.ts'
import { replay } from './ghost.ts'
import { course, nextTrack } from './course.ts'
import { makeCar } from './car.ts'
import { frameBudget } from './frame-budget.ts'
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

export function engine(canvas: HTMLCanvasElement, read: () => Input | null, haptic: Parameters<typeof race>[1]) {
  const renderer = new T.WebGLRenderer({ canvas, antialias:true })
  const camera = new T.PerspectiveCamera(65,1,.1,1400)
  const scene = new T.Scene()
  let trackId = 0, soloTrack = 0, previousSoloTrack = -1, selection = readSelection()
  let disposeCourse = course(scene, trackId)
  let car = makeCar(selection.color, selection.carId), ghost = ghostCar(selection)
  scene.add(car.body,ghost)
  let physics = vehicle(soloTrack, selection.carId), pose = physics.pose
  let run = race(physics,haptic,undefined,soloTrack,selection.carId)
  const previous = {...pose}
  const snapshot = () => ({...run.snapshot(), trackId: soloTrack, carId: selection.carId})
  let publish: ((data:ReturnType<typeof snapshot>)=>void) | undefined
  let lastUpdate = -Infinity
  const aim = new T.Vector3(), back = new T.Vector3()
  let driving = false, preview = true, redraw = true
  let time = performance.now(), elapsed = 0, chaseYaw = 0
  let live: LiveRace | null = null
  const budget = frameBudget()
  const fleet = new Map<number, ReturnType<typeof makeCar> & Selection>()
  let prediction: Prediction | null = null

  function dropPrediction() {
    prediction?.car.free()
    prediction = null
  }

  function showTrack(next: number) {
    if (next === trackId) return
    disposeCourse()
    disposeCourse = course(scene, next)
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
    renderer.setPixelRatio(Math.min(1.5,devicePixelRatio) * budget.scale)
    renderer.setSize(innerWidth,innerHeight,false)
    redraw = true
  }
  resize()
  window.addEventListener('resize',resize)
  canvas.addEventListener('webglcontextrestored',resize)
  function reset() {
    run = race(physics,haptic,undefined,soloTrack,selection.carId)
    Object.assign(previous,pose)
    chaseYaw = elapsed = 0
    car.lights.color.setHex(0xe32526)
    for (const wheel of car.front) wheel.rotation.y = 0
    redraw = true
  }
  const neutral = { throttle:0,brake:0,steer:0,buttons:0 }
  function chase(body: typeof car.body, speed: number) {
    back.set(Math.sin(chaseYaw),0,Math.cos(chaseYaw))
    camera.position.copy(body.position).addScaledVector(back,6.3)
    camera.position.y = 3.25
    aim.copy(body.position).addScaledVector(back,-5)
    aim.y = 1.25
    camera.lookAt(aim)
    camera.fov = 65 + 15 * Math.min(1,speed/260)
  }
  function drawLive(frame: LiveRace, delta: number) {
    const alpha = 1 - Math.exp(-24 * delta)
    for (const player of frame.players) {
      const existing = fleet.get(player.id)
      const model = existing ?? { ...makeCar(player.color, player.carId), carId: player.carId, color: player.color }
      if (!existing) {
        fleet.set(player.id,model)
        scene.add(model.body)
      }
      const { body, front } = model
      const local = player.id === frame.you ? prediction?.car.pose : undefined
      const x = local?.x ?? player.x, z = local?.z ?? player.z, yaw = local?.yaw ?? player.yaw
      const jump = !existing || Math.hypot(x - body.position.x, z - body.position.z) > 12
      const turn = yaw - body.rotation.y
      body.rotation.y = jump ? yaw : body.rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha
      body.position.x = jump ? x : T.MathUtils.lerp(body.position.x, x, alpha)
      body.position.z = jump ? z : T.MathUtils.lerp(body.position.z, z, alpha)
      for (const wheel of front) wheel.rotation.y = -.45 * player.steer
      if (player.id === frame.you) {
        chaseYaw = body.rotation.y
        chase(body, player.kmh)
      }
    }
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
  }
  function tick(now: number) {
    const delta = Math.max(0,Math.min((now-time)/1000,step*5))
    time = now
    if (live) {
      if (budget.frame(now, document.hidden)) resize()
      drawLive(live, delta)
      return
    }
    if (!driving && !redraw) return
    redraw = false
    if (driving) elapsed += delta
    while (elapsed >= step) {
      const input = read() ?? neutral
      Object.assign(previous,pose)
      run.tick(input)
      if (Math.hypot(previous.x-pose.x,previous.z-pose.z)>2 || Math.abs(previous.yaw-pose.yaw)>Math.PI) {
        Object.assign(previous,pose)
        chaseYaw = pose.yaw
      }
      car.lights.color.setHex(input.brake ? 0xff9074 : 0xe32526)
      for (const wheel of car.front) wheel.rotation.y = -.45*pose.steer
      elapsed -= step
      if (run.finished) { driving = false; elapsed = 0; break }
    }
    const mix = driving ? elapsed/step : 1
    const {lerp,damp} = T.MathUtils
    const yaw = lerp(previous.yaw,pose.yaw,mix)
    car.body.rotation.y = yaw
    car.body.position.set(lerp(previous.x,pose.x,mix),0,lerp(previous.z,pose.z,mix))
    replay(ghost,preview ? null : run.best,run.seconds)
    if (preview) {
      camera.position.set(3.35,1.95,4.9)
      camera.lookAt(innerWidth > 850 ? -3.9 : 0,1,-.6)
      camera.fov = 49
    } else {
      chaseYaw = damp(chaseYaw,yaw,9,delta)
      chase(car.body, pose.speed*3.6)
    }
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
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
        car = makeCar(next.color, next.carId)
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
        redraw = true
      }
      for (const [id, model] of fleet) {
        const player = frame?.players.find(candidate => candidate.id === id)
        if (!changed && player?.carId === model.carId && player.color === model.color) continue
        disposeCar(model.body)
        fleet.delete(id)
      }
      const previousDriver = live?.players.find(player => player.id === live?.you)
      live = frame
      if (frame) {
        const you = frame.players.find(player => player.id === frame.you)
        if (previousDriver?.carId !== you?.carId || previousDriver?.color !== you?.color) dropPrediction()
        if (you && !you.finished) reconcile(you)
        else dropPrediction()
      }
    },
    predict,
    mode(mode: 'menu'|'pause'|'drive') {
      driving = mode === 'drive'
      if (mode === 'menu') { preview = true; reset() }
      if (driving) {
        run.resume()
        preview = false
        time = performance.now()
        lastUpdate = -Infinity
        publish?.(snapshot())
      }
      redraw = true
    }
  }
}
