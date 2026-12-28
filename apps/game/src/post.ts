import * as T from 'three'

const fullscreenVertex = `
  varying vec2 screenUV;
  void main() {
    screenUV = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const bloomFragment = `
  varying vec2 screenUV;
  uniform sampler2D source;
  uniform vec2 stride;
  vec3 highlight(vec2 uv) {
    vec3 color = texture2D(source, uv).rgb;
    return color * smoothstep(0.72, 1.65, max(max(color.r, color.g), color.b));
  }
  void main() {
    vec3 glow = vec3(0.0);
    for (int row = -1; row <= 1; row++) {
      for (int col = -1; col <= 1; col++) {
        vec2 offset = vec2(float(col), float(row));
        glow += highlight(screenUV + offset * stride) * (2.0 - abs(offset.x)) * (2.0 - abs(offset.y));
      }
    }
    gl_FragColor = vec4(glow / 16.0, 1.0);
  }
`

const compositeFragment = `
  varying vec2 screenUV;
  uniform sampler2D source, depthMap, glowMap;
  uniform vec2 texel, clipPlanes, effects;
  uniform float projectionScale, blurStrength, aberration;

  float luma(vec3 color) {
    return dot(color, vec3(0.2126, 0.7152, 0.0722));
  }
  float depthAt(vec2 uv) {
    float depth = texture2D(depthMap, uv).r;
    return clipPlanes.x * clipPlanes.y / mix(clipPlanes.y, clipPlanes.x, depth);
  }
  float occlusion(vec2 uv, float centerDepth) {
    float delta = centerDepth - depthAt(uv);
    return smoothstep(0.04, 0.20, delta) * (1.0 - smoothstep(0.45, 1.5, delta));
  }
  void main() {
    vec3 center = texture2D(source, screenUV).rgb;
    vec3 west = texture2D(source, screenUV - vec2(texel.x, 0.0)).rgb;
    vec3 east = texture2D(source, screenUV + vec2(texel.x, 0.0)).rgb;
    vec3 south = texture2D(source, screenUV - vec2(0.0, texel.y)).rgb;
    vec3 north = texture2D(source, screenUV + vec2(0.0, texel.y)).rgb;
    vec2 edge = vec2(luma(east - west), luma(north - south));
    float contrast = max(abs(edge.x), abs(edge.y));
    vec3 neighbors = abs(edge.x) > abs(edge.y) ? east + west : north + south;
    vec3 color = mix(center, 0.5 * neighbors, 0.37 * smoothstep(0.045, 0.18, contrast / (0.5 + luma(center))));

    vec2 radial = screenUV - vec2(0.5, 0.47);
    float edgeDistance = length(radial * vec2(1.0, 0.85));
    if (aberration > 0.0) {
      vec2 fringe = radial * aberration * smoothstep(0.27, 0.69, edgeDistance);
      color.r += (texture2D(source, screenUV + fringe).r - center.r) * 0.30;
      color.b += (texture2D(source, screenUV - fringe).b - center.b) * 0.30;
    }
    if (blurStrength > 0.0) {
      vec2 trail = radial * blurStrength;
      vec3 smear = texture2D(source, screenUV - trail * 0.45).rgb * 0.65
        + texture2D(source, screenUV - trail).rgb * 0.35;
      color = mix(color, smear, 0.72 * smoothstep(0.16, 0.68, edgeDistance));
    }
    if (effects.x > 0.0) {
      float depth = depthAt(screenUV);
      if (depth < 45.0) {
        vec2 radius = texel * clamp(0.20 * projectionScale / depth, 2.0, 11.0);
        float shade = occlusion(screenUV + vec2(radius.x, radius.y), depth)
          + occlusion(screenUV - vec2(radius.x, radius.y), depth)
          + occlusion(screenUV + vec2(-radius.x, radius.y), depth)
          + occlusion(screenUV + vec2(radius.x, -radius.y), depth);
        color *= 1.0 - 0.11 * shade * (1.0 - smoothstep(16.0, 45.0, depth));
      }
    }
    if (effects.y > 0.0) color += texture2D(glowMap, screenUV).rgb * effects.y;
    float luminance = luma(color);
    float shadowTone = 1.0 - smoothstep(0.03, 0.26, luminance);
    color = mix(vec3(luminance), color, 1.08);
    color = color * mix(vec3(1.025, 1.0, 0.985), vec3(0.89, 1.0, 1.16), shadowTone)
      + vec3(0.0006, 0.0010, 0.0025) * shadowTone;
    color *= 1.0 - 0.15 * smoothstep(0.25, 0.69, edgeDistance);
    gl_FragColor = vec4(max(vec3(0.0), color), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function postprocessing(renderer: T.WebGLRenderer, scene: T.Scene, fullQuality: boolean) {
  const depthMap = new T.DepthTexture(1, 1, T.UnsignedIntType)
  const frame = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthTexture: depthMap })
  const glow = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false })
  const bufferSize = new T.Vector2()
  const filter = { source: { value: frame.texture }, stride: { value: new T.Vector2() } }
  const grade = {
    source: filter.source, depthMap: { value: depthMap }, glowMap: { value: glow.texture },
    texel: { value: new T.Vector2() }, clipPlanes: { value: new T.Vector2() },
    effects: { value: new T.Vector2() }, projectionScale: { value: 0 }, blurStrength: { value: 0 }, aberration: { value: 0 },
  }
  const bloom = new T.ShaderMaterial({
    uniforms: filter, vertexShader: fullscreenVertex, fragmentShader: bloomFragment,
    toneMapped: false, depthWrite: false, depthTest: false,
  })
  const composite = new T.ShaderMaterial({
    uniforms: grade, vertexShader: fullscreenVertex, fragmentShader: compositeFragment,
    depthWrite: false, depthTest: false,
  })
  const screen = new T.Scene(), camera = new T.Camera()
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), composite)
  quad.frustumCulled = false
  screen.add(quad)
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let active = false

  return {
    resize(scale: number) {
      renderer.getDrawingBufferSize(bufferSize)
      const { x: width, y: height } = bufferSize
      active = scale > .7 && width > 0 && height > 0 && Math.max(width, height) <= renderer.capabilities.maxTextureSize
      const bloomActive = active && scale >= .85
      const bloomScale = fullQuality ? 4 : 6
      frame.setSize(active ? width : 1, active ? height : 1)
      glow.setSize(bloomActive ? Math.max(1, Math.floor(width / bloomScale)) : 1,
        bloomActive ? Math.max(1, Math.floor(height / bloomScale)) : 1)
      grade.texel.value.set(1 / frame.width, 1 / frame.height)
      filter.stride.value.set(1.15 / glow.width, 1.15 / glow.height)
      grade.effects.value.set(fullQuality && scale >= .9 ? 1 : 0, bloomActive ? (fullQuality ? .29 : .20) : 0)
    },
    draw(view: T.PerspectiveCamera, speed: number) {
      if (!active) return false
      grade.clipPlanes.value.set(view.near, view.far)
      grade.projectionScale.value = .5 * frame.height * view.projectionMatrix.elements[5]
      grade.blurStrength.value = motion.matches ? 0 : .036 * T.MathUtils.smoothstep(Math.abs(speed), 24, 68)
      grade.aberration.value = !motion.matches && grade.effects.value.x > 0 ? .0022 : 0

      renderer.setRenderTarget(frame)
      renderer.render(scene, view)
      if (grade.effects.value.y > 0) {
        quad.material = bloom
        renderer.setRenderTarget(glow)
        renderer.render(screen, camera)
      }
      quad.material = composite
      renderer.setRenderTarget(null)
      renderer.render(screen, camera)
      return true
    },
    dispose() {
      frame.dispose()
      glow.dispose()
      bloom.dispose()
      composite.dispose()
      quad.geometry.dispose()
    },
  }
}
