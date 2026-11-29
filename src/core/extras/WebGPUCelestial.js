import { SkyMesh } from 'three/addons/objects/SkyMesh.js'
import { MeshBasicNodeMaterial, LineBasicNodeMaterial } from 'three/webgpu'
import {
  atan,
  attribute,
  cameraPosition,
  cameraProjectionMatrix,
  cameraViewMatrix,
  float,
  mix,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  viewportSize,
} from 'three/tsl'
import * as THREE from './three'
import { getCelestialVisibility, getObservedMagnitude, getStarVisibility } from './celestialVisibility'
import { CELESTIAL_ANNOTATION_LINEAR_COLOR, CELESTIAL_ANNOTATION_OPACITY } from './celestialAnnotationStyle'

export function createWebGPUSky(uniforms) {
  const sky = new SkyMesh()
  sky.material.uniforms = uniforms
  sky.sunPosition.value = uniforms.sunPosition.value
  sky.rayleigh.value = 2
  sky.cloudCoverage.value = 0
  sky.showSunDisc.value = 0.001
  const sunAltitude = uniform(0).onRenderUpdate(() => uniforms.sunAltitude.value)
  const appearance = uniform(0).onRenderUpdate(() => uniforms.diffuseSkyAppearance.value)
  const bortle = uniform(0).onRenderUpdate(() => uniforms.diffuseSkyBortleClass.value)
  const direction = positionWorld.sub(cameraPosition).normalize()
  const altitude = direction.y
    .clamp(0, 1)
    .asin()
    .mul(180 / Math.PI)
  const depression = sunAltitude.negate().max(0)
  const solar = sky.sunPosition.normalize()
  const facing = direction.xz.dot(solar.xz.div(solar.xz.length().max(0.0001))).clamp(-1, 1)
  const sunward = facing.mul(0.5).add(0.5).pow(1.5)
  const horizon = altitude.div(-18).exp()
  const night = float(1).sub(smoothstep(-18, -6, sunAltitude))
  const glowHeight = mix(24, 4, smoothstep(0, 15, depression))
  const glow = sunward.mul(altitude.negate().div(glowHeight).exp()).mul(
    depression
      .sub(3)
      .max(0)
      .mul(smoothstep(3, 5, depression))
      .mul(-0.55)
      .exp()
  )
  const antisolar = facing.negate().max(0).pow(2)
  const shallow = smoothstep(-1, 0.5, depression).mul(float(1).sub(smoothstep(3, 6, depression)))
  const bounds = vec2(0, 25)
    .add(vec2(2, 5).mul(depression.clamp(0, 1)))
    .add(vec2(6, 10).mul(depression.sub(1).clamp(0, 1)))
    .add(vec2(5, 10).mul(depression.sub(2).clamp(0, 1)))
    .add(vec2(12, 15).mul(depression.sub(3).clamp(0, 1)))
    .add(vec2(10, 20).mul(depression.sub(4).clamp(0, 1)))
  const shadow = float(1)
    .sub(smoothstep(bounds.x.sub(8), bounds.x.add(8), altitude))
    .mul(smoothstep(0, 1, depression))
    .mul(antisolar)
    .mul(shallow)
  const belt = altitude
    .sub(bounds.x)
    .div(bounds.y.sub(bounds.x))
    .clamp(0, 1)
    .mul(Math.PI)
    .sin()
    .abs()
    .pow(2)
    .mul(antisolar)
    .mul(shallow)
  const purpleHeight = mix(24, 10, smoothstep(2, 6, depression))
  const purple = smoothstep(2, 4, depression)
    .mul(float(1).sub(smoothstep(4, 6, depression)))
    .mul(sunward.pow(2))
    .mul(altitude.sub(purpleHeight).div(12).abs().pow(2).negate().exp())
  const floor = vec3(0.0015, 0.002, 0.006)
  const twilight = mix(vec3(0.018, 0.03, 0.07), vec3(0.03, 0.045, 0.08), horizon)
    .add(
      mix(vec3(0.025, 0.04, 0.055), vec3(0.035, 0.04, 0.04), horizon).mul(float(1).sub(smoothstep(0, 6, depression)))
    )
    .mul(float(1).sub(shadow.mul(0.25)))
    .add(vec3(0.032, 0.012, 0.016).mul(belt))
    .add(vec3(0.035, 0.02, 0.036).mul(purple))
    .add(vec3(0.28, 0.17, 0.095).mul(glow))
    .mul(float(1).sub(night))
    .add(floor)
  const daylight = smoothstep(-3, 8, sunAltitude)
  const scattering = sky.material.colorNode.rgb.max(0).mul(0.05)
  const color = mix(twilight, mix(scattering, vec3(0.18, 0.6, 1.2), daylight.mul(0.8)), daylight)
  const equatorial = uniform(uniforms.worldToCelestial.value).mul(direction).normalize()
  const diffuseUV = vec2(
    float(0.5)
      .sub(atan(equatorial.z.negate(), equatorial.x).div(2 * Math.PI))
      .fract(),
    equatorial.y.clamp(-1, 1).asin().div(Math.PI).add(0.5)
  )
  const map = texture(uniforms.diffuseSkyMap.value, diffuseUV)
  sky.onBeforeRender = () => {
    map.value = uniforms.diffuseSkyMap.value
  }
  const luminance = vec3(0.2126, 0.7152, 0.0722)
  const diffuse = map.rgb.sub(0.0008).max(0)
  const tinted = mix(vec3(diffuse.dot(luminance)), diffuse, mix(0.08, 0.45, appearance))
  const relativeGlow = color.sub(floor).dot(luminance).max(0).div(floor.dot(luminance))
  const moonDirection = uniform(uniforms.diffuseMoonDirection.value)
  const moonFraction = uniform(0).onRenderUpdate(() => uniforms.diffuseMoonFraction.value)
  const moonAltitude = moonDirection.y
    .clamp(-1, 1)
    .asin()
    .mul(180 / Math.PI)
  const separation = direction.dot(moonDirection).clamp(-1, 1).acos()
  const moonGlow = moonFraction
    .mul(smoothstep(-5, 15, moonAltitude))
    .mul(separation.div(0.55).pow(2).negate().exp().mul(0.75).add(0.25))
  const zenith = float(90).sub(altitude.clamp(0.5, 90))
  const airMass = float(1)
    .div(
      zenith
        .mul(Math.PI / 180)
        .cos()
        .add(float(96.07995).sub(zenith).max(0.001).pow(-1.6364).mul(0.50572))
        .max(0.025)
    )
    .min(40)
  const transmission = airMass
    .sub(1)
    .max(0)
    .mul(-0.0288)
    .exp()
    .mul(smoothstep(0, 6, altitude))
  const visibility = float(1)
    .sub(smoothstep(0.05, 0.2, relativeGlow))
    .mul(float(1).sub(smoothstep(4, 7, bortle)))
    .mul(float(1).sub(moonGlow.mul(0.78)))
    .mul(transmission)
  sky.material.colorNode = vec4(
    color.add(
      tinted
        .mul(mix(0.55, 1.6, appearance))
        .mul(visibility)
        .mul(0.1)
    ),
    1
  )
  return sky
}

