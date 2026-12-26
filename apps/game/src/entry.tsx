import { useState } from 'react'
import { Garage } from './garage.tsx'

export interface EntryProps {
  connect: (name: string, code?: string) => void
  exit: () => void
  error: string
  busy: boolean
  readonly inviteCode: string | null
}

export function Entry({ connect, exit, error, busy, inviteCode }: EntryProps) {
  const [name, setName] = useState('')
  const [code, setCode] = useState(inviteCode ?? '')
  const nameOk = name.trim().length >= 1 && name.length <= 16
  const joinOk = /^\d{6}$/.test(code)

  return (
    <div className="overlay">
      <section className="garage-entry" aria-busy={busy || undefined}>
        <div className="route">Sirkuit Arunika · Multiplayer</div>
        <h2>Balapan bersama</h2>
        <div className="garage-entry-layout">
          <Garage />
        <form className="entry" onSubmit={e => {
          e.preventDefault()
          if (!busy && nameOk && (joinOk || !code)) connect(name.trim(), joinOk ? code : undefined)
        }}>
          <label htmlFor="entry-name">Nama pemain</label>
          <input
            id="entry-name"
            className="entry-input"
            value={name}
            autoComplete="nickname"
            maxLength={16}
            placeholder="1-16 karakter"
            disabled={busy}
            onChange={e => setName(e.currentTarget.value)}
          />
          <label htmlFor="entry-code">Kode balapan</label>
          <input
            id="entry-code"
            className="entry-input entry-code"
            value={code}
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="6 digit"
            disabled={busy}
            onChange={e => setCode(e.currentTarget.value.replace(/\D/g, '').slice(0, 6))}
          />
          <div className="actions">
            <button
              type={joinOk ? 'submit' : 'button'}
              className={joinOk ? 'primary' : undefined}
              disabled={busy || !nameOk || !joinOk}
            >
              Gabung room
            </button>
            <button
              type={joinOk ? 'button' : 'submit'}
              className={joinOk ? undefined : 'primary'}
              disabled={busy || !nameOk}
              formNoValidate
              onClick={e => { e.preventDefault(); connect(name.trim()) }}
            >
              Buat room
            </button>
            <button type="button" className="back" onClick={exit}>
              Menu utama
            </button>
          </div>
          {error && <p className="entry-error" role="status">{error}</p>}
          {busy && <p className="entry-busy" role="status">Menyambung…</p>}
        </form>
        </div>
      </section>
    </div>
  )
}
