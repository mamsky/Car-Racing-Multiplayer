import * as T from 'three'

export const districts = [
  { neon: 0x32edff, rival: 0xff326e, fog: 0x18213d, height: 75, span: 19, tunnel: 58, ad: '夜明け電機', brand: 'DAWN / 01' },
  { neon: 0x50ffca, rival: 0xf632ff, fog: 0x251442, height: 126, span: 14, tunnel: 90, ad: '電脳都市', brand: 'BIT CITY' },
  { neon: 0xff78c8, rival: 0x9580ff, fog: 0x311c42, height: 68, span: 16, tunnel: 44, ad: '桜の夢', brand: 'SAKURA FM' },
  { neon: 0xff8b38, rival: 0x20dcff, fog: 0x17283f, height: 54, span: 25, tunnel: 36, ad: '海風航路', brand: 'BAY LINE' },
  { neon: 0xffbc28, rival: 0xff4623, fog: 0x362130, height: 48, span: 29, tunnel: 112, ad: '砂嵐工業', brand: 'DUNE / 05' },
  { neon: 0x83bfff, rival: 0x55ff92, fog: 0x102d3c, height: 93, span: 20, tunnel: 74, ad: '雪山通信', brand: 'FROST NET' },
] as const

type District = typeof districts[number]
type Triple = readonly [number, number, number]
type CityOptions = { readonly id: number; readonly clearings: readonly { readonly x: number; readonly z: number }[] }

