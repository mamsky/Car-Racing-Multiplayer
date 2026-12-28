import * as T from 'three'
import { postprocessing } from './post.ts'
import { roadReflection } from './reflection.ts'

const presets = {
  low: { dpr: 1, skyWidth: 128, shadow: 0, mirrorScale: 0 },
  medium: { dpr: 1.25, skyWidth: 256, shadow: 512, mirrorScale: 0 },
  high: { dpr: 1.5, skyWidth: 256, shadow: 1024, mirrorScale: .32 },
  ultra: { dpr: 2, skyWidth: 512, shadow: 2048, mirrorScale: .44 },
} as const
type Quality = keyof typeof presets
const qualityKey = 'tiltracer.quality'

function isQuality(value: string | null): value is Quality {
  return value === 'low' || value === 'medium' || value === 'high' || value === 'ultra'
}

export function readQuality(): Quality {
  const requested = new URLSearchParams(window.location.search).get('quality')
  const preferred = isQuality(requested) ? requested : null
  try {
    if (preferred) window.localStorage.setItem(qualityKey, preferred)
    else {
      const stored = window.localStorage.getItem(qualityKey)
      if (isQuality(stored)) return stored
    }
  } catch (error) {
    if (!(error instanceof DOMException)) throw error
  }
  return preferred ?? 'high'
}

function skyTexture(horizon: T.Color, { width, hdr }: { readonly width: number; readonly hdr: boolean }) {
  const height = width / 2
  const pixels = hdr ? new Uint16Array(width * height * 4) : new Uint8Array(width * height * 4)
  const zenith = new T.Color(0x0b1735), nadir = new T.Color(0x0d1429), clouds = new T.Color(0x324d78)
  const skyline = new T.Color(0x101b37), color = new T.Color(), light = new T.Color()
  const neon = [new T.Color(0x31caff), new T.Color(0xff5cbb), new T.Color(0x7f91ff)]
  const { smoothstep, euclideanModulo } = T.MathUtils
  const encode = hdr ? T.DataUtils.toHalfFloat : (value: number) => Math.round(255 * Math.min(1, value))
  const alpha = encode(1)
  for (let row = 0; row < height; row++) {
    const latitude = ((row + .5) / height - .5) * Math.PI
    const elevation = Math.sin(latitude)
    for (let column = 0; column < width; column++) {
      const azimuth = (column + .5) / width
      const longitude = azimuth * 2 * Math.PI
      color.copy(horizon).lerp(elevation < 0 ? nadir : zenith, Math.sqrt(Math.abs(elevation)))
      const billows = Math.sin(5 * longitude + elevation * 23 + Math.sin(3 * longitude))
        + .55 * Math.sin(11 * longitude - elevation * 47)
      color.lerp(clouds, .37 * smoothstep(billows, -.45, 1.25) * smoothstep(elevation, .03, .16)
        * (1 - smoothstep(elevation, .40, .83)))
      const block = Math.floor(azimuth * 48)
      const roof = .032 + .083 * euclideanModulo(Math.sin(block * 78.23) * 4375.7, 1)
      const silhouette = smoothstep(elevation, -.09, -.02) * (1 - smoothstep(elevation, roof - .007, roof + .007))
      color.lerp(skyline, silhouette * .85)
      for (const [index, tint] of neon.entries()) {
        const azimuthGlow = Math.max(0, Math.cos(longitude - index * 2.1 - .4))
        const haze = Math.exp(-Math.abs(elevation - .04) * 16) * azimuthGlow ** 9
        const signs = Math.exp(-((elevation - .075) ** 2) * 2300) * azimuthGlow ** 85
        color.add(light.copy(tint).multiplyScalar(.13 * haze + 3.2 * signs))
      }
      const index = (row * width + column) * 4
      pixels[index] = encode(color.r)
      pixels[index + 1] = encode(color.g)
      pixels[index + 2] = encode(color.b)
      pixels[index + 3] = alpha
    }
  }
  const texture = new T.DataTexture(pixels,width,height,T.RGBAFormat,hdr ? T.HalfFloatType : T.UnsignedByteType)
  texture.colorSpace = T.LinearSRGBColorSpace
  texture.mapping = T.EquirectangularReflectionMapping
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.wrapS = T.RepeatWrapping
  texture.needsUpdate = true
  return texture
}

const shadowRadius = 18

