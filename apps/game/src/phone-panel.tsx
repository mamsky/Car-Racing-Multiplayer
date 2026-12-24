import type { HostState } from './host.ts'
import { Approval, Pairing } from './pairing.tsx'

export function phoneStatus(phone: HostState | null) {
  switch (phone?.phase) {
    case 'driving': return 'Setir HP aktif'
    case 'connected': return 'Tekan GAS di HP · Keyboard aktif'
    case 'waiting': case 'approval': return 'Menunggu HP · Keyboard aktif'
    case 'paused': return 'Lanjutkan di HP · Keyboard aktif'
    case 'offline': return 'HP terputus · Keyboard aktif'
    case 'expired': return 'Setir tidak tersedia · Keyboard aktif'
    case 'finished': case undefined: return 'Keyboard aktif · WASD / Panah'
  }
}

type Props = {
  readonly phone: HostState | null
  readonly inRace: boolean
  readonly close: () => void
  readonly disconnect: () => void
  readonly retry: () => void
  readonly approve: (approved: boolean) => void
}

export function PhonePanel({ phone, inRace, close, disconnect, retry, approve }: Props) {
  return <div className="overlay" onKeyDown={event => { if (event.key === 'Escape') close() }}>
    <section aria-labelledby="lan-phone-title" role="dialog" aria-modal="true">
      <h2 id="lan-phone-title">Hubungkan HP</h2>
      {inRace && <p className="local">Balapan tetap berjalan saat Anda menghubungkan HP.</p>}
      <p role="status">{phone?.hint}</p>
      {phone?.phase === 'waiting' && phone.joinUrl && <Pairing url={phone.joinUrl} code={phone.code} multiplayer />}
      <p className="local">Tanpa input HP, gunakan WASD / Panah atau tombol sentuh di game.</p>
      <div className="actions">
        {phone?.phase === 'approval' && <Approval approve={approve} />}
        {phone?.phase === 'expired' && <button className="primary" onClick={retry}>Coba lagi</button>}
        {phone && phone.phase !== 'expired' && <button onClick={disconnect}>Pakai keyboard saja</button>}
        <button className="back" onClick={close} autoFocus>Kembali</button>
      </div>
    </section>
  </div>
}