function texture(size: number, paint: (x: number, y: number) => number, colorSpace: string = T.SRGBColorSpace) {
  const pixels = new Uint8Array(size * size * 4)
  for (let pixel = 0; pixel < size * size; pixel++) {
    const color = paint(pixel % size, Math.floor(pixel / size))
    pixels.set([color >> 16, color >> 8 & 255, color & 255, 255], pixel * 4)
  }
  const map = new T.DataTexture(pixels, size, size)
  map.colorSpace = colorSpace
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

function billboard(district: District) {
  const canvas = typeof document === 'undefined' ? undefined : document.createElement('canvas')
  if (!canvas) return texture(64, (x, y) => y % 16 < 2 || x % 32 < 2 ? district.neon : 0x121225)
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return texture(64, (x, y) => y % 16 < 2 || x % 32 < 2 ? district.neon : 0x121225)
  const ink = new T.Color(district.neon).getStyle(), trim = new T.Color(district.rival).getStyle()
  ctx.fillStyle = '#0a0b21'
  ctx.fillRect(0, 0, 512, 256)
  ctx.fillStyle = trim
  ctx.fillRect(0, 0, 512, 10)
  ctx.fillRect(20, 170, 470, 4)
  ctx.fillStyle = ink
  ctx.font = 'bold 98px "Yu Gothic", "Noto Sans JP", sans-serif'
  ctx.shadowColor = ink
  ctx.shadowBlur = 14
  ctx.fillText(district.ad, 20, 134, 470)
  ctx.shadowBlur = 0
  ctx.fillStyle = '#fff'
  ctx.font = 'bold italic 38px sans-serif'
  ctx.fillText(district.brand, 24, 226)
  for (let bar = 0; bar < 16; bar++) ctx.fillRect(355 + bar * 8, 192, 2 + bar % 4, 36)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

export function city(root: T.Object3D, layout: T.CatmullRomCurve3, { id, clearings }: CityOptions) {
  const district = districts[id] ?? districts[0]
  const { neon, rival, span } = district
  let seed = 27 + id * 1051
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const length = layout.getLength(), centers = layout.getSpacedPoints(640)
  const cube = new T.BoxGeometry(), panel = new T.PlaneGeometry()
  const steel = new T.MeshLambertMaterial()
  const light = new T.MeshBasicMaterial()
  const ad = new T.MeshBasicMaterial({ map: billboard(district) })
  const rail = new T.MeshBasicMaterial({ map: texture(128, (x, y) => {
    if (y < 8 || y > 120 || x % 32 < 2) return 0x101424
    if (y > 89 && y < 103) return 0xffffff
    if (y > 78 || y < 16) return 0xaac9df
    return (x + y) % 48 < 5 ? 0x486075 : 0x212b3c
  }) })
  const shaft = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide,
    blending: T.AdditiveBlending, alphaMap: texture(64, (x, y) => {
      const glow = Math.floor(156 * (y / 64) ** 2 * Math.sin(Math.PI * x / 64) ** 2)
      return glow * 0x010101
    }, T.NoColorSpace) })
  const facades = [neon, rival, 0xffdcad].map((accent, index) => {
    const lights = Array.from({ length: 16 * 32 }, () => random())
    const map = texture(256, (x, y) => {
      const column = x % 16, row = y % 8
      const power = lights[Math.floor(y / 8) * 16 + Math.floor(x / 16)] ?? 0
      if (row < 2 || column < 2 || (column === 8 && index === 1)) return 0x070b18
      if (y % 64 < 4) return 0x38415c
      if (power < .57) return 0x18203a
      if (row === 2 || column === 2) return 0x526386
      if (power > .92 && row > 5) return 0xfff7dd
      return power > .8 ? accent : 0x739bc5
    })
    return new T.MeshBasicMaterial({ map })
  })
  const materials = [steel, light, ad, rail, shaft, ...facades]
  const batches = new Map<string, { material: T.Material; instances: { matrix: T.Matrix4; color: number }[] }>()
  const frame = new T.Object3D(), pose = new T.Object3D(), tint = new T.Color()
  const frameInverse = new T.Matrix4(), clearingPoint = new T.Vector3()
  let nearby = clearings
  let sector = 0
  function station(distance: number) {
    const fraction = distance / length
    const forward = layout.getTangentAt(fraction)
    layout.getPointAt(fraction, frame.position)
    frame.rotation.y = Math.atan2(-forward.x, -forward.z)
    frame.updateMatrix()
    frameInverse.copy(frame.matrix).invert()
    nearby = clearings.filter(point => Math.abs(point.x - frame.position.x) < 50 && Math.abs(point.z - frame.position.z) < 50)
    sector = Math.floor(distance / 150)
  }
  function place(material: T.Material, color: number, size: Triple, position: Triple, yaw = 0, tilt = 0) {
    if (material === steel && position[1] - size[1] / 2 < 3 && nearby.some(point => {
      clearingPoint.set(point.x, 0, point.z).applyMatrix4(frameInverse)
      const across = Math.max(0, Math.abs(clearingPoint.x - position[0]) - size[0] / 2)
      const along = Math.max(0, Math.abs(clearingPoint.z - position[2]) - size[2] / 2)
      return across ** 2 + along ** 2 < 1
    })) return
    const key = `${sector}:${material.id}`
    const batch = batches.get(key) ?? { material, instances: [] }
    pose.position.set(...position)
    pose.rotation.set(0, yaw, tilt)
    pose.scale.set(...size)
    pose.updateMatrix()
    batch.instances.push({ matrix: new T.Matrix4().multiplyMatrices(frame.matrix, pose.matrix), color })
    batches.set(key, batch)
  }
  const clear = (offset: number, margin: number) => {
    const point = new T.Vector3(offset, 0, 0).applyMatrix4(frame.matrix)
    return centers.every(center => center.distanceToSquared(point) > (margin + 1.5) ** 2)
  }
  for (let layer = 0; layer < 3; layer++) {
    const spacing = span + layer * 9
    for (let distance = 0; distance < length; distance += spacing) {
      station(distance)
      for (const side of [-1, 1]) {
        const width = spacing * (.6 + random() * .32)
        const offset = side * (21 + layer * 37 + width * .5 + random() * 7)
        const height = (12 + district.height * (.2 + random() * .8)) * (.58 + layer * .5)
        const facade = facades[Math.floor(random() * facades.length)] ?? facades[0]
        if (!facade || !clear(offset, 16 + width * .71)) continue
        const crown = random() < .5 ? neon : rival
        const levels = layer === 2 ? 1 : 3
        for (let level = 0; level < levels; level++) {
          const size = width * (1 - level * .16), floor = height / levels
          place(facade, 0xffffff, [size, floor, size], [offset, floor * (level + .5), 0])
          if (layer < 2) place(light, crown, [size + .1, .19, size + .1], [offset, floor * (level + 1), 0])
        }
        if (layer === 2) continue
        place(steel, 0x323b54, [width * .45, 3, width * .42], [offset, height + 1.5, 0])
        place(steel, 0x627095, [.32, 9, .32], [offset, height + 5, 0])
        place(light, 0xff4436, [.52, .65, .52], [offset, height + 9.6, 0])
        if (layer === 0) {
          const face = offset - side * (width / 2 + .2)
          place(light, crown, [.13, height * .6, .24], [face, height * .3, width * .4])
          place(steel, 0x161b2d, [.35, 5.4, 10.4], [face, 6.5, 0])
          place(ad, 0xffffff, [10, 5, 1], [face - side * .2, 6.5, 0], -side * Math.PI / 2)
        }
      }
    }
  }
  const segments = Math.round(length / 3), interval = length / segments
  for (let index = 0; index < segments; index++) {
    const distance = index * interval
    station(distance)
    const tunnel = (distance + id * 24) % 510 > 510 - district.tunnel && distance > 120 && distance < length - 70
    for (const side of [-1, 1]) {
      const color = side < 0 ? neon : rival
      place(rail, color, [.48, 1.04, interval + .18], [side * 9.35, .52, 0])
      if (tunnel) {
        place(steel, 0x222a40, [.7, 8, interval + .9], [side * 13.8, 4, 0])
        place(light, color, [.18, .32, interval + .5], [side * 13.4, 5.4, 0])
      }
    }
    if (tunnel) {
      place(steel, 0x30364b, [28, .7, interval + 1.2], [0, 8, 0])
      place(light, 0xd7eeff, [12, .12, .35], [0, 7.6, 0])
    }
  }
  for (let distance = 48; distance < length - 50; distance += 180 + id * 11) {
    station(distance)
    place(steel, 0x27314a, [23, 1.6, 6], [0, 9, 0])
    for (const side of [-1, 1]) {
      place(steel, 0x43506c, [.86, 9, 3], [side * 10.6, 4.5, 0])
      place(light, side < 0 ? neon : rival, [23, .24, .18], [0, 9.3, side * 3.06])
      place(shaft, neon, [5, 8, 1], [side * 6.5, 4, 0], 0, -side * .27)
    }
    place(ad, 0xffffff, [8, 4, 1], [0, 11.8, 3.1])
  }
  for (let distance = 21; distance < length - 21; distance += 42) {
    station(distance)
    const side = random() < .5 ? -1 : 1
    if (!clear(side * 18, 15)) continue
    const height = 9 + random() * 12
    for (const pipe of [-1, 0, 1]) {
      place(steel, 0x52627d, [.72, height, .72], [side * 18, height / 2, pipe * 1.3])
      place(light, rival, [.85, .3, .85], [side * 18, height, pipe * 1.3])
    }
    place(steel, 0x32405b, [2, .68, 5], [side * 18, 4, 0])
    place(steel, 0x523f4a, [1.6, .54, 5], [side * 18, 6, 0])
  }
  for (const { material, instances } of batches.values()) {
    const mesh = new T.InstancedMesh(material === shaft || material === ad ? panel : cube, material, instances.length)
    mesh.name = facades.some(facade => facade === material) ? 'city towers' : 'city detail'
    mesh.layers.enable(2)
    instances.forEach(({ matrix, color }, index) => {
      mesh.setMatrixAt(index, matrix)
      mesh.setColorAt(index, tint.setHex(color))
    })
    mesh.computeBoundingSphere()
    if ((material === shaft || material === ad) && mesh.boundingSphere) {
      const lod = new T.LOD()
      lod.position.copy(mesh.boundingSphere.center)
      mesh.position.copy(lod.position).negate()
      lod.addLevel(mesh, 0)
      lod.addLevel(new T.Object3D(), 260)
      root.add(lod)
    } else root.add(mesh)
  }
  return [cube, panel, ...materials, ...materials.flatMap(material => material.map ? [material.map] : []),
    ...(shaft.alphaMap ? [shaft.alphaMap] : [])]
}
