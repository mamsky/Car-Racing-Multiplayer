import { track } from './course.ts'
import type { Display } from './engine.ts'
import type { HostState } from './host.ts'

const outline = track.getSpacedPoints(160).map(p => `${Math.round(p.x)},${Math.round(p.z)}`).join(' ')
export function clock(seconds:number) {
  const ms = Math.round(seconds*1000)
  const two = (n:number) => String(n).padStart(2,'0')
  return `${two(Math.floor(ms/60000))}:${two(Math.floor(ms/1000)%60)}.${String(ms%1000).padStart(3,'0')}`
}

function Delta({value}:{value:number|null}) {
  if (value === null) return <small>Belum ada selisih</small>
  return <small className={value > 0 ? 'slower' : 'faster'}>Ghost {value >= 0 ? '+' : ''}{value.toFixed(3)} s</small>
}

export function Hud({data,room,pause}:{data:Display;room:HostState|null;pause:()=>void}) {
  const {lap,laps,time,count,kmh,nitro,steer,notice,delta} = data
  const weak = room?.rtt !== undefined && room.rtt > 150
  return <div className="hud">
    <div className="board lap">LAP {lap}/3<small>BEST {laps.length ? clock(Math.min(...laps)) : '--:--.---'}</small></div>
    <div className="board timing"><time>{clock(time)}</time><Delta value={delta} /></div>
    <div className="connection">
      {room ? <div className="board">HP · {room.rtt === undefined ? '...' : `${room.rtt} ms`}<small>{room.transport}</small></div>
        : <div className="board keys">WASD / Panah<small>Shift nitro · Spasi drift · R reset</small></div>}
      <button onClick={pause}>Jeda <kbd>Esc</kbd></button>
    </div>
    {count >= 0 ? <strong className="count" role="status">{count || 'GO!'}</strong>
      : (notice || weak) && <div className="board alert" role="status">{notice || 'Koneksi lemah'}</div>}
    <svg className="board map" role="img" aria-label="Posisi di Sirkuit Arunika" viewBox="-75 -285 520 625">
      <polyline points={outline} fill="none" stroke="currentColor" strokeWidth="16" />
      <path d="M-32 -10h64" stroke="var(--lime)" strokeWidth="14" />
      <circle cx={data.x} cy={data.z} r="27" fill="var(--lime)" stroke="var(--base)" strokeWidth="10" />
    </svg>
    <svg className="board steering" viewBox="-110 -12 220 24" role="img" aria-label={`Setir ${Math.round(100*steer)}%`}>
      <path d="M-100 0H100 M0 -9V9" stroke="var(--sub)" strokeWidth="3" />
      <circle cx={steer*100} cy="0" r="8" fill="var(--lime)" />
    </svg>
    <div className="board speed"><strong>{kmh}</strong> km/h
      <small>NITRO <progress max="1" value={nitro} aria-label="Nitro" /></small>
    </div>
  </div>
}

export function Results({data}:{data:Display}) {
  const best = Math.min(...data.laps)
  return <>
    <div className="route">Sirkuit Arunika · Finis</div>
    <h2>{clock(data.time)}</h2>
    <div className="results">{data.laps.map((lap,i) => <div key={i}>
      Lap {i+1} <b>{lap===best && 'Terbaik'}</b> <time>{clock(lap)}</time>
    </div>)}</div>
    {data.delta !== null && <p><Delta value={data.delta} /></p>}
    {data.record && <p className="faster">Rekor baru! Ghost tersimpan di browser ini.</p>}
    {data.notice && <p>{data.notice}</p>}
  </>
}
