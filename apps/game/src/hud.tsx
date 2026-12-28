import { trackFor, trackNames } from './course.ts'
import type { Display } from './engine.ts'
import type { HostState } from './host.ts'

const maps = trackNames.map((_, trackId) => {
  const points = trackFor(trackId).getSpacedPoints(160)
  const xs = points.map(point => point.x), zs = points.map(point => point.z)
  const padding = 40
  const left = Math.floor(Math.min(...xs)) - padding, top = Math.floor(Math.min(...zs)) - padding
  const width = Math.ceil(Math.max(...xs)) - left + padding, height = Math.ceil(Math.max(...zs)) - top + padding
  return { outline: points.map(point => `${Math.round(point.x)},${Math.round(point.z)}`).join(' '),
    viewBox: `${left} ${top} ${width} ${height}` }
})
export function clock(seconds:number) {
  const ms = Math.round(seconds*1000)
  const two = (n:number) => String(n).padStart(2,'0')
  return `${two(Math.floor(ms/60000))}:${two(Math.floor(ms/1000)%60)}.${String(ms%1000).padStart(3,'0')}`
}

function Delta({value}:{value:number|null}) {
  if (value === null) return <small>Belum ada selisih</small>
  return <small className={value > 0 ? 'slower' : 'faster'}>Ghost {value >= 0 ? '+' : ''}{value.toFixed(3)} s</small>
}

export function Minimap({trackId,x,z}:{readonly trackId:number;readonly x:number;readonly z:number}) {
  const map = maps[trackId]
  return map && <svg className="board map" role="img" aria-label={`Posisi di ${trackNames[trackId]}`} viewBox={map.viewBox}>
    <polyline className="map-bed" points={map.outline} fill="none" vectorEffect="non-scaling-stroke" />
    <polyline className="map-line" points={map.outline} fill="none" vectorEffect="non-scaling-stroke" />
    <path d="M-32 -10h64" stroke="var(--magenta)" strokeWidth="14" />
    <circle cx={x} cy={z} r="27" fill="var(--cyan)" stroke="var(--base)" strokeWidth="10" />
  </svg>
}

export function Hud({data,room,pause}:{data:Display & {readonly trackId:number};room:HostState|null;pause:()=>void}) {
  const {lap,laps,time,count,kmh,nitro,steer,notice,delta,trackId} = data
  const weak = room?.rtt !== undefined && room.rtt > 150
  return <div className="hud">
    <div className="board lap"><span className="instrument-label">Lap</span> {lap}<span className="lap-total">/3</span><small>{trackNames[trackId]}</small><small>BEST {laps.length ? clock(Math.min(...laps)) : '--:--.---'}</small></div>
    <div className="board timing"><span className="instrument-label">Waktu balapan</span><time>{clock(time)}</time><Delta value={delta} /></div>
    <div className="connection">
      {room ? <div className="board"><span className="instrument-label">Koneksi HP</span>{room.rtt === undefined ? '...' : `${room.rtt} ms`}<small>{room.transport}</small></div>
        : <div className="board keys"><span className="instrument-label">Panduan kontrol</span>WASD / Panah<small>Shift nitro · Spasi drift · R reset</small></div>}
      <button onClick={pause}>Jeda <kbd>Esc</kbd></button>
    </div>
    {count >= 0 ? <strong className="count" role="status">{count || 'GO!'}</strong>
      : (notice || weak) && <div className="board alert" role="status">{notice || 'Koneksi lemah'}</div>}
    <Minimap trackId={trackId} x={data.x} z={data.z} />
    <svg className="board steering" viewBox="-110 -12 220 24" role="img" aria-label={`Setir ${Math.round(100*steer)}%`}>
      <path d="M-100 0H100 M0 -9V9" stroke="var(--sub)" strokeWidth="3" />
      <circle cx={steer*100} cy="0" r="8" fill="var(--cyan)" />
    </svg>
    <div className="board speed"><span className="instrument-label">Kecepatan</span><strong>{String(kmh).padStart(3, '0')}</strong> km/h
      <small>NITRO <progress max="1" value={nitro} aria-label="Nitro" /></small>
    </div>
  </div>
}

export function Results({data,trackId}:{data:Display;trackId:number}) {
  const best = Math.min(...data.laps)
  return <>
    <div className="route">{trackNames[trackId]} · Finis</div>
    <h2>{clock(data.time)}</h2>
    <div className="results">{data.laps.map((lap,i) => <div key={i}>
      Lap {i+1} <b>{lap===best && 'Terbaik'}</b> <time>{clock(lap)}</time>
    </div>)}</div>
    {data.delta !== null && <p><Delta value={data.delta} /></p>}
    {data.record && <p className="faster">Rekor baru! Ghost tersimpan di browser ini.</p>}
    {data.notice && <p>{data.notice}</p>}
  </>
}
