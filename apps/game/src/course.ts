import * as T from 'three'
import { installBeacons } from './beacons.ts'
import { city, districts } from './city.ts'

const layouts = [
  [[54,-211],[193,-237],[295,-173],[257,-85],[138,-27],[172,79],[343,120],[382,226],[251,293],[80,263]],
  [[30,-225],[155,-267],[335,-267],[410,-198],[410,-52],[347,20],[212,20],[167,92],[240,207],[157,283],[46,256]],
  [[65,-230],[175,-276],[265,-212],[212,-111],[112,-83],[116,8],[255,47],[306,149],[268,256],[149,310],[35,249]],
  [[-68,-204],[-191,-221],[-330,-165],[-403,-47],[-419,89],[-361,210],[-210,272],[-67,244]],
  [[45,-231],[192,-286],[351,-248],[484,-116],[458,44],[341,86],[238,47],[164,100],[244,235],[164,303],[50,257]],
  [[-44,-226],[-174,-264],[-305,-229],[-326,-120],[-230,-55],[-135,-28],[-149,75],[-290,116],[-317,223],[-176,279],[-42,248]],
] as const

function makeTrack(bends: readonly (readonly [number, number])[]) {
  const points = [[0,0],[0,-120],...bends,[0,140]] as const
  const curve = new T.CatmullRomCurve3(points.map(([x,z]) => new T.Vector3(x,0,z)), true)
  curve.arcLengthDivisions = 2048
  return curve
}

export const track = makeTrack(layouts[0])
const tracks = [track, ...layouts.slice(1).map(makeTrack)] as const
export const trackNames = ['Arunika Circuit', 'Neon Metropolis', 'Sakura Mountain', 'Sunset Coast', 'Desert Storm', 'Alpine Forest']

export function trackFor(trackId: number): T.CatmullRomCurve3 {
  return tracks[trackId] ?? track
}

export function nextTrack(previous: number): number {
  const count = tracks.length
  return Number.isInteger(previous) && previous >= 0 && previous < count
    ? (previous + 1 + Math.floor(Math.random() * (count - 1))) % count
    : Math.floor(Math.random() * count)
}

const grid = { ink: 0xf6faf9, dark: 0x202731, z: -10 } as const
const paving = { halfWidth: 5.9, color: 0x414751, line: 0xfaf9dd, shoulder: 0x677574, kerb: 0xff4c32, repeatMeters: 12 } as const
const braking = { distance: 50, spacing: 85, probe: 9, turn: .19, offset: 12, width: 2.4, height: 1.25, elevation: 2.1 } as const

function tile(data: Uint8Array, size: number, colorSpace: string = T.NoColorSpace, anisotropy = 4) {
  const texture = new T.DataTexture(data, size, size)
  texture.colorSpace = colorSpace
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  return texture
}

function noise(u: number, v: number, period: number) {
  const x = u * period, y = v * period, left = Math.floor(x), bottom = Math.floor(y)
  const hash = (column: number, row: number) => {
    const key = Math.imul((column % period + period) % period + 1, 0x69af31) ^
      Math.imul((row % period + period) % period + 1, 0x1b873593)
    return ((Math.imul(key ^ (key >>> 13), 0x85ebca6b) >>> 0) / 4294967296) - .5
  }
  const blend = (value: number) => value * value * (3 - 2 * value)
  const across = blend(x - left), along = blend(y - bottom)
  return T.MathUtils.lerp(T.MathUtils.lerp(hash(left, bottom), hash(left + 1, bottom), across),
    T.MathUtils.lerp(hash(left, bottom + 1), hash(left + 1, bottom + 1), across), along)
}

