import * as T from 'three'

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

const themes = [
  { sky: 0xa6daf4, fog: 0xc8e4eb, haze: .0025, land: 0x8eb565, sun: 0xffedce, key: 2.1, fill: 0xe1f5ff, ambient: 1.65, shade: 0x917563, accent: 0xc0ff52, scenery: [0x583c2e,0x216451,0x33765d,0x458761], ridge: [0x53687e,0xe9f5fe] },
  { sky: 0x11172e, fog: 0x1a2647, haze: .004, land: 0x28364a, sun: 0x82b7ff, key: .85, fill: 0xa7baff, ambient: 1.05, shade: 0x514372, accent: 0x64fce8, scenery: [0x303e58,0x536689,0xff72c6,0x64fce8], ridge: [0x354260,0x597294] },
  { sky: 0xf4d6e6, fog: 0xf2d9df, haze: .0021, land: 0x94a779, sun: 0xffecdd, key: 2.1, fill: 0xffedf2, ambient: 1.35, shade: 0x997680, accent: 0xf6a2bc, scenery: [0x6c4c54,0xeb91b0,0xf2b5c9,0xffdee1], ridge: [0x685b85,0xf5e8f7] },
  { sky: 0xfab897, fog: 0xffba94, haze: .0019, land: 0xc8a075, sun: 0xffbb76, key: 2.4, fill: 0xffdfc2, ambient: 1.4, shade: 0xad7180, accent: 0xffb56a, scenery: [0x795038,0x336651,0x4c8b59,0x65987a], ridge: [0x86495d,0xc47b72] },
  { sky: 0xd0a276, fog: 0xd0a276, haze: .0065, land: 0xaa724b, sun: 0xffc48c, key: 1.6, fill: 0xffddab, ambient: 1.45, shade: 0x895f55, accent: 0xffd991, scenery: [0x845340,0xa06242,0xc98859,0xdfa06c], ridge: [0x965738,0xc37a4c] },
  { sky: 0xb7cbd0, fog: 0xb7cbd0, haze: .009, land: 0x566f62, sun: 0xd1e9f0, key: 1.15, fill: 0xe1f4f3, ambient: 1.65, shade: 0x657270, accent: 0xb6e6de, scenery: [0x484a42,0x233e3b,0x2d5349,0x4a6b5c], ridge: [0x455a62,0xc2d8d9] },
] as const

const grid = { ink: 0xf6faf9, dark: 0x202731, z: -10 } as const

