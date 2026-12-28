import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Point = readonly [x: number, y: number, z: number]
type Section = readonly [z: number, halfWidth: number, shoulder: number]
type Profile = {
  readonly name: string
  readonly shell: readonly [Section, Section, Section, Section, Section, Section, Section]
  readonly cabin: readonly [Section, Section, Section, Section]
  readonly wheels: readonly [radius: number, tread: number, track: number, spokes: number]
  readonly lamps: readonly [frontWidth: number, frontHeight: number, rearWidth: number, rearHeight: number]
  readonly wing: readonly [span: number, rise: number, chord: number]
  readonly alloy: number
  readonly finish: number
}

const profiles = [
  { name:'Vortex GT', shell:[[-2.12,.70,.54],[-1.92,.91,.63],[-1.30,1.02,.81],[0,.91,.86],[1.30,1.06,.94],[1.88,.99,.90],[2.12,.87,.79]],
    cabin:[[-.87,.73,.78],[-.26,.58,1.25],[.43,.57,1.27],[1.46,.79,.87]], wheels:[.36,.27,.91,5], lamps:[.45,.055,.59,.055], wing:[1.75,.045,.22], alloy:0xdbe6eb, finish:.26 },
  { name:'Raijin R', shell:[[-2.08,.91,.68],[-1.87,1.04,.74],[-1.28,1.12,.86],[0,.95,.85],[1.28,1.17,.95],[1.89,1.08,.90],[2.12,1.01,.84]],
    cabin:[[-.91,.79,.78],[-.40,.63,1.34],[.72,.60,1.34],[1.52,.80,.89]], wheels:[.37,.33,.98,6], lamps:[.40,.105,.30,.12], wing:[1.92,.20,.26], alloy:0xe3a959, finish:.30 },
  { name:'Phantom X', shell:[[-2.25,.49,.52],[-1.99,.84,.58],[-1.40,1.06,.77],[0,.82,.73],[1.39,1.12,.86],[1.96,1.03,.82],[2.20,.76,.72]],
    cabin:[[-1.25,.54,.58],[-.56,.41,1.12],[.25,.44,1.16],[1.67,.67,.78]], wheels:[.36,.30,.94,9], lamps:[.27,.034,.62,.038], wing:[1.52,.115,.35], alloy:0x829fab, finish:.37 },
  { name:'Titan RS', shell:[[-2.23,.91,.80],[-2.01,1.01,.85],[-1.38,1.07,.90],[0,1.01,.88],[1.35,1.08,.91],[2.03,1.04,.88],[2.25,.96,.83]],
    cabin:[[-.38,.80,.83],[.15,.66,1.38],[.79,.63,1.37],[1.62,.80,.86]], wheels:[.39,.29,.94,5], lamps:[.23,.145,.32,.14], wing:[1.75,.035,.32], alloy:0xc0c5c8, finish:.23 },
  { name:'Falcon GT3', shell:[[-2.18,.85,.56],[-1.98,1.00,.65],[-1.33,1.10,.88],[0,.98,.83],[1.34,1.14,.93],[1.97,1.05,.86],[2.17,.96,.79]],
    cabin:[[-1.02,.72,.73],[-.48,.57,1.30],[.31,.55,1.31],[1.50,.76,.85]], wheels:[.36,.32,.96,10], lamps:[.31,.13,.47,.056], wing:[2.23,.47,.39], alloy:0xc9d5df, finish:.33 },
  { name:'Stratos Evo', shell:[[-2.01,.77,.73],[-1.82,.89,.80],[-1.21,.99,.91],[0,.88,.91],[1.20,1.00,.97],[1.80,.91,.94],[2.02,.84,.88]],
    cabin:[[-1.00,.73,.86],[-.55,.63,1.49],[.81,.62,1.48],[1.35,.74,.90]], wheels:[.38,.24,.84,8], lamps:[.32,.135,.28,.15], wing:[1.66,.24,.25], alloy:0xf0e8d5, finish:.41 },
] as const satisfies readonly Profile[]

const palette = {
  rubber:0x11151a, trim:0x141a20, rotor:0x646c73, caliper:0xed552e,
  headlight:0xe4f9ff, phantomLight:0x73eaff, brake:0xe32526,
} as const
const box = new T.BoxGeometry()