export function graphics(canvas: HTMLCanvasElement, scene: T.Scene) {
  const quality = readQuality(), preset = presets[quality]
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  const hdr = renderer.extensions.has('EXT_color_buffer_float')
  const fullQuality = preset.mirrorScale > 0
  const post = hdr && quality !== 'low' ? postprocessing(renderer, scene, fullQuality) : undefined
  const environment = skyTexture(new T.Color(0x314a78), { width: preset.skyWidth, hdr })
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  renderer.shadowMap.type = T.PCFShadowMap
  const environmentIntensity = scene.environmentIntensity
  scene.environmentIntensity = .54

  let sun: T.DirectionalLight | undefined
  let courseBackground: T.Scene['background'] = null
  let courseEnvironment: T.Scene['environment'] = null
  let restoreLighting: (() => void) | undefined
  let reflection: ReturnType<typeof roadReflection>
  let adaptiveScale = 1
  let shadowSize = preset.shadow > 0 ? Math.min(preset.shadow,renderer.capabilities.maxTextureSize) : 0
  const sunOffset = new T.Vector3()
  const bufferSize = new T.Vector2()
  const spill = new T.PointLight(0xffc491, 0, 18, 2)
  const cool = new T.Color(0x65b9ff), warm = spill.color.clone()

  function resizeReflection() {
    if (!reflection) return
    if (adaptiveScale < .9) {
      reflection.fallback()
      reflection.resize(1, 1)
      return
    }
    renderer.getDrawingBufferSize(bufferSize)
    const factor = Math.min(preset.mirrorScale, renderer.capabilities.maxTextureSize / Math.max(1, bufferSize.x, bufferSize.y))
    reflection.resize(Math.max(1, Math.floor(bufferSize.x * factor)), Math.max(1, Math.floor(bufferSize.y * factor)))
  }

  function setShadow() {
    renderer.shadowMap.enabled = shadowSize > 0
    if (!sun) return
    sun.castShadow = shadowSize > 0
    if (sun.shadow.mapSize.x === shadowSize) return
    sun.shadow.dispose()
    sun.shadow.map = null
    sun.shadow.mapSize.setScalar(shadowSize)
  }

  function detachCourse() {
    reflection?.dispose()
    reflection = undefined
    restoreLighting?.()
    restoreLighting = undefined
    spill.removeFromParent()
    if (scene.background === environment) scene.background = courseBackground
    if (scene.environment === environment) scene.environment = courseEnvironment
    courseBackground = null
    sun?.shadow.dispose()
    if (sun) sun.shadow.map = null
    sun = undefined
  }

  return {
    renderer,
    draw(camera: T.PerspectiveCamera, speed: number) {
      if (adaptiveScale >= .9) reflection?.draw(camera)
      if (post?.draw(camera, speed)) return
      renderer.render(scene, camera)
    },
    attachCourse() {
      detachCourse()
      const light = scene.getObjectByProperty('type','DirectionalLight')
      if (!(light instanceof T.DirectionalLight)) return
      sun = light
      courseBackground = scene.background
      courseEnvironment = scene.environment
      const courseFog = scene.fog
      const haze = courseFog instanceof T.FogExp2 ? T.MathUtils.clamp(courseFog.density * 1.2, .0038, .007) : .0047
      const fog = new T.FogExp2(0x293d62, haze)
      const fill = scene.getObjectByProperty('type', 'HemisphereLight')
      const oldSun = { color: sun.color.clone(), intensity: sun.intensity, position: sun.position.clone() }
      const oldFill = fill instanceof T.HemisphereLight
        ? { color: fill.color.clone(), ground: fill.groundColor.clone(), intensity: fill.intensity, layers: fill.layers.mask }
        : undefined
      restoreLighting = () => {
        if (scene.fog === fog) scene.fog = courseFog
        light.color.copy(oldSun.color)
        light.intensity = oldSun.intensity
        light.position.copy(oldSun.position)
        if (fill instanceof T.HemisphereLight && oldFill) {
          fill.color.copy(oldFill.color)
          fill.groundColor.copy(oldFill.ground)
          fill.intensity = oldFill.intensity
          fill.layers.mask = oldFill.layers
        }
      }
      scene.fog = fog
      sun.color.setHex(0xadcaff)
      sun.intensity = 1.16
      if (fill instanceof T.HemisphereLight) {
        fill.color.setHex(0x8caaff)
        fill.groundColor.setHex(0x49496b)
        fill.intensity = 1.45
        fill.layers.enable(2)
      }
      scene.add(spill)
      scene.background = environment
      if (hdr) scene.environment = environment
      const road = scene.getObjectByName('wet-road')
      if (hdr && fullQuality && road instanceof T.Mesh) {
        reflection = roadReflection(road, renderer, scene)
        resizeReflection()
      }
      sunOffset.copy(sun.position).normalize().multiplyScalar(2 * shadowRadius)
      Object.assign(sun.shadow.camera, {
        left:-shadowRadius, right:shadowRadius, top:shadowRadius, bottom:-shadowRadius,
        near:.5, far:4 * shadowRadius,
      })
      sun.shadow.camera.updateProjectionMatrix()
      sun.shadow.normalBias = .035
      sun.shadow.bias = -.0003
      setShadow()
    },
    detachCourse,
    resize(scale: number) {
      adaptiveScale = scale
      shadowSize = Math.min(preset.shadow / (scale <= .7 ? 2 : 1),renderer.capabilities.maxTextureSize)
      setShadow()
      renderer.setPixelRatio(Math.min(preset.dpr,window.devicePixelRatio) * scale)
      renderer.setSize(window.innerWidth,window.innerHeight,false)
      resizeReflection()
      post?.resize(scale)
    },
    follow(position: T.Vector3) {
      const lamp = .5 + .5 * Math.sin(position.x * .14 + position.z * .19)
      spill.position.set(position.x + Math.cos(position.z * .12) * 5, 5.4, position.z + 3)
      spill.color.copy(warm).lerp(cool, lamp)
      spill.intensity = 18 + 49 * lamp * lamp
      if (!sun?.castShadow) return
      sun.target.position.set(position.x,0,position.z)
      sun.target.updateMatrixWorld()
      sun.position.copy(sun.target.position).add(sunOffset)
    },
    dispose() {
      detachCourse()
      post?.dispose()
      environment.dispose()
      spill.dispose()
      scene.environmentIntensity = environmentIntensity
      renderer.dispose()
    },
  }
}
