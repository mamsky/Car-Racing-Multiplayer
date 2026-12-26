import { cars } from './profiles.ts'

export type Selection = { readonly carId: number; readonly color: number }

const key = 'teracer.garage'
const defaults = { carId: 0, color: 0xff541e } as const
let memory: Selection | undefined

export function readSelection(): Selection {
  if (memory || typeof window === 'undefined') return memory ?? { ...defaults }
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null')
    if (!stored || typeof stored !== 'object') return { ...defaults }
    const carId = 'carId' in stored ? stored.carId : undefined
    const color = 'color' in stored ? stored.color : undefined
    return {
      carId: typeof carId === 'number' && Number.isInteger(carId) && carId >= 0 && carId < cars.length
        ? carId : defaults.carId,
      color: typeof color === 'number' && Number.isInteger(color) && color >= 0 && color <= 0xffffff
        ? color : defaults.color,
    }
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof DOMException) return { ...defaults }
    throw error
  }
}

export function writeSelection(selection: Selection): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(selection))
    memory = undefined
  } catch (error) {
    if (!(error instanceof DOMException)) throw error
    memory = { ...selection }
  }
}