function finishes() {
  const size = 128
  const normal = new Uint8Array(size * size * 4), orm = normal.slice(), led = normal.slice()
  for (let row = 0; row < size; row++) for (let column = 0; column < size; column++) {
    const index = (row * size + column) * 4
    const u = (column + .5) / size, v = (row + .5) / size
    const grain = Math.sin(173 * column + 31 * row) * Math.cos(59 * row - 17 * column)
    const edge = Math.min(u,1-u,v,1-v)
    const recess = 1 - T.MathUtils.smoothstep(edge,0,.12)
    normal.set([128+grain*9,128+Math.sin(46*row+19*column)*7,255,255],index)
    orm.set([255-recess*92,224+grain*18+recess*10,239+grain*15,255],index)
    const core = 1 - T.MathUtils.smoothstep(Math.abs(v-.52),.13,.43)
    const lens = (1-recess*.75) * (.34+.66*core)
    led.set([255*lens,85*core*lens,56*core*lens,255],index)
  }
  const texture = (pixels: Uint8Array<ArrayBuffer>) => {
    const map = new T.DataTexture(pixels,size,size)
    map.generateMipmaps = true
    map.minFilter = T.LinearMipmapLinearFilter
    map.magFilter = T.LinearFilter
    map.needsUpdate = true
    return map
  }
  const packed = texture(orm)
  return { normalMap:texture(normal), aoMap:packed, metalnessMap:packed, roughnessMap:packed, emissiveMap:texture(led) }
}

const { emissiveMap, ...finishMaps } = finishes()

function contactMask(profile: Profile) {
  const [nose,,frontAxle,,rearAxle,,tail] = profile.shell
  const [radius,tread,track] = profile.wheels
  const width = track + .45, length = (tail[0] - nose[0]) * .60
  const size = 64, pixels = new Uint8Array(size * size * 4)
  for (let row = 0; row < size; row++) {
    const z = (1 - 2 * row / (size - 1)) * length
    for (let column = 0; column < size; column++) {
      const x = (2 * column / (size - 1) - 1) * width
      const chassis = 1 - T.MathUtils.smoothstep(Math.hypot(x / (track * 1.24), z / (length * .94)), .25, 1)
      const tire = 1 - T.MathUtils.smoothstep(Math.hypot((Math.abs(x) - track) / (tread * .95),
        Math.min(Math.abs(z - frontAxle[0]), Math.abs(z - rearAxle[0])) / (radius * .9)), 0, 1)
      const index = (row * size + column) * 4
      const shadow = 1 - (1 - .42 * chassis) * (1 - .55 * tire)
      const distance = Math.hypot(x / (track*1.14),z / (length*.88))
      const halo = .19 * Math.exp(-15*(distance-.84)**2) * (1-shadow) * (1-tire)
      const alpha = shadow + halo
      const tint = halo / Math.max(alpha, .001)
      pixels.set([9+17*tint,16+166*tint,27+200*tint,255*alpha],index)
    }
  }
  const map = new T.DataTexture(pixels,size,size)
  map.magFilter = map.minFilter = T.LinearFilter
  map.colorSpace = T.SRGBColorSpace
  map.needsUpdate = true
  return {map,width,length}
}

const contacts = new Map<Profile, ReturnType<typeof contactMask>>()

