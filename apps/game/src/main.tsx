import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Approval, Pairing } from './pairing.tsx'
import { host, storageKey, type HostState } from './host.ts'
import { engine } from './engine.ts'
import { initPhysics } from './physics.ts'
import { Hud, Results, clock } from './hud.tsx'
import { Multiplayer } from './multiplayer.tsx'
import { readInviteCode } from './lan-state.ts'
import { Garage } from './garage.tsx'
import { trackNames } from './course.ts'

const root = document.getElementById('root')
const canvas = document.querySelector<HTMLCanvasElement>('#track')
if (!root || !canvas) throw new ReferenceError('Desktop tidak lengkap')
const keys = new Set<string>()
let remote: ReturnType<typeof host> | undefined
let screen: HostState['phase'] | 'home' = 'home'
let keyboard = false

function controls() {
  if (screen !== 'driving') return null
  if (!keyboard) return remote?.read() ?? null
  const held = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
  return {
    steer: held('KeyD','ArrowRight') - held('KeyA','ArrowLeft'),
    throttle: held('KeyW','ArrowUp') * 255, brake: held('KeyS','ArrowDown') * 255,
    buttons: held('ShiftLeft','ShiftRight') | Number(keys.has('Space')) << 1 | Number(keys.has('KeyR')) << 2
  }
}