function projectDirection(direction, offset = vec2(0)) {
  const clip = cameraProjectionMatrix.mul(vec4(cameraViewMatrix.mul(vec4(direction, 0)).xyz, 0))
  return vec4(clip.xy.add(offset.mul(clip.w)), clip.w, clip.w)
}

export function createWebGPUStars(source) {
  const uniforms = source.material.uniforms
  const geometry = new THREE.PlaneGeometry()
  const directions = source.geometry.getAttribute('position')
  const colors = source.geometry.getAttribute('color')
  const magnitudes = source.geometry.getAttribute('magnitude')
  geometry.setAttribute('starDirection', new THREE.InstancedBufferAttribute(directions.array, 3))
  geometry.setAttribute('starColor', new THREE.InstancedBufferAttribute(colors.array, 3))
  const photometry = new THREE.InstancedBufferAttribute(new Float32Array(directions.count * 3), 3)
  geometry.setAttribute('starPhotometry', photometry)
  const rotation = uniform(uniforms.celestialRotation.value)
  const light = attribute('starPhotometry', 'vec3')
  const direction = rotation.mul(attribute('starDirection', 'vec3'))
  const size = light.x.mul(viewportSize.y.div(800).max(0.5))
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  })
  material.uniforms = uniforms
  material.vertexNode = projectDirection(direction, positionLocal.xy.mul(size).mul(2).div(viewportSize))
  const disc = uv().mul(2).sub(1)
  const r2 = disc.dot(disc)
  const profile = r2
    .mul(-3)
    .exp()
    .mul(float(1).sub(smoothstep(0.6, 1, r2)))
  material.colorNode = vec4(attribute('starColor', 'vec3').mul(light.y), light.z.mul(profile))
  const stars = new THREE.InstancedMesh(geometry, material, directions.count)
  stars.name = source.name
  stars.frustumCulled = false
  stars.visible = false
  stars.renderOrder = source.renderOrder
  const lines = source.getObjectByName('constellations')
  lines.material.dispose()
  lines.material = new LineBasicNodeMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  })
  const lineDirection = rotation.mul(positionLocal)
  lines.material.vertexNode = projectDirection(lineDirection)
  const lineOpacity = uniform(0).onRenderUpdate(() => uniforms.constellationOpacity.value)
  lines.material.colorNode = vec4(
    vec3(...CELESTIAL_ANNOTATION_LINEAR_COLOR),
    smoothstep(0, 0.035, varying(lineDirection.y)).mul(lineOpacity).mul(CELESTIAL_ANNOTATION_OPACITY)
  )
  stars.add(lines)
  const worldDirection = new THREE.Vector3()
  stars.updatePhotometry = () => {
    const sun = uniforms.sunDirection.value.toArray()
    const moon = uniforms.moonDirection.value.toArray()
    const fraction = uniforms.moonFraction.value
    const bortle = uniforms.bortleClass.value
    const rotated = [0, 0, 0]
    for (let i = 0; i < directions.count; i++) {
      worldDirection.fromBufferAttribute(directions, i).applyMatrix3(rotation.value).toArray(rotated)
      const magnitude = magnitudes.getX(i)
      const observed = getObservedMagnitude(magnitude, rotated, sun, moon, fraction)
      const visibility = getStarVisibility(magnitude, rotated, sun, moon, fraction, bortle)
      photometry.setXYZ(
        i,
        THREE.MathUtils.clamp(3.5 - 0.3 * observed, 1.5, 4.5),
        Math.min(5, 2.5 * 10 ** (-0.15 * observed)),
        visibility
      )
    }
    photometry.needsUpdate = true
  }
  source.geometry.dispose()
  source.material.dispose()
  return stars
}