function surface(sections: readonly (readonly Point[])[]) {
  const positions = sections.flatMap(row => row.flatMap(point => [...point]))
  const indices: number[] = []
  const stride = sections[0]?.length ?? 0
  for (let station = 0; station < sections.length - 1; station++) {
    for (let edge = 0; edge < stride - 1; edge++) {
      const near = station * stride + edge
      const next = near + 1
      indices.push(near, near + stride, next, next, near + stride, next + stride)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(sections.flatMap((row,station) =>
    row.flatMap((_,edge) => [edge/(stride-1),station/(sections.length-1)])),2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function block(size: Point, position: Point, roll = 0) {
  return box.clone().scale(...size).rotateZ(roll).translate(...position)
}

function cylinderOnX(radius: number, width: number) {
  return new T.CylinderGeometry(radius, radius, width, 20).rotateZ(Math.PI / 2)
}

function pillar(base: Point, roof: Point, width: number) {
  const start = new T.Vector3(...base), end = new T.Vector3(...roof)
  const axis = end.clone().sub(start)
  const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0), axis.clone().normalize())
  return box.clone().scale(width,axis.length(),width).applyQuaternion(rotation).translate(...start.lerp(end,.5).toArray())
}

export function makeCar(color = 0xc0ff52, carId = 0) {
  const profile: Profile = profiles[carId] ?? profiles[0]
  const {shell, cabin, wheels:[radius,tread,track,spokes], wing:[span,rise,chord]} = profile
  const [nose,,frontAxle,,rearAxle,,tail] = shell
  const [cowl, windshield, backlight, deck] = cabin
  const [noseZ,noseWidth,noseHeight] = nose
  const [tailZ,tailWidth,tailHeight] = tail
  const [headWidth,headHeight,rearWidth,rearHeight] = profile.lamps
  const body = new T.Group()
  body.name = profile.name
  const paint = new T.MeshPhysicalMaterial({...finishMaps,color,metalness:.46,roughness:profile.finish,clearcoat:1,clearcoatRoughness:.065,normalScale:new T.Vector2(.28,.28)})
  const trim = new T.MeshStandardMaterial({...finishMaps,color:palette.trim,roughness:.59,metalness:.18})
  const glass = new T.MeshPhysicalMaterial({color:0x142c40,roughness:.13,metalness:.25,clearcoat:1,clearcoatRoughness:.055})
  const lights = new T.MeshStandardMaterial({color:palette.brake,emissive:0xff4a35,emissiveMap,emissiveIntensity:.65,roughness:.24})
  const accent = new T.MeshBasicMaterial({color:0xff2084})
  const headColor = carId === 2 ? palette.phantomLight : palette.headlight
  const headlight = new T.MeshStandardMaterial({color:headColor,emissive:headColor,emissiveIntensity:1.2,roughness:.24})
  const alloy = new T.MeshStandardMaterial({...finishMaps,color:profile.alloy,roughness:.29,metalness:.85})
  const tire = new T.MeshStandardMaterial({...finishMaps,color:palette.rubber,roughness:.96})
  const rotor = new T.MeshStandardMaterial({...finishMaps,color:palette.rotor,roughness:.49,metalness:.78})
  const caliper = new T.MeshStandardMaterial({color:palette.caliper,roughness:.48,metalness:.14})
  const panels = new Map<T.Material, T.BufferGeometry[]>()
  function add(material: T.Material, geometry: T.BufferGeometry) {
    const batch = panels.get(material)
    if (batch) batch.push(geometry)
    else panels.set(material, [geometry])
  }

  const ride = carId === 5 ? .32 : .25
  const arches = [frontAxle[0], rearAxle[0]]
  const clearance = radius + .065
  const stations = [...new Set([-.76,.76,...shell.flatMap(([z],index) => {
    const next = shell[index+1]
    return next ? [z,...[.25,.5,.75].map(fraction => T.MathUtils.lerp(z,next[0],fraction))] : [z]
  }), ...arches.flatMap(center => [-1.14,-1,-.94,-.82,-.62,-.33,0,.33,.62,.82,.94,1,1.14].map(offset => center + offset * clearance))])].sort((left,right) => left - right)
  const slices = stations.flatMap(z => {
    const segment = shell.findIndex(([end]) => end >= z)
    if (segment === 0) return [nose]
    const left = shell[segment - 1], right = shell[segment]
    if (!left || !right) return []
    const mix = (z - left[0]) / (right[0] - left[0])
    const smooth = mix * mix * (3-2*mix)
    const blend = .55*mix+.45*smooth
    return [[z,T.MathUtils.lerp(left[1],right[1],blend),T.MathUtils.lerp(left[2],right[2],blend)] as const]
  })
  add(paint, surface(slices.map(([z,width,height]) => {
    const offset = Math.min(...arches.map(center => Math.abs(center - z)))
    const arch = radius + Math.sqrt(Math.max(0,clearance ** 2 - offset ** 2))
    const lip = T.MathUtils.lerp(ride,arch,1-T.MathUtils.smoothstep(offset,clearance,clearance*1.14))
    const flare = 1-T.MathUtils.smoothstep(offset,.1,.68)
    const crown = height+.035
    const shoulder = Math.max(height, lip+.075)
    const side = [[.90,lip],[.97,lip+.012],[1.01,lip+.035],[1.015,shoulder-.032],[.985,shoulder+.015],
      [.92,shoulder+.037],[.82,shoulder+.034],[.70,crown+.012],[.54,crown+.004],[.44,crown+.021],[.18,crown+.034]] as const
    const half = side.map(([factor,y],index): Point => [width*factor + (index<4 ? flare*.025 : 0),y,z])
    return [...half.map(([x,y,depth]): Point => [-x,y,depth]),[0,crown+.036,z],...half.reverse()]
  })))
  add(trim, block([track * 1.59,.13,(tailZ - noseZ) * .92],[0,ride,0]))

  const windscreen = (from: Section, to: Section) => surface([0,.2,.4,.6,.8,1].map(fraction => {
    const width = T.MathUtils.lerp(from[1],to[1],fraction)
    const height = T.MathUtils.lerp(from[2],to[2],fraction)
    const depth = T.MathUtils.lerp(from[0],to[0],fraction)
    return [-1,-.8,-.5,0,.5,.8,1].map((offset): Point => {
      const arc = 1-offset*offset
      return [width*offset,height+arc*.065,depth+arc*.045*Math.sin(Math.PI*fraction)*Math.sign(depth)]
    })
  }))
  add(glass, windscreen(cowl, windshield))
  add(glass, windscreen(backlight, deck))
  add(carId === 2 ? trim : paint, windscreen(windshield,backlight))

  const front: T.Group[] = []
  const rolling: T.Group[] = []
  const rimRadius = radius * (carId === 5 ? .64 : .73)
  const tireGeometry = new T.LatheGeometry([
    new T.Vector2(rimRadius,-tread*.44), new T.Vector2(radius*.90,-tread*.5), new T.Vector2(radius*.985,-tread*.36),
    ...[-.23,-.17,-.13,-.10,-.03,0,.03,.10,.13,.17,.23].map(offset =>
      new T.Vector2(radius * (offset === 0 || Math.abs(offset) === .13 ? .97 : 1), tread*offset)), new T.Vector2(radius*.985,tread*.36),
    new T.Vector2(radius*.90,tread*.5), new T.Vector2(rimRadius,tread*.44),
  ],32).rotateZ(Math.PI/2)
  const rotorProfile = [[.38,-.017],[.81,-.017],[.87,-.012],[.87,.012],[.81,.017],[.73,.017],
    [.71,.013],[.69,.017],[.51,.017],[.48,.009],[.38,.009]] as const
  const brakeDisc = new T.LatheGeometry(rotorProfile.map(([radial,axial]) => new T.Vector2(rimRadius*radial,axial)),28).rotateZ(Math.PI/2)
  const lipGeometry = new T.TorusGeometry(rimRadius*.95,.016,6,32).rotateY(Math.PI/2)
  const hub = cylinderOnX(rimRadius*.23,.055)
  const lowerY = noseHeight - .19
  add(trim, block([noseWidth*1.93,.09,.19],[0,ride+.015,noseZ+.035]))
  add(trim, block([noseWidth*1.69,Math.max(.09,noseHeight-ride-.11),.065],[0,(noseHeight+ride)/2-.015,noseZ+.014]))
  add(trim, block([tailWidth*1.83,tailHeight-ride-.08,.12],[0,(tailHeight+ride)/2,tailZ-.038]))
  add(trim, block([tailWidth*1.77,.066,.24],[0,ride-.027,tailZ-.085]))
  add(accent, block([tailWidth*1.44,.012,.022],[0,ride+.008,tailZ+.037]))
  add(lights, block([tailWidth*.36,.018,.025],[0,tailHeight-.095,tailZ+.037]))
  add(alloy, block([.18,.059,.024],[0,tailHeight-.23,tailZ+.033]))
  const airfoil = [[-.50,-.013],[-.24,.0275],[.18,.02],[.50,.005],[.17,-.018],[-.28,-.0275],[-.50,-.013]] as const
  add(trim, surface([.5,.45,.25,0,-.25,-.45,-.5].map(end => airfoil.map(([run,camber]): Point =>
    [end*span,tailHeight+rise+camber+.08*end**2,tailZ+(run-.58-.38*end**2)*chord]))))
  for (const offset of [-.42,-.22,0,.22,.42]) add(trim, block([.027,.12,.26],[tailWidth*offset,ride+.015,tailZ-.124]))
  for (const offset of [-1,0,1]) add(trim, block([noseWidth*1.32,.012,.03],[0,(noseHeight+ride)/2-.015+offset*.031,noseZ-.025]))

  for (const side of [-1,1]) {
    const point = ([z,width,height]: Section): Point => [side*width,height,z]
    const rails = [[cowl,deck],[windshield,backlight]] as const
    const windows = [0,.25,.5,.75,1].map(fraction => rails.map(([start,end],index): Point => {
      const position = new T.Vector3(...point(start)).lerp(new T.Vector3(...point(end)),fraction)
      position.x += side*.025*Math.sin(fraction*Math.PI)
      position.y += index*.012*Math.sin(fraction*Math.PI)
      return position.toArray()
    }))
    add(glass, surface(side < 0 ? windows : windows.map(row => [...row].reverse())))
    const frame = carId === 2 ? trim : paint
    add(frame, pillar(point(cowl),point(windshield),.038))
    add(frame, pillar(point(deck),point(backlight),.044))
    add(trim, pillar(point(windshield),point(backlight),.021))
    add(trim, pillar(point(cowl),point(deck),.025))
    const seams = [[noseZ,cowl[0]], [deck[0],tailZ], [-.76,.76]] as const
    for (const [start,end] of seams) {
      const belt = start === -.76
      const points = slices.filter(([z]) => z >= start && z <= end).map(([z,width,height]): Point =>
        belt ? [side*(width+.001),height-.105,z] : [side*width*.53,height+.037,z])
      for (const [index,next] of points.slice(1).entries()) {
        const previous = points[index]
        if (previous) add(trim, pillar(previous,next,belt ? .011 : .008))
      }
    }
    add(trim, block([.025,.032,.13],[side*shell[3][1],shell[3][2]-.087,0]))
    if (carId === 1 || carId === 3 || carId === 5) {
      const base = new T.Vector3(...point(cowl)).lerp(new T.Vector3(...point(deck)),.54)
      const roof = new T.Vector3(...point(windshield)).lerp(new T.Vector3(...point(backlight)),.59)
      add(frame, pillar(base.toArray(),roof.toArray(),carId === 5 ? .071 : .041))
    }
    const mirror: Point = [side*(cowl[1]+.22),cowl[2]+.19,cowl[0]+.26]
    add(trim,pillar([side*(cowl[1]-.04),cowl[2]+.065,mirror[2]],mirror,.045))
    add(paint,new T.SphereGeometry(1,12,8).scale(.145,.072,.094).rotateZ(side*.16).translate(...mirror))
    add(glass,new T.SphereGeometry(1,12,8).scale(.122,.058,.021).rotateZ(side*.16).translate(mirror[0],mirror[1],mirror[2]+.083))
    add(trim, block([.17,.105,1.48],[side*shell[3][1]*.9,ride+.04,.03]))
    add(accent, block([.025,.016,1.43],[side*shell[3][1]*.995,ride+.014,.03]))
    add(trim, block([headWidth+.045,headHeight+.044,.075],[side*(noseWidth-headWidth*.59),noseHeight-.06,noseZ-.008],side*(carId === 2 ? .19 : .11)))
    const lensX = side*(noseWidth-headWidth*.59)
    if (carId === 3) {
      for (const offset of [-.065,.065]) add(headlight, cylinderOnX(.054,.032).rotateY(Math.PI/2).translate(lensX+offset,noseHeight-.06,noseZ-.058))
    } else {
      const angle = side*(carId === 2 ? .19 : .11)
      add(headlight, block([headWidth,headHeight*.38,.046],[lensX,noseHeight-.06,noseZ-.047],angle))
      for (const offset of [-.31,-.11,.09,.29]) add(alloy, block([headWidth*.13,headHeight*.91,.036],[lensX+offset*headWidth,noseHeight-.06+offset*headWidth*Math.sin(angle),noseZ-.047],angle))
    }
    const rearX = side*(tailWidth-rearWidth*.6)
    const count = carId === 1 ? 2 : carId === 2 ? 8 : 6
    const angle = side*.085
    add(trim, block([rearWidth+.045,rearHeight+.035,.066],[rearX,tailHeight-.095,tailZ+.018],angle))
    for (let index = 0; index < count; index++) {
      const offset = (index+.5-count/2)*rearWidth/count
      const segment = carId === 1 ? cylinderOnX(.063,.034).rotateY(Math.PI/2) :
        block([rearWidth*.84/count,rearHeight*.84,.026],[0,0,0],angle)
      add(lights,segment.translate(rearX+offset,tailHeight-.095+offset*Math.sin(angle),tailZ+.055))
    }
    add(lights,block([rearWidth*.96,.014,.024],[rearX,tailHeight-.095-rearHeight*.49,tailZ+.058],angle))
    add(trim,block([tailWidth*.36,.12,.05],[side*tailWidth*.67,ride+.16,tailZ+.019],-side*.13))
    for (const offset of [-.04,0,.04]) add(alloy,block([tailWidth*.31,.009,.022],[side*tailWidth*.67,ride+.16+offset,tailZ+.05],-side*.13))
    const pipe = [[.063,-.065],[.063,.038],[.051,.038],[.048,-.026]] as const
    add(alloy, new T.LatheGeometry(pipe.map(([radial,axial]) => new T.Vector2(radial,axial)),16)
      .rotateX(Math.PI/2).translate(side*tailWidth*.67,ride+.076,tailZ+.023))
    add(trim,cylinderOnX(.049,.046).rotateY(Math.PI/2).translate(side*tailWidth*.67,ride+.076,tailZ+.022))
    add(trim, block([.069,rise+.09,.13],[side*span*.32,tailHeight+rise/2-.034,tailZ-chord*.65],side*.12))
    if (carId === 4) add(paint, block([.045,.18,chord*.96],[side*span*.49,tailHeight+rise+.008,tailZ-chord*.58]))
    if (carId === 3 || carId === 5) add(headlight, block([headWidth*.43,.037,.043],[side*noseWidth*.67,lowerY,noseZ-.027]))
    if (carId === 1 || carId === 5) add(lights, block([.125,rearHeight*.47,.045],[side*tailWidth*.3,tailHeight-.11,tailZ+.025]))
    if (carId === 0 || carId === 2 || carId === 4) add(trim, block([.14,.043,.46],[side*.63,cowl[2]-.035,cowl[0]-.23]))

    const face = side*tread*.49
    const spokesGeometry = Array.from({length:spokes}, (_,index) => surface([.14,.46,.92].map(radial => {
      const depth = face-side*(.035*radial+.004)
      const width = rimRadius*(.092-.045*radial)
      const section = [[-.014,-width],[.013,-width],[.018,0],[.013,width],[-.014,width],[-.014,-width]] as const
      return (side > 0 ? section : [...section].reverse()).map(([axial,lateral]): Point =>
        [depth+side*axial,radial*rimRadius,lateral+radial**2*.043])
    })).rotateX(index*Math.PI*2/spokes))
    const lugs = Array.from({length:5}, (_,index) => new T.CylinderGeometry(.011,.011,.021,6).rotateZ(Math.PI/2)
      .translate(face+side*.027,rimRadius*.16,0).rotateX(index*Math.PI*2/5))
    const rim = mergeGeometries([...spokesGeometry,...lugs,lipGeometry.clone().translate(face,0,0),hub.clone().translate(face,0,0)])
    const disc = brakeDisc.clone().rotateY(side > 0 ? Math.PI : 0).translate(face*.62,0,0)
    for (const z of arches) {
      const wheel = new T.Group()
      wheel.name = z < 0 ? 'front wheel' : 'rear wheel'
      wheel.position.set(side*track,radius,z)
      const roll = new T.Group()
      roll.add(new T.Mesh(tireGeometry,tire),new T.Mesh(rim,alloy),new T.Mesh(disc,rotor))
      rolling.push(roll)
      wheel.add(roll,new T.Mesh(block([.055,rimRadius*.38,.09],[face*.77,rimRadius*.27,rimRadius*.68]),caliper))
      if (carId === 5) add(trim, block([tread*1.05,.23,.065],[side*track,.19,z+radius+.065]))
      body.add(wheel)
      if (z < 0) front.push(wheel)
    }
  }

  if (carId === 3) add(trim, block([.68,.14,.86],[0,noseHeight+.085,-1.17]))
  if (carId === 5) add(trim, block([.36,.08,.24],[0,windshield[2]+.065,.16]))
  for (const [z,width,height] of [nose,tail]) {
    const direction = Math.sign(z)
    add(paint,surface([0,.22,.58,.82,1].map(fraction => [-1,-.97,-.89,-.7,-.4,0,.4,.7,.89,.97,1].map((offset): Point => {
      const arc = 1-offset**2
      return [-direction*width*offset*(.9+.115*Math.sin(Math.PI*fraction*.8)),
        T.MathUtils.lerp(ride,height+.035+arc*.036,fraction),z+direction*(.012+arc*.038)*Math.sin(Math.PI*fraction)]
    }))))
  }
  for (const [material, geometries] of panels) {
    body.add(new T.Mesh(mergeGeometries(geometries),material))
  }
  const contact = contacts.get(profile) ?? contactMask(profile)
  contacts.set(profile, contact)
  const {map,width,length} = contact
  const shade = new T.Mesh(new T.CircleGeometry(1,24),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}))
  shade.scale.set(width,length,1)
  shade.rotation.x = -Math.PI/2
  shade.position.y = .012
  body.add(shade)
  return { body, front, lights, spinWheels(distance: number) {
    for (const roll of rolling) roll.rotation.x = (roll.rotation.x - distance / radius) % (2 * Math.PI)
  } }
}