function App({view}: {view: ReturnType<typeof engine>}) {
  const [room, setRoom] = useState<HostState | null>(null)
  const [mode, setMode] = useState(screen)
  const [race, setRace] = useState(view.snapshot)
  const [inviteCode, setInviteCode] = useState(() => readInviteCode(window.location.search))
  const [multiplayer, setMultiplayer] = useState(inviteCode !== null)
  const sent = useRef('')
  const started = useRef(false)
  function select(next: typeof screen) {
    if (next === 'driving' && (!started.current || screen === 'finished')) {
      view.newRace()
      started.current = true
    }
    keys.clear()
    screen = next
    sent.current = ''
    view.mode(next === 'driving' ? 'drive' : next === 'home' ? 'menu' : 'pause')
    if (next === 'paused') {
      const data = view.snapshot()
      setRace(data)
      remote?.raceState('PAUSED',data.lap,data.time)
    }
    setMode(next)
  }
  function exit() {
    remote?.close()
    remote = undefined
    keyboard = false
    started.current = false
    setRoom(null)
    select('home')
  }
  function lobby() {
    exit()
    remote = host(state => {
      setRoom(state)
      if (screen !== state.phase) select(state.phase)
    })
  }
  function local() {
    exit()
    keyboard = true
    select('driving')
  }
  function pause() {
    if (keyboard) select('paused')
    else remote?.pause(document.hidden ? 'hidden' : 'manual')
  }
  function resume() {
    if (keyboard) select('driving')
    else remote?.resume()
  }
  useEffect(() => {
    if (mode !== 'driving' || !navigator.wakeLock) return
    let active = true, lock: WakeLockSentinel | undefined
    void navigator.wakeLock.request('screen').then(handle => {
      if (active) lock = handle
      else void handle.release()
    }).catch(error => { if (!(error instanceof DOMException)) throw error })
    return () => { active = false; void lock?.release() }
  }, [mode])
  useEffect(() => {
    view.subscribe(data => {
      if (screen !== 'driving') return
      setRace(data)
      const status = data.finished ? 'FINISHED' : data.count >= 0 ? 'COUNTDOWN' : 'RACING'
      const key = `${status}:${data.lap}:${data.count}`
      remote?.pose(data)
      if (sent.current === key) return
      sent.current = key
      remote?.raceState(status,data.lap,data.time,data.count >= 0 ? data.count : undefined)
      if (keyboard && data.finished) select('finished')
    })
    if (inviteCode === null && sessionStorage.getItem(storageKey)) lobby()
    const blur = () => keys.clear()
    const hidden = () => { if (document.hidden && screen === 'driving') pause() }
    const keyup = (e: KeyboardEvent) => keys.delete(e.code)
    const keydown = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.metaKey || e.ctrlKey) return
      if (e.code === 'Escape') {
        if (screen === 'driving') pause()
        else if (screen === 'paused') resume()
      } else if (keyboard && screen === 'driving') {
        if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
        keys.add(e.code)
      }
    }
    window.addEventListener('blur', blur)
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', keyup)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('blur', blur)
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      document.removeEventListener('visibilitychange', hidden)
      remote?.close()
    }
  }, [])
  if (multiplayer) return <Multiplayer view={view} inviteCode={inviteCode} exit={() => {
    setInviteCode(null)
    setMultiplayer(false)
  }} />
  if (mode === 'driving') return <Hud data={race} room={room} pause={pause} />
  if (mode === 'finished') return <div className="overlay"><section>
    <Results data={race} trackId={race.trackId} />
    <div className="actions"><button className="primary" onClick={resume}>Balapan lagi</button>
      <button onClick={keyboard ? lobby : local}>{keyboard ? 'Pakai HP' : 'Pakai keyboard'}</button>
      <button className="back" onClick={exit}>Menu utama</button></div>
  </section></div>
  const titles = { waiting: 'Hubungkan HP', approval: 'Permintaan masuk', connected: 'HP terhubung',
    paused: 'Jeda', offline: 'Koneksi terputus', expired: 'Room ditutup' }
  return <div className="overlay"><section>
    <div className="route">{mode === 'paused' ? trackNames[race.trackId] : 'TeRacer · Time Trial'}</div>
    {mode === 'home' ? <>
      <h1>Te<span>Racer</span></h1>
      <p>Time Trial · 3 lap<br />Gunakan HP sebagai setir atau main langsung dari keyboard.</p>
      <div className="actions"><button className="primary" onClick={lobby}>Mulai</button>
         <button onClick={local}>Main dengan keyboard</button>
         <button onClick={() => setMultiplayer(true)}>Multiplayer</button></div>
      <Garage />
    </> : <>
      <h2>{titles[mode]}</h2>
      {mode === 'waiting' && room?.joinUrl && <Pairing url={room.joinUrl} code={room.code} />}
      {mode === 'paused' && <p>Lap {race.lap}/3 · {clock(race.time)} · {race.kmh} km/h</p>}
      <p role="status">{keyboard ? 'WASD atau panah untuk mengemudi. Shift untuk nitro, Spasi untuk rem tangan, R untuk reset.' : room?.hint}</p>
      {mode === 'paused' && !keyboard && <p className="local">Untuk kalibrasi ulang, pilih ganti setir di HP.</p>}
      {mode === 'connected' && <p>{room?.transport}</p>}
      <div className="actions">
        {mode === 'approval' && <Approval approve={approved => remote?.approve(approved)} />}
        {mode === 'paused' && <><button className="primary" onClick={resume}>Lanjutkan</button>
          <button onClick={() => { view.newRace(); resume() }}>Ulang dari awal</button></>}
        {mode === 'expired' && <button className="primary" onClick={lobby}>Buat room baru</button>}
        {(mode === 'waiting' || mode === 'offline') && <button onClick={local}>Main dengan keyboard</button>}
        <button className="back" onClick={exit}>Menu utama</button>
      </div>
    </>}
  </section></div>
}
const ui = createRoot(root)
if (!canvas.getContext('webgl2', {antialias:true})) {
  ui.render(<div className="overlay"><section><h2>WebGL 2 tidak tersedia</h2>
    <p>Aktifkan akselerasi grafis atau buka di browser lain, lalu muat ulang.</p></section></div>)
} else {
  ui.render(<div className="overlay"><section role="status">Menyiapkan lintasan...</section></div>)
  void initPhysics().then(() => {
    const view = engine(canvas,controls,(pattern,intensity) => remote?.haptic(pattern,intensity))
    ui.render(<App view={view} />)
  }).catch(error => {
    console.error(error)
    ui.render(<div className="overlay"><section><h2>Gagal menyiapkan balapan</h2>
      <p>Periksa dukungan WebAssembly dan WebGL 2, lalu muat ulang.</p></section></div>)
  })
}
