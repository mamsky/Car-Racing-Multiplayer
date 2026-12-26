import { Gates } from './gates.ts'
import { loadBest, saveBest, sample, type Run } from './ghost.ts'
import { vehicle, type Input } from './physics.ts'

type Pattern = 'go'|'collision_light'|'collision_hard'|'nitro'
export function race(car:ReturnType<typeof vehicle>, haptic:(pattern:Pattern,intensity:number)=>void, gridX?:number, trackId:number = 0, carId:number = 0) {
  const gates = new Gates(trackId), pose = car.pose
  const solo = gridX === undefined
  car.reset({...gates.spawn(),x:gridX ?? 0},true)
  const best = solo ? loadBest(trackId, carId) : null, run:Run = {splits:[],samples:solo ? [sample(pose)] : []}
  const laps:number[] = []
  let ticks = 0, start = 180, resetAt = 0, stuck = 0, lastLap = 0
  let held = false, record = false, notice = '', until = 0, lastImpact = -20
  let delta:number|null = null
  let revision = 0
  function snapshot() {
    return {lap:Math.min(3,laps.length+1), time:ticks/60, laps:[...laps], finished:laps.length===3,
      count:start>0 ? Math.ceil(start/60) : start>-45 ? 0 : -1,
      kmh:Math.round(pose.speed*3.6), nitro:pose.nitro, steer:pose.steer, x:pose.x,z:pose.z,yaw:pose.yaw,passed:gates.passed,delta,record,
      notice:ticks<until ? notice : pose.drift ? 'Drift' : pose.boost ? 'Nitro' : ''}
  }
  function announce(text:string) { notice = text; until = ticks+60 }
  let pending: {input:Input; x:number; z:number; boost:boolean; reset:boolean} | undefined
  function prepare(input:Input) {
    if (laps.length===3) return
    if (start>0) {
      if (--start===0) haptic('go',1)
      return
    }
    start--
    ticks++
    const reset = Boolean(input.buttons & 4)
    const requested = reset && !held
    held = reset
    if (requested && ticks<resetAt) announce(`Reset dalam ${Math.ceil((resetAt-ticks)/60)} dtk`)
    const respawn = (requested || stuck>=180) && ticks>=resetAt && car.reset(gates.spawn())
    pending = {input,x:pose.x,z:pose.z,boost:pose.boost,reset:respawn}
    if (respawn) {
      revision++
      resetAt = ticks+180
      stuck = 0
      announce('Kembali ke checkpoint')
    } else car.prepare(input)
    return true
  }
  function finish() {
    if (!pending) return
    const {input,x,z,boost,reset} = pending
    pending = undefined
    const impulse = reset && solo ? 0 : car.finish()
    if (!reset) {
      stuck = input.throttle && !input.brake && pose.speed<.65 ? stuck+1 : 0
    }
    if (impulse>1200 && ticks-lastImpact>=10) {
      revision++
      lastImpact = ticks
      haptic(impulse>=9600 ? 'collision_hard' : 'collision_light',Math.min(1,impulse/19200))
      announce('Benturan')
    } else if (!boost && pose.boost) haptic('nitro',1)
    if (!reset) {
      if (gates.cross({x,z},pose)) {
        run.splits.push(ticks/60)
        const target = best?.splits[gates.passed-1]
        if (target!==undefined) delta = ticks/60-target
        if (gates.passed%16===0) {
          laps.push((ticks-lastLap)/60)
          lastLap = ticks
          announce(`Lap ${laps.length} selesai`)
        }
      }
    }
    if (solo && ticks%3===0 && ticks<=108000) run.samples.push(sample(pose))
    if (laps.length===3) {
      notice = ''
      until = Infinity
      if (solo && (delta===null || delta<0)) {
        record = ticks<=108000 && saveBest(run, trackId, carId)
        if (!record) notice = 'Ghost tidak tersimpan di perangkat ini.'
      }
    }
  }
  function tick(input:Input) {
    prepare(input)
    if (pending && !pending.reset) car.step()
    finish()
  }
  return {tick,prepare,finish,snapshot,best,pose,trackId,carId,resume(){start=180},get finished(){return laps.length===3},get seconds(){return ticks/60},get revision():number{return revision}}
}
