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
  rubber:0x11151a, trim:0x141a20, glass:0x254055, rotor:0x646c73, caliper:0xed552e,
  headlight:0xe4f9ff, phantomLight:0x73eaff, brake:0xe32526, shade:0x09101b,
} as const
const box = new T.BoxGeometry()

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

export function makeCar(color = 0xff541e, carId = 0) {
  const profile: Profile = profiles[carId] ?? profiles[0]
  const {shell, cabin, wheels:[radius,tread,track,spokes], wing:[span,rise,chord]} = profile
  const [nose,,frontAxle,,rearAxle,,tail] = shell
  const [cowl, windshield, backlight, deck] = cabin
  const [noseZ,noseWidth,noseHeight] = nose
  const [tailZ,tailWidth,tailHeight] = tail
  const [headWidth,headHeight,rearWidth,rearHeight] = profile.lamps
  const body = new T.Group()
  body.name = profile.name
  const paint = new T.MeshPhysicalMaterial({color, metalness:.18, roughness:profile.finish, clearcoat:1, clearcoatRoughness:.12})
  const trim = new T.MeshLambertMaterial({color:palette.trim})
  const glass = new T.MeshPhongMaterial({color:palette.glass, shininess:110})
  const lights = new T.MeshBasicMaterial({color:palette.brake})
  const headlight = new T.MeshBasicMaterial({color:carId === 2 ? palette.phantomLight : palette.headlight})
  const alloy = new T.MeshPhongMaterial({color:profile.alloy, shininess:90})
  const tire = new T.MeshLambertMaterial({color:palette.rubber})
  const rotor = new T.MeshLambertMaterial({color:palette.rotor})
  const caliper = new T.MeshLambertMaterial({color:palette.caliper})
  const panels = new Map<T.Material, T.BufferGeometry[]>()
  function add(material: T.Material, geometry: T.BufferGeometry) {
    const batch = panels.get(material)
    if (batch) batch.push(geometry)
    else panels.set(material, [geometry])
  }

  const ride = carId === 5 ? .32 : .25
  const arches = [frontAxle[0], rearAxle[0]]
  const clearance = radius + .065
  const stations = [...new Set([...shell.map(([z]) => z), ...arches.flatMap(center =>
    [-1,-.88,-.62,-.33,0,.33,.62,.88,1].map(offset => center + offset * clearance))])].sort((left,right) => left - right)
  const slices = stations.flatMap(z => {
    const segment = shell.findIndex(([end]) => end >= z)
    if (segment === 0) return [nose]
    const left = shell[segment - 1], right = shell[segment]
    if (!left || !right) return []
    const mix = (z - left[0]) / (right[0] - left[0])
    return [[z,T.MathUtils.lerp(left[1],right[1],mix),T.MathUtils.lerp(left[2],right[2],mix)] as const]
  })
  add(paint, surface(slices.map(([z,width,height]) => {
    const offset = Math.min(...arches.map(center => Math.abs(center - z)))
    const lip = offset < clearance ? Math.min(height - .045, Math.max(ride, radius + Math.sqrt(clearance ** 2 - offset ** 2))) : ride
    return [[-width * .89,lip,z],[-width,height - .105,z],[-width * .93,height,z],[-width * .67,height + .035,z],
      [width * .67,height + .035,z],[width * .93,height,z],[width,height - .105,z],[width * .89,lip,z]]
  })))
  add(trim, block([track * 1.59,.13,(tailZ - noseZ) * .92],[0,ride,0]))

  const windscreen = (from: Section, to: Section) => surface([from,to].map(([z,width,height]) =>
    [[-width,height,z],[0,height+.039,z],[width,height,z]]))
  add(glass, windscreen(cowl, windshield))
  add(glass, windscreen(backlight, deck))
  add(carId === 2 ? trim : paint, surface([windshield,backlight].map(([z,width,height]) =>
    [[-width,height,z],[-width*.74,height+.047,z],[width*.74,height+.047,z],[width,height,z]])))

  const front: T.Group[] = []
  const rimRadius = radius * (carId === 5 ? .64 : .73)
  const tireGeometry = new T.LatheGeometry([
    new T.Vector2(rimRadius,-tread*.44), new T.Vector2(radius*.90,-tread*.5), new T.Vector2(radius*.985,-tread*.36),
    new T.Vector2(radius,-tread*.23), new T.Vector2(radius,tread*.23), new T.Vector2(radius*.985,tread*.36),
    new T.Vector2(radius*.90,tread*.5), new T.Vector2(rimRadius,tread*.44),
  ],24).rotateZ(Math.PI/2)
  const brakeDisc = cylinderOnX(rimRadius*.87, .045)
  const lipGeometry = new T.TorusGeometry(rimRadius*.95,.021,6,24).rotateY(Math.PI/2)
  const hub = cylinderOnX(rimRadius*.28,.055)
  const lowerY = noseHeight - .19
  add(trim, block([noseWidth*1.93,.09,.19],[0,ride+.015,noseZ+.035]))
  add(trim, block([noseWidth*1.69,Math.max(.09,noseHeight-ride-.11),.065],[0,(noseHeight+ride)/2-.015,noseZ+.014]))
  add(trim, block([tailWidth*1.92,tailHeight-ride-.06,.12],[0,(tailHeight+ride)/2,tailZ-.049]))
  add(trim, block([span,.055,chord],[0,tailHeight+rise,tailZ-chord*.58]))

  for (const side of [-1,1]) {
    const point = ([z,width,height]: Section): Point => [side*width,height,z]
    const windows = [[point(cowl),point(windshield)], [point(deck),point(backlight)]]
    add(glass, surface(side < 0 ? windows : windows.map(row => [...row].reverse())))
    const frame = carId === 2 ? trim : paint
    add(frame, pillar(point(cowl),point(windshield),.038))
    add(frame, pillar(point(deck),point(backlight),.044))
    if (carId === 1 || carId === 3 || carId === 5) {
      const base = new T.Vector3(...point(cowl)).lerp(new T.Vector3(...point(deck)),.54)
      const roof = new T.Vector3(...point(windshield)).lerp(new T.Vector3(...point(backlight)),.59)
      add(frame, pillar(base.toArray(),roof.toArray(),carId === 5 ? .071 : .041))
    }
    add(trim, block([.19,.085,.17],[side*(cowl[1]+.065),cowl[2]+.16,cowl[0]+.26],side*.14))
    add(trim, block([.17,.105,1.48],[side*shell[3][1]*.9,ride+.04,.03]))
    add(trim, block([headWidth+.045,headHeight+.044,.075],[side*(noseWidth-headWidth*.59),noseHeight-.06,noseZ-.008],side*(carId === 2 ? .19 : .11)))
    const lensX = side*(noseWidth-headWidth*.59)
    if (carId === 3) {
      for (const offset of [-.065,.065]) add(headlight, cylinderOnX(.054,.032).rotateY(Math.PI/2).translate(lensX+offset,noseHeight-.06,noseZ-.058))
    } else {
      add(headlight, block([headWidth,headHeight,.046],[lensX,noseHeight-.06,noseZ-.047],side*(carId === 2 ? .19 : .11)))
    }
    if (carId === 1) {
      for (const offset of [-.081,.081]) add(lights, cylinderOnX(.061,.039).rotateY(Math.PI/2).translate(side*(tailWidth-.20)+offset,tailHeight-.095,tailZ+.033))
    } else {
      add(lights, block([rearWidth,rearHeight,.049],[side*(tailWidth-rearWidth*.65),tailHeight-.095,tailZ+.023]))
    }
    add(alloy, new T.TorusGeometry(.061,.014,6,12).translate(side*tailWidth*.67,ride+.076,tailZ+.024))
    if (rise > .08) add(trim, block([.069,rise+.09,.13],[side*span*.32,tailHeight+rise/2-.034,tailZ-chord*.65],side*.12))
    if (carId === 4) add(paint, block([.045,.18,chord*.96],[side*span*.49,tailHeight+rise+.008,tailZ-chord*.58]))
    if (carId === 3 || carId === 5) add(headlight, block([headWidth*.43,.037,.043],[side*noseWidth*.67,lowerY,noseZ-.027]))
    if (carId === 1 || carId === 5) add(lights, block([.125,rearHeight*.47,.045],[side*tailWidth*.3,tailHeight-.11,tailZ+.025]))
    if (carId === 0 || carId === 2 || carId === 4) add(trim, block([.14,.043,.46],[side*.63,cowl[2]-.035,cowl[0]-.23]))

    const face = side*tread*.49
    const spokesGeometry = Array.from({length:spokes}, (_,index) => box.clone()
      .scale(.043,rimRadius*.81,carId === 2 ? .029 : .047).translate(face,rimRadius*.52,0).rotateX(index*Math.PI*2/spokes))
    const rim = mergeGeometries([...spokesGeometry,lipGeometry.clone().translate(face,0,0),hub.clone().translate(face,0,0)])
    for (const z of arches) {
      const wheel = new T.Group()
      wheel.name = z < 0 ? 'front wheel' : 'rear wheel'
      wheel.position.set(side*track,radius,z)
      wheel.add(new T.Mesh(tireGeometry,tire), new T.Mesh(rim,alloy), new T.Mesh(brakeDisc.clone().translate(face*.67,0,0),rotor),
        new T.Mesh(block([.055,rimRadius*.38,.09],[face*.77,rimRadius*.27,rimRadius*.68]),caliper))
      if (carId === 5) add(trim, block([tread*1.05,.23,.065],[side*track,.19,z+radius+.065]))
      body.add(wheel)
      if (z < 0) front.push(wheel)
    }
  }

  if (carId === 3) add(trim, block([.68,.14,.86],[0,noseHeight+.085,-1.17]))
  if (carId === 5) add(trim, block([.36,.08,.24],[0,windshield[2]+.065,.16]))
  add(paint, surface([[[-noseWidth*.79,ride,noseZ],[noseWidth*.79,ride,noseZ]],
    [[-noseWidth*.67,noseHeight+.035,noseZ],[noseWidth*.67,noseHeight+.035,noseZ]]]))
  add(paint, surface([[[tailWidth*.88,ride,tailZ],[-tailWidth*.88,ride,tailZ]],
    [[tailWidth*.67,tailHeight+.035,tailZ],[-tailWidth*.67,tailHeight+.035,tailZ]]]))
  for (const [material, geometries] of panels) {
    for (const geometry of geometries) geometry.deleteAttribute('uv')
    body.add(new T.Mesh(mergeGeometries(geometries),material))
  }
  const shade = new T.Mesh(new T.CircleGeometry(1,24),new T.MeshBasicMaterial({color:palette.shade,transparent:true,opacity:.55,depthWrite:false}))
  shade.scale.set(track+.45,(tailZ-noseZ)*.60,1)
  shade.rotation.x = -Math.PI/2
  shade.position.y = .012
  body.add(shade)
  return { body, front, lights }
}