function asphaltMaps(district: typeof districts[number]) {
  const size = 256
  const albedo = new Uint8ClampedArray(size * size * 4), surface = new Uint8ClampedArray(albedo.length)
  const normal = new Uint8ClampedArray(albedo.length), reflections = new Uint8ClampedArray(albedo.length)
  const height = new Float32Array(size * size)
  const base = new T.Color(paving.color).getRGB(new T.Color(), T.SRGBColorSpace)
  const warm = new T.Color(district.rival).getRGB(new T.Color(), T.SRGBColorSpace)
  const cool = new T.Color(district.neon).getRGB(new T.Color(), T.SRGBColorSpace)
  let seed = 17
  for (let row = 0; row < size; row++) {
    const v = row / size, phase = v * 2 * Math.PI
    for (let column = 0; column < size; column++) {
      const pixel = row * size + column, index = pixel * 4, u = column / size
      seed = seed * 16807 % 2147483647
      const grain = seed / 2147483647 - .5
      const aggregate = noise(u, v, 128), patch = noise(u, v, 9)
      const across = u - .5 - .012 * Math.sin(phase)
      const tread = (Math.abs(across) - .16) / .065
      const wear = Math.exp(-(tread ** 2)) * (.8 + .2 * Math.cos(phase * 2))
      const skid = Math.max(0, 1 - Math.abs(u - .37 - .025 * Math.sin(phase * 2)) * 160) *
        T.MathUtils.smoothstep(Math.sin(phase + .7), .15, .85)
      const split = .52 + noise(u, .38, 14) * .16 + noise(u, .38, 77) * .033
      const crack = Math.max(0, 1 - Math.abs(v - split) * 410) * T.MathUtils.smoothstep(Math.sin(u * 2 * Math.PI), -.5, .7)
      const water = T.MathUtils.smoothstep(patch + noise(u, v, 4) * .7, -.09, .21)
      const variation = grain * 20 + aggregate * 36 + patch * 19 - wear * 17 - skid * 25 - crack * 35 - water * 23
      albedo[index] = base.r * 255 + variation
      albedo[index + 1] = base.g * 255 + variation
      albedo[index + 2] = base.b * 255 + variation
      albedo[index + 3] = surface[index + 3] = 255
      surface[index] = 233 + aggregate * 38 - grain * 20 - crack * 74
      surface[index + 1] = 179 - water * 156 + aggregate * 18
      height[pixel] = (grain * .18 + aggregate * .59) * (1 - .5 * wear) * (1 - .8 * water) - crack * .55
      const ripple = noise(u, v, 19), streak = noise(u + Math.sin(phase) * .009, .2 + Math.cos(phase) * .025, 39) + ripple * .3
      const pool = T.MathUtils.smoothstep(noise(u, v, 7) + noise(u, v, 3) * .7, -.12, .38)
      const edge = Math.min(u, 1 - u), reflected = u < .5 ? cool : warm
      const shine = (1 - T.MathUtils.smoothstep(edge, .035, .46)) * (22 + 252 * pool) *
        T.MathUtils.smoothstep(streak, .025, .38) * T.MathUtils.smoothstep(ripple + grain * .22, -.23, .24)
      reflections[index] = reflected.r * shine
      reflections[index + 1] = reflected.g * shine
      reflections[index + 2] = reflected.b * shine
      reflections[index + 3] = 255
    }
  }
  const sample = (column: number, row: number) => height[((row + size) % size) * size + (column + size) % size] ?? 0
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const x = sample(column - 1, row) - sample(column + 1, row)
      const y = sample(column, row - 1) - sample(column, row + 1)
      const scale = 127.5 / Math.sqrt(x * x + y * y + 1), index = (row * size + column) * 4
      normal[index] = 127.5 + x * scale
      normal[index + 1] = 127.5 + y * scale
      normal[index + 2] = 127.5 + scale
      normal[index + 3] = 255
    }
  }
  const bytes = (pixels: Uint8ClampedArray) => new Uint8Array(pixels.buffer)
  const emissiveMap = tile(bytes(reflections), size, T.SRGBColorSpace, 8)
  emissiveMap.repeat.y = .25
  return { map: tile(bytes(albedo), size, T.SRGBColorSpace, 8), detail: tile(bytes(surface), size), normalMap: tile(bytes(normal), size), emissiveMap }
}

function sceneryMap(pattern: (u: number, v: number, grain: number) => number) {
  const size = 128, data = new Uint8ClampedArray(size * size * 4)
  let seed = 17
  for (let index = 0; index < data.length; index += 4) {
    seed = seed * 16807 % 2147483647
    const pixel = index / 4
    const shade = pattern((pixel % size) / size, Math.floor(pixel / size) / size, seed / 2147483647 - .5)
    data[index] = data[index + 1] = data[index + 2] = shade
    data[index + 3] = 255
  }
  return tile(new Uint8Array(data.buffer), size, T.SRGBColorSpace)
}

