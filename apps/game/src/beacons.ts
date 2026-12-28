import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Placement = { readonly x: number; readonly z: number; readonly yaw: number }

const pending = new WeakSet<THREE.Object3D>()

export function installBeacons(root: THREE.Object3D, placements: Placement[]): () => void {
  const cancel = () => pending.delete(root)
  if (typeof window === 'undefined' || placements.length === 0) return cancel

  pending.add(root)

  new GLTFLoader().load(new URL('./beacon.glb', import.meta.url).href, ({ scene }) => {
    if (!pending.has(root)) return
    pending.delete(root)

    scene.updateMatrixWorld(true)
    const byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>()
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.Material)) return
      const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld)
      const parts = byMaterial.get(object.material) ?? []
      parts.push(geometry)
      byMaterial.set(object.material, parts)
    })

    const batches = new THREE.Group()
    batches.name = 'roadside beacons'
    const matrix = new THREE.Matrix4()
    for (const [material, parts] of byMaterial) {
      const geometry = mergeGeometries(parts)
      if (!geometry) continue
      const batch = new THREE.InstancedMesh(geometry, material, placements.length)
      batch.layers.enable(2)
      placements.forEach(({ x, z, yaw }, index) => {
        batch.setMatrixAt(index, matrix.makeRotationY(yaw).setPosition(x, 0, z))
      })
      batch.instanceMatrix.needsUpdate = true
      batch.computeBoundingSphere()
      batches.add(batch)
    }
    root.add(batches)
  }, undefined, cancel)
  return cancel
}
