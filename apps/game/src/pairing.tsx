import { useEffect, useRef, useState } from 'react'

import QRCode from 'qrcode'

export function Pairing({ url, code, multiplayer }: { readonly url: string; readonly code: string; readonly multiplayer?: boolean }) {
  const qr = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (qr.current) void QRCode.toCanvas(qr.current, url, { width: 216, margin: 4 }).catch(() => setFailed(true))
  }, [url])
  return <>
    <div className="pair">
      {!failed && <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Buka pengendali di tab baru">
        <canvas ref={qr} aria-label="QR untuk menghubungkan HP" />
      </a>}
      <div><label htmlFor="code">{multiplayer ? 'Kode setir' : 'Kode room'}</label><output id="code">{code}</output>
        <p>{!failed && 'Pindai QR atau '}buka <a href="/controller" target="_blank" rel="noopener noreferrer">{location.host}/controller</a> dan masukkan kode.</p>
        {multiplayer && <p>Untuk mobil Anda saja. Jangan bagikan QR atau kode setir.</p>}
      </div>
    </div>
    {location.protocol === 'http:' && <p className="local">Sensor gerak HP perlu HTTPS tepercaya. Di HTTP, gunakan Setir Sentuh.</p>}
    {location.hostname === '127.0.0.1' && <p className="local">Hanya PC ini. Untuk HP, buka game lewat HTTPS di alamat Wi-Fi PC.</p>}
  </>
}

export function Approval({ approve }: { readonly approve: (approved: boolean) => void }) {
  return <><button className="primary" onClick={() => approve(true)}>Izinkan</button>
    <button onClick={() => approve(false)}>Tolak</button></>
}