export function course(scene: T.Scene, trackId = 0): () => void {
  const id = tracks[trackId] ? trackId : 0
  const layout = trackFor(id)
  const district = districts[id] ?? districts[0]
  const root = new T.Group()
  const previous = { background: scene.background, fog: scene.fog }
  const background = new T.Color(district.fog).multiplyScalar(.18), fog = new T.FogExp2(district.fog, .0032 + id * .00015)
  const sun = new T.DirectionalLight(0xa8c7ff, .52)
  sun.position.set(6, id === 3 ? 3 : 10, 4)
  root.add(sun, new T.HemisphereLight(0xaac5ff, district.fog, .95))
  const terrainMap = sceneryMap((u, v, grain) => 215 + grain * 34 + noise(u, v, 5) * 63 + noise(u, v, 41) * 41 +
    (id === 4 ? Math.sin((v * 26 + noise(u, v, 9)) * Math.PI * 2) * 15 : noise(u, v, 91) * 22))
  terrainMap.repeat.setScalar(96)
  const land = new T.Mesh(new T.PlaneGeometry(4000,4000), new T.MeshLambertMaterial({color: 0x232939, map: terrainMap}))
  land.rotation.x = -Math.PI / 2
  land.position.y = -.04
  root.add(land)

  const positions: number[] = [], colors: number[] = [], asphalt: number[] = [], uv: number[] = [], trimUv: number[] = []
  const steps = 640
  const length = layout.getLength()
  const repeats = 4 * Math.round(length / (4 * paving.repeatMeters))
  const centers = layout.getSpacedPoints(steps)
  const samples = centers.map((center, index) => ({center, direction: layout.getTangentAt(index / steps)}))
  const sections = samples.map(({center, direction}) => {
    const right = new T.Vector3(-direction.z,0,direction.x)
    return (offset: number) => center.clone().addScaledVector(right, offset)
  })
  const tint = new T.Color()
  sections.forEach((from,i) => {
    const to = sections[i+1]
    if (!to) return
    const start = i * repeats / steps, end = (i + 1) * repeats / steps
    const left = from(-paving.halfWidth), right = from(paving.halfWidth)
    const nextLeft = to(-paving.halfWidth), nextRight = to(paving.halfWidth)
    for (const p of [left,right,nextLeft,right,nextRight,nextLeft]) asphalt.push(p.x,0,p.z)
    uv.push(0,start,1,start,0,end,1,start,1,end,0,end)
    function strip(a: number,b: number,color: number) {
      if (!to) return
      tint.setHex(color)
      const u = from(a), v = from(b), w = to(a), x = to(b)
      trimUv.push(a,start*4,b,start*4,a,end*4,b,start*4,b,end*4,a,end*4)
      for (const p of [u,v,w,v,x,w]) {
        positions.push(p.x,0,p.z)
        colors.push(tint.r,tint.g,tint.b)
      }
    }
    for (const s of [-1,1]) {
      strip(6*s-.1,6*s+.1,paving.line)
      strip(6.5*s-.4,6.5*s+.4,i%2 ? (id === 0 ? paving.kerb : district.neon) : paving.line)
      strip(7.9*s-1,7.9*s+1,paving.shoulder)
    }
  })
  const road = new T.BufferGeometry()
  road.setAttribute('position', new T.Float32BufferAttribute(asphalt,3))
  road.setAttribute('uv', new T.Float32BufferAttribute(uv,2))
  road.computeVertexNormals()
  const { map, detail, normalMap, emissiveMap } = asphaltMaps(district)
  const roadMesh = new T.Mesh(road, new T.MeshPhysicalMaterial({ map, normalMap, aoMap: detail, roughnessMap: detail,
    bumpMap: detail, bumpScale: .025, clearcoat: .92, clearcoatRoughness: .8, clearcoatRoughnessMap: detail,
    emissive: 0xffffff, emissiveMap, emissiveIntensity: .9 }))
  roadMesh.name = 'wet-road'
  roadMesh.receiveShadow = true
  const asphaltReference = roadMesh.clone()
  asphaltReference.name = 'asphalt'
  asphaltReference.visible = false
  roadMesh.add(asphaltReference)
  const trim = new T.BufferGeometry()
  trim.setAttribute('position', new T.Float32BufferAttribute(positions,3))
  trim.setAttribute('color', new T.Float32BufferAttribute(colors,3))
  trim.setAttribute('uv', new T.Float32BufferAttribute(trimUv,2))
  trim.computeVertexNormals()
  const paintMap = sceneryMap((u, v, grain) => 248 + grain * 24 - T.MathUtils.smoothstep(noise(u, v, 36), .15, .42) * 112)
  root.add(roadMesh, new T.Mesh(trim, new T.MeshLambertMaterial({ vertexColors: true, map: paintMap })))

  const block = new T.BoxGeometry(), glow = new T.BoxGeometry(), checker = new T.BoxGeometry()
  const material = new T.MeshLambertMaterial({flatShading:true})
  const emissive = new T.MeshBasicMaterial()
  const sceneryMaterials = new Map<T.BufferGeometry, T.Material>([
    [glow, emissive], [checker, new T.MeshLambertMaterial({map: paintMap})],
  ])
  const batches = new Map<T.BufferGeometry, {matrix: T.Matrix4; color: number}[]>()
  const pose = new T.Object3D()
  function place(shape: T.BufferGeometry, color: number, size: [number,number,number],
    xyz: [number,number,number], yaw = 0) {
    pose.position.set(...xyz)
    pose.scale.set(...size)
    pose.rotation.y = yaw
    pose.updateMatrix()
    const batch = batches.get(shape) ?? []
    batch.push({matrix: pose.matrix.clone(),color})
    batches.set(shape,batch)
  }
  for (let i = 0; i < 48; i++) {
    place(checker, i%2 ? grid.ink : 0x161a1c, [.5,.014,.5], [(i%24-11.5)*.5,0,grid.z+Math.floor(i/24)*.5])
  }
  for (const s of [-1,1]) {
    place(block,grid.dark,[.65,6,.65],[s*7.6,3,grid.z])
    for (let i = 0; i < 5; i++) place(glow,district.neon,[.4,.84,.06],[s*(4.5+i*.6),5.6,-9.55])
  }
  place(block,grid.dark,[16,1.55,.8],[0,5.6,grid.z])
  place(glow,district.neon,[16,.12,.84],[0,4.88,grid.z])
  let signTexture: T.CanvasTexture | undefined
  if (typeof document !== 'undefined') {
    const board = document.createElement('canvas')
    board.width = 1024; board.height = 160
    const ctx = board.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#f6faf9'; ctx.font = 'italic bold 136px Trebuchet MS, sans-serif'
      ctx.textAlign = 'center'; ctx.fillText(id === 0 ? 'ARUNIKA' : (trackNames[id] ?? '').toUpperCase(),512,128,1000)
      signTexture = new T.CanvasTexture(board)
      const sign = new T.Mesh(new T.PlaneGeometry(8,1.25),new T.MeshBasicMaterial({map:signTexture, transparent:true}))
      sign.layers.enable(2)
      sign.position.set(0,5.6,-9.58)
      root.add(sign)
    }
  }
  const clear = (x: number, z: number, margin: number) => centers.every(point =>
    (point.x - x) ** 2 + (point.z - z) ** 2 > (9.35 + margin) ** 2)
  const probe = Math.round(braking.probe * steps / length), lead = Math.round(braking.distance * steps / length)
  const turns = samples.slice(0, steps).map((_, index) => {
    const before = samples[(index + steps - probe) % steps], after = samples[(index + probe) % steps]
    return before && after ? before.direction.angleTo(after.direction) : undefined
  })
  const corners = turns.flatMap((turn, index) => {
    const before = turns[(index + steps - 1) % steps], after = turns[(index + 1) % steps]
    if (turn === undefined || before === undefined || after === undefined) return []
    return turn >= braking.turn && turn >= before && turn > after ? [{turn, index}] : []
  })
  const marked: number[] = []
  const roadsideBoards: T.Vector3[] = []
  const digits = ['1110111', '1000101', '1000101', '1110101', '0010101', '0010101', '1110111']
  const signInk = [grid.ink, grid.dark, district.neon].map(color => [color >> 16, color >> 8 & 255, color & 255, 255])
  const boardPixels = Uint8Array.from(Array.from({length: 16 * 12}, (_, index) => {
    const column = index % 16, row = 11 - Math.floor(index / 16)
    return signInk[row < 2 ? 2 : digits[row - 3]?.[Math.floor((column - 1) / 2)] === '1' ? 0 : 1]
  }).flat())
  const brakingMap = new T.DataTexture(boardPixels, 16, 12)
  brakingMap.colorSpace = T.SRGBColorSpace
  brakingMap.generateMipmaps = true
  brakingMap.minFilter = T.LinearMipmapLinearFilter
  brakingMap.needsUpdate = true
  const boardShape = new T.PlaneGeometry(braking.width, braking.height)
  const boardMaterial = new T.MeshBasicMaterial({map: brakingMap})
  for (const {index} of corners.sort((left, right) => right.turn - left.turn)) {
    if (marked.some(corner => Math.min(Math.abs(corner - index), steps - Math.abs(corner - index)) * length / steps < braking.spacing)) continue
    const approach = (index + steps - lead) % steps
    if (Math.min(approach, steps - approach) * length / steps < braking.distance / 2) continue
    const offset = sections[approach], direction = samples[approach]?.direction
    if (!offset || !direction) continue
    const edge = [braking.offset, -braking.offset].map(offset).find(point => clear(point.x, point.z, 1.3))
    if (!edge) continue
    const board = new T.Mesh(boardShape, boardMaterial)
    board.name = 'braking board'
    board.layers.enable(2)
    board.position.set(edge.x, braking.elevation, edge.z)
    board.rotation.y = Math.atan2(-direction.x, -direction.z)
    root.add(board)
    roadsideBoards.push(edge)
    place(block,grid.dark,[.18,braking.elevation,.18],[edge.x,braking.elevation / 2,edge.z])
    marked.push(index)
  }
  const placements = []
  const count = Math.round(length / 80)
  for (let index = 0; index < count; index++) {
    const fraction = (index + .48) / count
    const origin = layout.getPointAt(fraction), direction = layout.getTangentAt(fraction)
    const roadside = new T.Vector3(-direction.z, 0, direction.x)
    const side = (index + id) % 2 === 0 ? 1 : -1
    const edge = [side, -side].map(sign => origin.clone().addScaledVector(roadside, sign * 14.5)).find(point =>
      clear(point.x, point.z, 4.1) && roadsideBoards.every(board => board.distanceToSquared(point) > 2.3 ** 2))
    if (edge) placements.push({ x: edge.x, z: edge.z, yaw: Math.atan2(-direction.x, -direction.z) })
  }
  const cityResources = city(root, layout, { id, clearings: placements })
  const disposeBeacons = installBeacons(root, placements)
  for (const [shape,batch] of batches) {
    const mesh = new T.InstancedMesh(shape, sceneryMaterials.get(shape) ?? material, batch.length)
    mesh.layers.enable(2)
    batch.forEach(({matrix,color},i) => {
      mesh.setMatrixAt(i,matrix)
      mesh.setColorAt(i,tint.setHex(color))
    })
    root.add(mesh)
  }
  scene.background = background
  scene.fog = fog
  scene.add(root)

  let active = true
  return () => {
    if (!active) return
    active = false
    root.removeFromParent()
    disposeBeacons()
    if (scene.background === background) scene.background = previous.background
    if (scene.fog === fog) scene.fog = previous.fog
    const resources = new Set<{ dispose(): void }>([block, glow, checker, material, ...cityResources,
      ...sceneryMaterials.values(), map, detail, normalMap, emissiveMap, paintMap, terrainMap,
      brakingMap, boardShape, boardMaterial])
    if (signTexture) resources.add(signTexture)
    root.traverse(object => {
      if (!(object instanceof T.Mesh)) return
      resources.add(object.geometry)
      for (const surface of Array.isArray(object.material) ? object.material : [object.material]) resources.add(surface)
      if (object instanceof T.InstancedMesh) resources.add(object)
    })
    for (const resource of resources) resource.dispose()
  }
}