export function course(scene: T.Scene, trackId = 0): () => void {
  const id = tracks[trackId] ? trackId : 0
  const layout = trackFor(id)
  const theme = themes[id] ?? themes[0]
  const root = new T.Group()
  const previous = { background: scene.background, fog: scene.fog }
  const background = new T.Color(theme.sky), fog = new T.FogExp2(theme.fog, theme.haze)
  const sun = new T.DirectionalLight(theme.sun, theme.key)
  sun.position.set(6, id === 3 ? 3 : 10, 4)
  root.add(sun, new T.HemisphereLight(theme.fill, theme.shade, theme.ambient))
  const land = new T.Mesh(new T.PlaneGeometry(4000,4000), new T.MeshLambertMaterial({color: theme.land}))
  land.rotation.x = -Math.PI / 2
  land.position.y = -.04
  root.add(land)

  // One continuous mesh for asphalt, kerbs, white lines and shoulders.
  const positions: number[] = [], colors: number[] = []
  const steps = 640
  const centers = layout.getSpacedPoints(steps)
  const sections = centers.map((p,i) => {
    const d = layout.getTangentAt(i / steps)
    const right = new T.Vector3(-d.z,0,d.x)
    return (offset: number) => p.clone().addScaledVector(right, offset)
  })
  const tint = new T.Color()
  sections.forEach((from,i) => {
    const to = sections[i+1]
    if (!to) return
    function strip(a: number,b: number,color: number) {
      if (!to) return
      tint.setHex(color)
      const u = from(a), v = from(b), w = to(a), x = to(b)
      for (const p of [u,v,w,v,x,w]) {
        positions.push(p.x,0,p.z)
        colors.push(tint.r,tint.g,tint.b)
      }
    }
    strip(-5.9,5.9,0x414751)
    for (const s of [-1,1]) {
      strip(6*s-.1,6*s+.1,0xfaf9dd)
      strip(6.5*s-.4,6.5*s+.4,i%2 ? (id === 0 ? 0xff4c32 : theme.accent) : 0xfaf9dd)
      strip(7.9*s-1,7.9*s+1,0x677574)
    }
  })
  const road = new T.BufferGeometry()
  road.setAttribute('position', new T.Float32BufferAttribute(positions,3))
  road.setAttribute('color', new T.Float32BufferAttribute(colors,3))
  root.add(new T.Mesh(road, new T.MeshBasicMaterial({ vertexColors: true })))

  // Batch static scenery by shape, keeping draw calls independent of tree count.
  const block = new T.BoxGeometry(), cone = new T.ConeGeometry(1,1,7), stone = new T.IcosahedronGeometry(.65)
  const glow = new T.BoxGeometry()
  const material = new T.MeshLambertMaterial({flatShading:true})
  const emissive = new T.MeshBasicMaterial()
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
    place(block, i%2 ? grid.ink : 0x161a1c, [.5,.014,.5], [(i%24-11.5)*.5,0,grid.z+Math.floor(i/24)*.5])
  }
  for (const s of [-1,1]) {
    place(block,grid.dark,[.65,6,.65],[s*7.6,3,grid.z])
    for (let i = 0; i < 5; i++) place(glow,theme.accent,[.4,.84,.06],[s*(4.5+i*.6),5.6,-9.55])
  }
  place(block,grid.dark,[16,1.55,.8],[0,5.6,grid.z])
  place(glow,theme.accent,[16,.12,.84],[0,4.88,grid.z])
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
      sign.position.set(0,5.6,-9.58)
      root.add(sign)
    }
  }
  let seed = 17 + id * 101
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const [trunk, low, high, tip] = theme.scenery
  const clear = (x: number, z: number, margin: number) => centers.every(point =>
    (point.x - x) ** 2 + (point.z - z) ** 2 > (9.35 + margin) ** 2)
  sections.forEach((offset,i) => {
    if (i === steps) return
    const forward = layout.getTangentAt(i / steps)
    const yaw = Math.atan2(-forward.x,-forward.z)
    for (const side of [-1,1]) {
      const edge = offset(side*9.35)
      place(block, i%12<3 ? (id === 0 ? 0xe55133 : theme.accent) : 0xd4d9db,[.48,.84,3.1],[edge.x,.38,edge.z],yaw)
      if (i % (id === 1 || id === 4 ? 8 : id === 3 ? 6 : 2)) continue
      const {x,z} = offset(side*((id === 1 ? 22 : 14) + random()*26))
      const height = 4+random()*9
      if (id === 1) {
        if (!clear(x,z,8)) continue
        const tower = height * 3, width = 4 + random() * 5
        place(block,random()<.5 ? trunk : low,[width,tower,width],[x,tower/2,z])
        for (let floor = 3; floor < tower; floor += 3) {
          place(glow,side < 0 ? high : tip,[width*.82,.25,width+.04],[x,floor,z])
          place(glow,side < 0 ? tip : high,[width+.04,.25,width*.82],[x,floor,z])
        }
      } else if (id === 4) {
        if (!clear(x,z,9)) continue
        place(stone,low,[height,height*.5,height*.7],[x,height*.16,z],yaw)
        place(stone,tip,[height*.65,height*.38,height*.46],[x,height*.42,z],yaw)
      } else if (id === 3) {
        if (x > 20 || !clear(x,z,5)) continue
        place(block,trunk,[.4,height,.4],[x,height/2,z])
        for (let leaf = 0; leaf < 5; leaf++) {
          const angle = leaf * Math.PI * .4
          place(stone,leaf%2 ? high : low,[height*.18,.65,height*.41],
            [x+Math.sin(angle)*height*.24,height,z+Math.cos(angle)*height*.24],angle)
        }
      } else if (id === 2) {
        if (!clear(x,z,5)) continue
        place(block,trunk,[.5,height*.65,.5],[x,height*.325,z])
        place(stone,low,[height*.55,height*.38,height*.5],[x,height*.7,z])
        place(stone,tip,[height*.36,height*.34,height*.36],[x+height*.16,height*.88,z])
      } else {
        const leaf = random()<.5 ? low : high
        if (!clear(x,z,4)) continue
        place(block,trunk,[.45,height*.5,.45],[x,height*.25,z])
        place(cone,leaf,[height*.28,height*.85,height*.28],[x,height*.57,z])
        place(cone,tip,[height*.22,height*.66,height*.22],[x,height*.8,z])
      }
    }
  })
  if (id === 3) {
    const sea = new T.Mesh(new T.PlaneGeometry(1600,2400),new T.MeshLambertMaterial({color:0x538890}))
    sea.rotation.x = -Math.PI / 2
    sea.position.set(828,-.03,0)
    root.add(sea)
    place(block,grid.ink,[5,25,5],[46,12.5,-120])
    place(block,theme.ridge[0],[5.1,6,5.1],[46,17,-120])
    place(glow,theme.accent,[5.2,2,5.2],[46,24,-120])
    place(cone,grid.dark,[4.5,5,4.5],[46,27.5,-120])
  }
  const bounds = new T.Box3().setFromPoints(centers)
  const middle = bounds.getCenter(new T.Vector3())
  for (let i=0; i<40 && id !== 3; i++) {
    const angle = i * Math.PI / 20, x = (id === 0 ? 190 : middle.x)+Math.cos(angle)*535, z = 30+Math.sin(angle)*570
    const height = 100+random()*190, width = 105+random()*72
    if (id === 1) {
      place(block,theme.ridge[i%2 === 0 ? 0 : 1],[width*.38,height*.45,width*.38],[x,height*.225,z],angle)
    } else {
      place(cone,theme.ridge[0],[width,height,width],[x,height/2-2,z],angle)
      place(cone,theme.ridge[1],[width*.31,height*.3,width*.31],[x,height*.85-1,z],angle)
    }
  }
  for (const [shape,batch] of batches) {
    const mesh = new T.InstancedMesh(shape, shape === glow ? emissive : material, batch.length)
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
    if (scene.background === background) scene.background = previous.background
    if (scene.fog === fog) scene.fog = previous.fog
    const resources = new Set<{ dispose(): void }>([block,cone,stone,glow,material,emissive])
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
