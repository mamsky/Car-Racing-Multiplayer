import * as T from 'three'
import { vehicle, step, type Input } from './physics.ts'
import { race } from './race.ts'
import { replay } from './ghost.ts'
import { course } from './course.ts'
import { makeCar } from './car.ts'
import { frameBudget } from './frame-budget.ts'
import type { LiveRace } from './lan-state.ts'

export type Display = ReturnType<ReturnType<typeof race>['snapshot']>

type Prediction = {
  readonly car: ReturnType<typeof vehicle>
  readonly controls: Map<number, Input>
  ack: number | null
  revision: number | null
  order: number[]
}

export function engine(canvas: HTMLCanvasElement, read: () => Input | null, haptic: Parameters<typeof race>[1]) {
  const renderer = new T.WebGLRenderer({ canvas, antialias:true })
  const camera = new T.PerspectiveCamera(65,1,.1,1400)
  const scene = new T.Scene()
  course(scene)
  const car = makeCar()
  const ghost = makeCar().body
  const tint = new T.MeshBasicMaterial({color:0x85ecff,transparent:true,opacity:.28,depthWrite:false})
  ghost.traverse(part => { if (part instanceof T.Mesh) part.material = tint })
  scene.add(car.body,ghost)
  const physics = vehicle(), pose = physics.pose, previous = {...pose}
  let run = race(physics,haptic), publish: ((data:Display)=>void) | undefined
  let lastUpdate = -Infinity
  const aim = new T.Vector3(), back = new T.Vector3()
  let driving = false, preview = true, redraw = true
  let time = performance.now(), elapsed = 0, chaseYaw = 0
  let live: LiveRace | null = null
  const budget = frameBudget()
  const fleet = new Map<number, ReturnType<typeof makeCar>>()
  const paints = [0xff541e, 0x59c9ff, 0xc0ff52, 0xff9485]
  let prediction: Prediction | null = null
  const predicted = new Map<number, { x: number; z: number; yaw: number }>()

  function dropPrediction() {
    prediction?.car.free()
    prediction = null
    predicted.clear()
  }

  function older(later: number, earlier: number) {
    const delta = (later - earlier + 65536) % 65536
    return delta > 0 && delta < 32768
  }

  function reconcile(you: LiveRace['players'][number]) {
    if (!prediction) {
      prediction = { car: vehicle(), controls: new Map(), ack: you.ack, revision: you.revision, order: [] }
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
    const { pose } = car
    predicted.set(you.id, { x: pose.x, z: pose.z, yaw: pose.yaw })
  }

  function predict(input: Input, seq: number) {
    if (!live) return
    const you = live.players.find(player => player.id === live?.you)
    if (!you || you.finished) return
    if (!prediction) reconcile(you)
    const { car, controls, order } = prediction!
    controls.set(seq, input)
    order.push(seq)
    if (order.length > 240) {
      const stale = order.shift()
      if (stale !== undefined) controls.delete(stale)
    }
    car.advance(input)
    predicted.set(you.id, { x: car.pose.x, z: car.pose.z, yaw: car.pose.yaw })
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
    run = race(physics,haptic)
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
    for (const model of fleet.values()) model.body.visible = false
    const alpha = 1 - Math.exp(-24 * delta)
    for (const player of frame.players) {
      let model = fleet.get(player.id)
      const fresh = !model
      if (!model) {
        model = makeCar(paints[player.id - 1])
        fleet.set(player.id, model)
        scene.add(model.body)
      }
      const { body, front } = model
      const local = player.id === frame.you ? predicted.get(player.id) : undefined
      const x = local?.x ?? player.x, z = local?.z ?? player.z, yaw = local?.yaw ?? player.yaw
      const jump = fresh || Math.hypot(x - body.position.x, z - body.position.z) > 12
      const turn = yaw - body.rotation.y
      body.rotation.y = jump ? yaw : body.rotation.y + Math.atan2(Math.sin(turn), Math.cos(turn)) * alpha
      body.position.x = jump ? x : T.MathUtils.lerp(body.position.x, x, alpha)
      body.position.z = jump ? z : T.MathUtils.lerp(body.position.z, z, alpha)
      body.visible = true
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
      publish?.(run.snapshot())
    }
  }
  renderer.setAnimationLoop(tick)
  return {
    snapshot: () => run.snapshot(),
    fps: () => budget.fps,
    subscribe(listener: (data:Display)=>void) { publish = listener },
    live(frame: LiveRace | null) {
      if (frame === null && live === null) return
      if (live === null || frame === null) {
        const scale = budget.scale
        budget.reset()
        if (scale !== budget.scale) resize()
        for (const model of fleet.values()) model.body.visible = false
        car.body.visible = frame === null
        ghost.visible = false
        dropPrediction()
        redraw = true
      }
      live = frame
      if (frame) {
        const you = frame.players.find(player => player.id === frame.you)
        if (you && !you.finished) reconcile(you)
        else dropPrediction()
      }
    },
    predict,
    mode(mode: 'menu'|'pause'|'drive') {
      driving = mode === 'drive'
      if (mode === 'menu') { preview = true; reset() }
      if (driving) {
        if (run.finished) reset()
        else run.resume()
        preview = false
        time = performance.now()
        lastUpdate = -Infinity
        publish?.(run.snapshot())
      }
      redraw = true
    }
  }
}
