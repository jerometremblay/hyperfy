import * as THREE from './three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { frontFacing, positionLocal, select, texture, uniform, uv, varying, vec2, vec4 } from 'three/tsl'

// Match the WebGL portal shader, including projective sampling and back-side status text.
export function createWebGPUPortalMaterial(portal) {
  const material = new MeshBasicNodeMaterial({ side: THREE.DoubleSide })
  const uniforms = {
    preview: texture(portal.view.target.texture),
    textureMatrix: uniform(portal.view.textureMatrix),
    linked: uniform(false),
    fallback: uniform(new THREE.Color('#000000')),
    doubleside: uniform(portal.doubleside),
    previewFront: uniform(portal.previewFront),
    previewBack: uniform(portal.previewBack),
    status: texture(portal.view.target.texture),
    showStatus: uniform(false),
    inactive: uniform(new THREE.Color('#d3d3d3')),
  }
  const projected = varying(uniforms.textureMatrix.mul(vec4(positionLocal, 1)))
  const preview = uniforms.preview.sample(projected.xy.div(projected.w).flipY()).rgb
  const statusUV = vec2(select(frontFacing, uv().x, uv().x.oneMinus()), uv().y)
  const status = uniforms.status.sample(statusUV).rgb
  const enabled = select(frontFacing, uniforms.previewFront, uniforms.previewBack)
  const content = select(uniforms.showStatus, status, select(uniforms.linked, preview, uniforms.fallback))
  material.colorNode = select(
    frontFacing.or(uniforms.doubleside),
    select(enabled, content, uniforms.fallback),
    uniforms.inactive
  )
  material.uniforms = uniforms
  return material
}
