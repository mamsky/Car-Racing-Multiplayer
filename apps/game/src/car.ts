import * as T from 'three'

export function makeCar(color = 0xff541e) {
  const body = new T.Group()
  const box = new T.BoxGeometry()
  const paint = new T.MeshPhongMaterial({color, shininess:75})
  const trim = new T.MeshLambertMaterial({color:0x141a20})
  const glass = new T.MeshPhongMaterial({color:0x254055, shininess:95})
  const silver = new T.MeshLambertMaterial({color:0xe3ebea})
  const lights = new T.MeshBasicMaterial({color:0xe32526})
  type XYZ = [number,number,number]
  function part(material: T.Material, size: XYZ, position: XYZ) {
    const mesh = new T.Mesh(box,material)
    mesh.scale.set(...size)
    mesh.position.set(...position)
    body.add(mesh)
    return mesh
  }
  part(trim,[1.94,.2,4.23],[0,.25,0])
  part(paint,[1.86,.45,4.15],[0,.56,0])
  part(paint,[1.78,.18,1.25],[0,.79,-1.41]).rotation.x = -.09
  part(glass,[1.62,.54,1.42],[0,1.02,.14])
  part(glass,[1.6,.15,1],[0,1,-.85]).rotation.x = -.58
  part(glass,[1.6,.15,.91],[0,1.04,1.16]).rotation.x = .54
  part(paint,[1.64,.1,1.41],[0,1.31,.12])
  part(paint,[1.98,.23,.83],[0,.84,1.66])
  part(trim,[1.97,.25,.06],[0,.76,2.08])
  part(trim,[2.04,.09,.28],[0,1.16,1.89])
  part(silver,[.43,.14,.04],[0,.49,2.08])
  const tire = new T.CylinderGeometry(.365,.365,.28,24).rotateZ(Math.PI/2)
  const rim = new T.CylinderGeometry(.235,.235,.29,12).rotateZ(Math.PI/2)
  const front: T.Group[] = []
  for (const side of [-1,1]) {
    part(trim,[.07,.3,.09],[side*.71,1,1.88])
    part(lights,[.63,.13,.05],[side*.59,.77,2.13])
    part(silver,[.46,.12,.05],[side*.64,.63,-2.09])
    part(trim,[.22,.12,.24],[side*.95,1,-.48])
    part(paint,[.21,.18,3.73],[side*.89,.78,-.02])
    part(trim,[.12,.02,1.41],[side*.11,1.37,.12])
    for (const z of [-1.31,1.32]) {
      const wheel = new T.Group()
      wheel.add(new T.Mesh(tire,trim), new T.Mesh(rim,silver))
      wheel.position.set(side*.91,.37,z)
      body.add(wheel)
      if (z < 0) front.push(wheel)
    }
  }
  const shade = new T.Mesh(new T.CircleGeometry(1,24),new T.MeshBasicMaterial({color:0x09101b,transparent:true,opacity:.55,depthWrite:false}))
  shade.scale.set(1.36,2.58,1)
  shade.rotation.x = -Math.PI/2
  shade.position.y = .012
  body.add(shade)
  return { body, front, lights }
}
