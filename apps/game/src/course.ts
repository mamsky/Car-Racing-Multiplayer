import * as T from 'three'

const bends = [[0,0],[0,-120],[54,-211],[193,-237],[295,-173],[257,-85],[138,-27],
  [172,79],[343,120],[382,226],[251,293],[80,263],[0,140]] as const
export const track = new T.CatmullRomCurve3(bends.map(([x,z]) => new T.Vector3(x,0,z)), true)
track.arcLengthDivisions = 2048

export function course(scene: T.Scene) {
  scene.background = new T.Color(0xa6daf4)
  scene.fog = new T.FogExp2(0xc8e4eb, .0025)
  const sun = new T.DirectionalLight(0xffedce, 2.1)
  sun.position.set(6, 10, 4)
  scene.add(sun, new T.HemisphereLight(0xe1f5ff, 0x917563, 1.65))
  const land = new T.Mesh(new T.PlaneGeometry(4000,4000), new T.MeshLambertMaterial({color: 0x8eb565}))
  land.rotation.x = -Math.PI / 2
  land.position.y = -.04
  scene.add(land)

  // One continuous mesh for asphalt, kerbs, white lines and shoulders.
  const positions: number[] = [], colors: number[] = []
  const steps = 640
  const sections = track.getSpacedPoints(steps).map((p,i) => {
    const d = track.getTangentAt(i / steps)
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
      strip(6.5*s-.4,6.5*s+.4,i%2 ? 0xff4c32 : 0xfaf9dd)
      strip(7.9*s-1,7.9*s+1,0x677574)
    }
  })
  const road = new T.BufferGeometry()
  road.setAttribute('position', new T.Float32BufferAttribute(positions,3))
  road.setAttribute('color', new T.Float32BufferAttribute(colors,3))
  scene.add(new T.Mesh(road, new T.MeshBasicMaterial({ vertexColors: true })))

  // Batch static scenery by shape, keeping draw calls independent of tree count.
  const block = new T.BoxGeometry(), cone = new T.ConeGeometry(1,1,7)
  const material = new T.MeshLambertMaterial({flatShading:true})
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
    place(block, i%2 ? 0xf6faf9 : 0x161a1c, [.5,.014,.5], [(i%24-11.5)*.5,0,-10+Math.floor(i/24)*.5])
  }
  for (const s of [-1,1]) {
    place(block,0x202731,[.65,6,.65],[s*7.6,3,-10])
    for (let i = 0; i < 5; i++) place(block,0xc0ff52,[.4,.84,.06],[s*(4.5+i*.6),5.6,-9.55])
  }
  place(block,0x202731,[16,1.55,.8],[0,5.6,-10])
  place(block,0xc0ff52,[16,.12,.84],[0,4.88,-10])
  const board = document.createElement('canvas')
  board.width = 1024; board.height = 160
  const ctx = board.getContext('2d')
  if (ctx) {
    ctx.fillStyle = '#f6faf9'; ctx.font = 'italic bold 136px Trebuchet MS, sans-serif'
    ctx.textAlign = 'center'; ctx.fillText('ARUNIKA',512,128)
    const sign = new T.Mesh(new T.PlaneGeometry(8,1.25),new T.MeshBasicMaterial({map:new T.CanvasTexture(board), transparent:true}))
    sign.position.set(0,5.6,-9.58)
    scene.add(sign)
  }
  let seed = 17
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  sections.forEach((offset,i) => {
    if (i === steps) return
    const forward = track.getTangentAt(i / steps)
    const yaw = Math.atan2(-forward.x,-forward.z)
    for (const side of [-1,1]) {
      const edge = offset(side*9.35)
      place(block, i%12<3 ? 0xe55133 : 0xd4d9db,[.48,.84,3.1],[edge.x,.38,edge.z],yaw)
      if (i%2) continue
      const {x,z} = offset(side*(14+random()*26))
      const height = 4+random()*9
      place(block,0x583c2e,[.45,height*.5,.45],[x,height*.25,z])
      place(cone,random()<.5 ? 0x216451 : 0x33765d,[height*.28,height*.85,height*.28],[x,height*.57,z])
      place(cone,0x458761,[height*.22,height*.66,height*.22],[x,height*.8,z])
    }
  })
  for (let i=0; i<40; i++) {
    const angle = i * Math.PI / 20, x = 190+Math.cos(angle)*535, z = 30+Math.sin(angle)*570
    const height = 100+random()*190, width = 105+random()*72
    place(cone,0x53687e,[width,height,width],[x,height/2-2,z],angle)
    place(cone,0xe9f5fe,[width*.31,height*.3,width*.31],[x,height*.85-1,z],angle)
  }
  for (const [shape,batch] of batches) {
    const mesh = new T.InstancedMesh(shape, material, batch.length)
    batch.forEach(({matrix,color},i) => {
      mesh.setMatrixAt(i,matrix)
      mesh.setColorAt(i,tint.setHex(color))
    })
    scene.add(mesh)
  }
}
