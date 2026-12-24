import type { PointerEvent, RefObject } from 'react'
import type { Control, lanInput } from './lan-input.ts'

export function TouchPad({ input }: { readonly input: RefObject<ReturnType<typeof lanInput> | null> }) {
  function key(control: Control, label: string) {
    const release = (event: PointerEvent<HTMLButtonElement>) => input.current?.release(event.pointerId)
    return <button type="button" tabIndex={-1} data-control={control}
      onPointerDown={event => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        input.current?.hold(event.pointerId, control)
      }} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
      onContextMenu={event => event.preventDefault()}>{label}</button>
  }
  return <div className="lan-pad" aria-label="Kontrol sentuh" role="group">
    <div>{key('drift', 'Drift')}{key('reset', 'Reset')}{key('left', 'Kiri')}{key('right', 'Kanan')}</div>
    <div>{key('nitro', 'Nitro')}{key('brake', 'Rem')}{key('gas', 'Gas')}</div>
  </div>
}
