/// <reference types="vite/client" />
import { useEffect, useId, useRef, useState } from 'react'
import * as T from 'three'
import { makeCar } from './car.ts'
import { cars } from './profiles.ts'
import { readSelection, writeSelection, type Selection } from './selection.ts'
import './garage.css'

const number = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
const motion = '(prefers-reduced-motion: reduce)'
const turn = Math.PI * 2

function CarPreview({ carId, color }: Selection) {
  const stage = useRef<HTMLDivElement>(null)
  const preview = useRef<{
    play: (running: boolean) => void
    step: () => void
    replace: (selection: Selection) => void
  } | null>(null)
  const angle = useRef(Math.PI * .22)
  const [running, setRunning] = useState(() => !window.matchMedia(motion).matches)
  const [available, setAvailable] = useState(true)

  useEffect(() => {
    const preference = window.matchMedia(motion)
    const sync = () => setRunning(!preference.matches)
    preference.addEventListener('change', sync)
    return () => preference.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const host = stage.current
    if (!host) return
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true })
    if (!context) {
      setAvailable(false)
      return
    }

    const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    const scene = new T.Scene()
    const camera = new T.PerspectiveCamera(32, 1, .1, 40)
    let body: T.Group | undefined
    const key = new T.DirectionalLight(0xffffff, 2.6)
    key.position.set(-3, 6, -4)
    const rim = new T.DirectionalLight(0xffffff, 1.4)
    rim.position.set(4, 3, 5)
    scene.add(key, rim, new T.AmbientLight(0xffffff, 1.5))
    host.append(canvas)

    let frame = 0
    let previous = 0
    let playing = false
    let visible = false
    const draw = () => {
      if (body) body.rotation.y = angle.current
      renderer.render(scene, camera)
    }
    const animate = (now: number) => {
      if (previous) angle.current = (angle.current + Math.min(now - previous, 50) * turn / 11000) % turn
      previous = now
      draw()
      frame = requestAnimationFrame(animate)
    }
    const syncFrames = () => {
      cancelAnimationFrame(frame)
      previous = 0
      if (playing && visible && !document.hidden) frame = requestAnimationFrame(animate)
    }
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host
      if (!width || !height) return
      camera.aspect = width / height
      camera.position.set(0, 2.9, -7 / Math.min(camera.aspect, 1.4) * 1.4)
      camera.lookAt(0, .65, 0)
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      draw()
    }
    const releaseCar = () => {
      if (!body) return
      scene.remove(body)
      const resources = new Set<T.BufferGeometry | T.Material>()
      body.traverse(part => {
        if (part instanceof T.Mesh) {
          resources.add(part.geometry)
          const materials: T.Material | readonly T.Material[] = part.material
          if (materials instanceof T.Material) resources.add(materials)
          else for (const material of materials) resources.add(material)
        }
      })
      for (const resource of resources) resource.dispose()
    }
    preview.current = {
      play: value => { playing = value; syncFrames() },
      step: () => { angle.current = (angle.current + turn / 8) % turn; draw() },
      replace: selection => {
        releaseCar()
        body = makeCar(selection.color, selection.carId).body
        scene.add(body)
        draw()
      },
    }
    const resizeObserver = new ResizeObserver(resize)
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false
      syncFrames()
    })
    resizeObserver.observe(host)
    visibilityObserver.observe(host)
    document.addEventListener('visibilitychange', syncFrames)
    resize()

    return () => {
      preview.current = null
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      visibilityObserver.disconnect()
      document.removeEventListener('visibilitychange', syncFrames)
      releaseCar()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [])

  useEffect(() => { preview.current?.replace({ carId, color }) }, [carId, color])
  useEffect(() => { preview.current?.play(running) }, [running])

  return <div className="garage-preview">
    <div className="garage-stage" ref={stage} aria-hidden="true" />
    {available ? <div className="garage-preview-controls">
      <button type="button" onClick={() => setRunning(!running)}>
        {running ? 'Jeda putaran' : 'Putar otomatis'}
      </button>
      <button type="button" onClick={() => { setRunning(false); preview.current?.step() }}>Putar 45°</button>
    </div> : <p className="garage-preview-controls" role="status">Pratinjau 3D tidak tersedia.</p>}
  </div>
}

export function Garage() {
  const id = useId()
  const [selection, setSelection] = useState(readSelection)
  const car = cars[selection.carId] ?? cars[0]

  function select(next: Selection) {
    writeSelection(next)
    setSelection(next)
  }

  return <div className="garage" role="region" aria-labelledby={`${id}-title`}>
    <header className="garage-heading">
      <h3 id={`${id}-title`}>Garasi</h3>
      <span>Pratinjau 360°</span>
    </header>
    <CarPreview {...selection} />
    <div className="garage-fields">
      <div>
        <label htmlFor={`${id}-car`}>Mobil</label>
        <select className="entry-input" id={`${id}-car`} value={selection.carId}
          onChange={event => select({ ...selection, carId: Number(event.currentTarget.value) })}>
          {cars.map((profile, index) => <option key={profile.name} value={index}>{profile.name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${id}-color`}>Warna</label>
        <input className="entry-input" id={`${id}-color`} type="color"
          value={`#${selection.color.toString(16).padStart(6, '0')}`}
          onChange={event => select({ ...selection, color: Number.parseInt(event.currentTarget.value.slice(1), 16) })} />
      </div>
    </div>
    <dl className="garage-stats">
      <div><dt>Kecepatan maks.</dt><dd>{number.format(car.topSpeed)} km/jam</dd></div>
      <div><dt>0–100 km/jam</dt><dd>{number.format(car.zeroTo100)} dtk</dd></div>
      <div><dt>Kendali</dt><dd>{car.handling}/100</dd></div>
      <div><dt>Cengkeraman</dt><dd>{car.grip}/100</dd></div>
      <div><dt>Penggerak</dt><dd>{car.drive}</dd></div>
    </dl>
  </div>
}
