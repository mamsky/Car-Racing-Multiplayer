import { useEffect, useRef, useState, type RefObject } from 'react'
import type { engine } from './engine.ts'
import { Entry } from './entry.tsx'
import { clock, Minimap, Results } from './hud.tsx'
import { host, type HostState } from './host.ts'
import { lanInput } from './lan-input.ts'
import { lanSession } from './lan-session.ts'
import { inviteLink, type LiveRace, type Room } from './lan-state.ts'
import { PhonePanel, phoneStatus } from './phone-panel.tsx'
import { TouchPad } from './touch-pad.tsx'
import { trackNames } from './course.ts'
import { cars } from './profiles.ts'

function Stats({ view, session, phone }: {
  readonly view: ReturnType<typeof engine>
  readonly session: RefObject<ReturnType<typeof lanSession> | null>
  readonly phone: HostState | null
}) {
  const [stats, setStats] = useState(() => ({ fps: view.fps(), network: session.current?.metrics() }))
  useEffect(() => {
    const timer = window.setInterval(() => {
      setStats({ fps: view.fps(), network: session.current?.metrics() })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [view, session])
  const value = (reading: number | null | undefined) => reading == null ? '-' : Math.round(reading)
  return <small className="board lan-stats" role="group" aria-label="Statistik balapan">
    <span>FPS {value(stats.fps || null)}</span>
    <span>Server {value(stats.network?.ping)} ms</span>
    {phone?.phase === 'driving' && <span>HP {value(phone.rtt)} ms</span>}
    <span>Jitter {value(stats.network?.jitter)} ms</span>
    <span>Snapshot {value(stats.network?.hz)} Hz</span>
  </small>
}

function LobbyInvite({ code }: { readonly code: string }) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  const link = inviteLink(window.location.origin, code)
  return <div className="entry">
    <button type="button" onClick={() => {
      const copy = navigator.clipboard?.writeText(link)
      if (!copy) setStatus('manual')
      else void copy.then(() => setStatus('copied'), () => setStatus('manual'))
    }}>Salin Link</button>
    <p className="local" role="status">{status === 'copied' ? 'Link undangan disalin.'
      : status === 'manual' ? 'Tidak bisa menyalin otomatis. Salin link di bawah ini.' : ''}</p>
    {status === 'manual' && <input className="entry-input" aria-label="Link undangan" value={link}
      readOnly onFocus={event => event.currentTarget.select()} />}
  </div>
}

export function Multiplayer({ view, exit, inviteCode }: {
  readonly view: ReturnType<typeof engine>
  readonly exit: () => void
  readonly inviteCode: string | null
}) {
  const [room, setRoom] = useState<Room | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [phone, setPhone] = useState<HostState | null>(null)
  const [phoneOpen, setPhoneOpen] = useState(false)
  const session = useRef<ReturnType<typeof lanSession> | null>(null)
  const input = useRef<ReturnType<typeof lanInput> | null>(null)
  const remote = useRef<ReturnType<typeof host> | null>(null)
  const sent = useRef('')
  const phoneButton = useRef<HTMLButtonElement>(null)
  const own = room?.type === 'race' ? room.players.find(player => player.id === room.you) : undefined

  useEffect(() => () => {
    remote.current?.close()
    input.current?.close()
    session.current?.close()
    view.live(null)
  }, [view])

  function disconnectPhone() {
    remote.current?.close()
    remote.current = null
    sent.current = ''
    setPhone(null)
    setPhoneOpen(false)
  }

  function startPhone() {
    remote.current?.close()
    sent.current = ''
    remote.current = host(state => {
      if (state.phase === 'waiting' || state.phase === 'offline' || state.phase === 'expired') sent.current = ''
      setPhone(state)
    }, { multiplayer: true })
  }

  function connect(name: string, code?: string) {
    if (session.current) return
    setError('')
    setBusy(true)
    let driving = false
    let displayed: LiveRace | undefined
    let lastDraw = 0
    const next = lanSession(code ? { type: 'join', name, code } : { type: 'create', name }, update => {
      if (!displayed) setBusy(false)
      if (update.type !== 'race') {
        setRoom(update)
        return
      }
      view.live(update)
      const driver = update.players.find(player => player.id === update.you)
      const previousDriver = displayed?.players.find(player => player.id === update.you)
      const now = performance.now()
      if (!displayed || update.trackId !== displayed.trackId || now - lastDraw >= 100 || update.players.length !== displayed.players.length
        || driver?.notice !== previousDriver?.notice
        || update.players.some((player, index) => {
          const previous = displayed?.players[index]
          return !previous || player.id !== previous.id || player.finished !== previous.finished
            || player.lap !== previous.lap || player.count !== previous.count
        })) {
        displayed = update
        lastDraw = now
        setRoom(update)
      }
      driving = driver !== undefined && !driver.finished
      if (driving && driver) {
        remote.current?.pose({ ...driver, trackId: update.trackId })
        input.current ??= lanInput(() => driving, local => {
          const controls = remote.current?.read() ?? local
          const seq = next.send(controls)
          if (seq !== undefined) view.predict(controls, seq)
        })
        const status = driver.count >= 0 ? 'COUNTDOWN' : 'RACING'
        const key = `${status}:${driver.lap}:${driver.count}`
        if (sent.current !== key && remote.current?.raceState(status, driver.lap, driver.time,
          driver.count >= 0 ? driver.count : undefined)) sent.current = key
      } else {
        input.current?.close()
        input.current = null
        if (remote.current) disconnectPhone()
      }
    }, (reason, closed) => {
      setError(reason)
      setBusy(false)
      if (!closed) return
      driving = false
      disconnectPhone()
      input.current?.close()
      input.current = null
      session.current = null
      view.live(null)
      setRoom(previous => previous?.type === 'race' && previous.players.some(player => player.id === previous.you && player.finished) ? previous : null)
    })
    session.current = next
  }

  if (!room) return <Entry connect={connect} exit={exit} error={error} busy={busy} inviteCode={inviteCode} />
  function dismissPhonePanel() {
    setPhoneOpen(false)
    phoneButton.current?.focus()
  }
  const phoneControl = <button ref={phoneButton} aria-expanded={phoneOpen} onClick={() => {
    if (!remote.current) startPhone()
    setPhoneOpen(true)
  }}>Hubungkan HP</button>
  const phonePanel = phoneOpen && <PhonePanel phone={phone} inRace={room.type === 'race'} close={dismissPhonePanel}
    disconnect={() => { disconnectPhone(); phoneButton.current?.focus() }} retry={startPhone}
    approve={approved => remote.current?.approve(approved)} />
  if (room.type === 'lobby') {
    const hosting = room.players[0]?.id === room.you
    return <><div className="overlay" inert={phoneOpen}><section className="lan-panel">
      <div className="route">{trackNames[room.trackId]} · Multiplayer</div>
      <h2>Ruang balapan</h2>
      <label htmlFor="lan-code">Kode room</label><output id="lan-code">{room.code}</output>
      <p>Bagikan link undangan atau kode enam digit ke pemain lain di room ini.</p>
      {hosting && <LobbyInvite key={room.code} code={room.code} />}
      <ul className="lan-roster" aria-label="Pemain di room">
        {room.players.map((player, index) => <li key={player.id}>
          <span>{player.name}{player.id === room.you && ' (Anda)'} · {cars[player.carId]?.name}</span>{index === 0 && <small>Host</small>}
        </li>)}
      </ul>
      <p className="local" role="status">{room.players.length}/4 pemain · {hosting
        ? room.players.length < 2 ? 'Menunggu satu pemain lagi.' : 'Siap balapan.'
        : 'Menunggu host memulai balapan.'}</p>
      {error && <p className="entry-error" role="alert">{error}</p>}
      <p className="local" role="status">{phoneStatus(phone)}</p>
      <div className="actions">
        {hosting && <button className="primary" disabled={room.players.length < 2} onClick={() => {
          setError('')
          session.current?.start()
        }}>Mulai balapan</button>}
        {phoneControl}
        <button className="back" onClick={exit}>Menu utama</button>
      </div>
    </section></div>{phonePanel}</>
  }
  if (!own) return null

  const standings = [...room.players].sort((a, b) => Number(b.finished) - Number(a.finished)
    || (a.finished && b.finished ? a.time - b.time : b.passed - a.passed) || a.id - b.id)
  if (own.finished) return <div className="overlay"><section className="lan-panel">
    <Results data={own} trackId={room.trackId} />
    <h3>Hasil multiplayer</h3>
    <ol className="lan-roster" aria-label="Hasil multiplayer">
      {standings.map((player, index) => <li key={player.id}>
        <span>{index + 1}. {player.name}{player.id === room.you && ' (Anda)'}</span>
        {player.finished ? <time>{clock(player.time)}</time> : <small>Masih balapan</small>}
      </li>)}
    </ol>
    {error && <p className="entry-error" role="status">{error}</p>}
    <div className="actions"><button className="primary" onClick={exit}>Menu utama</button></div>
  </section></div>

  return <><div className="hud lan-hud" inert={phoneOpen}>
    <div className="board lap">LAP {own.lap}/3<small>{trackNames[room.trackId]} · <time>{clock(own.time)}</time></small></div>
    <div className="lan-instruments">
      <div className="board speed"><strong>{own.kmh}</strong> km/h
        <small>NITRO <progress max="1" value={own.nitro} aria-label="Nitro" /></small>
      </div>
      <Stats view={view} session={session} phone={phone} />
      <Minimap trackId={room.trackId} x={own.x} z={own.z} />
    </div>
    <ol className="board lan-roster" aria-label="Posisi pemain">
      {standings.map((player, index) => <li key={player.id}>
        <span>{index + 1}. {player.name}{player.id === room.you && ' (Anda)'}</span>
        <small>{player.finished ? 'Finis' : `Lap ${player.lap}/3`}</small>
      </li>)}
    </ol>
    {own.count >= 0 ? <strong className="count" role="status">{own.count || 'GO!'}</strong>
      : (own.notice || error) && <div className="board alert" role="status">{error || own.notice}</div>}
    <div className="lan-exit"><button onClick={exit}>Keluar balapan</button></div>
    <div className="lan-phone">
      <small className="board" role="status">{phoneStatus(phone)}</small>
      {phoneControl}
    </div>
    <TouchPad input={input} />
  </div>{phonePanel}</>
}
