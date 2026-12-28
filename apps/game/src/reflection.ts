import * as T from 'three'
import { Reflector } from 'three/addons/objects/Reflector.js'

const reflectionLayer = 2
const emptySky = new T.Color(0)

export function roadReflection(road: T.Mesh, renderer: T.WebGLRenderer, scene: T.Scene) {
  const base = road.material
  if (!(base instanceof T.MeshStandardMaterial)) return
  const layer = new T.Layers()
  layer.set(reflectionLayer)
  const lodParents = new Set<T.LOD>()
  let hasCity = false
  scene.traverse(object => {
    if (object === road || !(object instanceof T.Mesh) || !object.layers.test(layer)) return
    hasCity = true
    if (object.parent instanceof T.LOD && !object.parent.layers.test(layer)) lodParents.add(object.parent)
  })
  if (!hasCity) return
  for (const lod of lodParents) lod.layers.enable(reflectionLayer)

  const plane = new T.BufferGeometry()
  const mirror = new Reflector(plane, { textureWidth: 1, textureHeight: 1, multisample: 0, clipBias: .00005 })
  mirror.rotation.x = -Math.PI / 2
  mirror.updateMatrixWorld()
  const target = mirror.getRenderTarget()
  const group = new T.Group()
  const projector = new T.Matrix4()
  const viewPosition = new T.Vector3()
  const material = base.clone()
  material.onBeforeCompile = shader => {
    shader.uniforms['roadMirror'] = { value: target.texture }
    shader.uniforms['roadProjector'] = { value: projector }
    shader.vertexShader = `
      uniform mat4 roadProjector;
      varying vec4 roadProjection;
      varying vec2 roadXZ;
    ` + shader.vertexShader.replace('#include <project_vertex>', `
      #include <project_vertex>
      vec4 roadWorld = modelMatrix * vec4(transformed, 1.0);
      roadProjection = roadProjector * roadWorld;
      roadXZ = roadWorld.xz;
    `)
    shader.fragmentShader = `
      uniform sampler2D roadMirror;
      varying vec4 roadProjection;
      varying vec2 roadXZ;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      if (roadProjection.w > 0.0) {
        vec2 mirrorUV = roadProjection.xy / roadProjection.w * 0.5 + 0.5;
        vec2 wave = sin(roadXZ.yx * vec2(8.1, 3.7) + cos(roadXZ * 5.2));
        mirrorUV += wave * vec2(0.0014, 0.0025) * (0.4 + roughnessFactor);
        vec2 edge = min(mirrorUV, 1.0 - mirrorUV);
        float border = smoothstep(0.005, 0.065, min(edge.x, edge.y));
        float grazing = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        vec2 streak = vec2(0.0009, 0.0035) * (0.4 + roughnessFactor);
        vec3 reflected = texture2D(roadMirror, mirrorUV).rgb * 0.5
          + (texture2D(roadMirror, mirrorUV - streak).rgb + texture2D(roadMirror, mirrorUV + streak).rgb) * 0.25;
        outgoingLight += reflected * border * mix(0.12, 0.60, grazing * grazing);
      }
      #include <opaque_fragment>
    `)
  }

  return {
    resize(width: number, height: number) { target.setSize(width, height) },
    draw(camera: T.PerspectiveCamera) {
      camera.updateWorldMatrix(true, false)
      if (viewPosition.setFromMatrixPosition(camera.matrixWorld).y <= 0) {
        road.material = base
        return
      }
      const reflected = mirror.getReflectionCamera(camera)
      reflected.layers.set(reflectionLayer)
      const background = scene.background
      const roadVisible = road.visible
      scene.background = emptySky
      road.visible = false
      try {
        mirror.onBeforeRender(renderer, scene, camera, plane, material, group)
      } finally {
        road.visible = roadVisible
        scene.background = background
      }
      projector.multiplyMatrices(reflected.projectionMatrix, reflected.matrixWorldInverse)
      road.material = material
    },
    fallback() { road.material = base },
    dispose() {
      road.material = base
      for (const lod of lodParents) lod.layers.disable(reflectionLayer)
      material.dispose()
      mirror.dispose()
      plane.dispose()
    },
  }
}