function replaceCelestialMaterial(mesh) {
  const source = mesh.material
  mesh.material = new MeshBasicNodeMaterial({
    transparent: true,
    blending: source.blending,
    depthWrite: false,
    fog: false,
  })
  mesh.material.uniforms = source.uniforms
  source.dispose()
  return mesh.material
}

export function setupWebGPUMoon(moon) {
  const material = replaceCelestialMaterial(moon)
  const values = material.uniforms
  const radius = uniform(0).onRenderUpdate(() => values.angularRadius.value)
  const opacity = uniform(1).onRenderUpdate(() => values.opacity.value)
  material.vertexNode = projectDirection(celestialRay(values, positionLocal.xy.mul(radius.tan())))
  const disc = uv().mul(2).sub(1)
  const r2 = disc.dot(disc)
  const normal = vec3(disc, float(1).sub(r2).max(0).sqrt())
  const light = normal.dot(uniform(values.lightDirection.value))
  const edge = float(1).sub(smoothstep(0.98, 1, r2))
  material.colorNode = vec4(
    vec3(0.78, 0.8, 0.84).mul(light.max(0).mul(0.5).add(0.5)),
    opacity.mul(smoothstep(-0.01, 0.01, light)).mul(edge)
  )
}

function celestialRay(values, tangent) {
  return uniform(values.direction.value)
    .add(uniform(values.right.value).mul(tangent.x))
    .add(uniform(values.up.value).mul(tangent.y))
    .normalize()
}

export function setupWebGPUCelestialMarker(marker) {
  const material = replaceCelestialMaterial(marker)
  const values = material.uniforms
  const offset = uniform(0).onRenderUpdate(() => values.textOffset.value)
  const opacity = uniform(0).onRenderUpdate(() => values.opacity.value)
  const sampleUV = vec2(uv().x, uv().y.add(uv().x.greaterThan(0.14).select(offset.div(256), 0)))
  const map = texture(null, sampleUV)
  const prepare = marker.onBeforeRender
  marker.onBeforeRender = () => {
    prepare()
    map.value = values.map.value
  }
  material.vertexNode = projectDirection(
    celestialRay(values, positionLocal.xy.mul(uniform(values.extent.value)).add(uniform(values.offset.value)))
  )
  material.colorNode = vec4(
    map.rgb,
    map.a
      .mul(opacity)
      .mul(CELESTIAL_ANNOTATION_OPACITY)
      .mul(smoothstep(0, 0.035, uniform(values.direction.value).y))
  )
}

export function setupWebGPUPlanets(group) {
  for (const planet of group.planets) {
    const source = planet.disc
    const material = replaceCelestialMaterial(source)
    const values = material.uniforms
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material)
    mesh.name = source.name
    mesh.frustumCulled = false
    const observed = uniform(0)
    const visibility = uniform(0)
    mesh.onBeforeRender = () => {
      const args = [
        values.magnitude.value,
        values.direction.value,
        values.sunDirection.value,
        values.moonDirection.value,
        values.moonFraction.value,
      ]
      observed.value = getObservedMagnitude(...args)
      visibility.value = getCelestialVisibility(...args, values.bortleClass.value)
    }
    const size = observed.mul(-0.3).add(3.5).clamp(1.5, 4.5).mul(viewportSize.y.div(800).max(0.5))
    material.vertexNode = projectDirection(
      uniform(values.direction.value),
      positionLocal.xy.mul(size).mul(2).div(viewportSize)
    )
    const disc = uv().mul(2).sub(1)
    const r2 = disc.dot(disc)
    const profile = r2
      .mul(-3)
      .exp()
      .mul(float(1).sub(smoothstep(0.6, 1, r2)))
    const brightness = float(10).pow(observed.mul(-0.15)).mul(2.5).clamp(0, 5)
    material.colorNode = vec4(uniform(values.color.value).mul(brightness), visibility.mul(profile))
    source.removeFromParent()
    source.geometry.dispose()
    planet.anchor.add(mesh)
    planet.disc = mesh
    setupWebGPUCelestialMarker(planet.marker)
  }
}
