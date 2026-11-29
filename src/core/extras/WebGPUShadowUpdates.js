import { ShadowNode } from 'three/webgpu'

let installed = false

// Three's WebGPU renderer does not implement WebGL's renderer-wide shadow
// freeze. Honor the same flag for each shadow node, including CSM cascades.
export function installWebGPUShadowUpdates() {
  if (installed) return
  const updateBefore = ShadowNode.prototype.updateBefore
  ShadowNode.prototype.updateBefore = function (frame) {
    // Each scene render has its own ID. Cache this skipped update for the
    // preview; pending shadows still update on the next main-view render.
    if (frame.renderer.shadowMap.autoUpdate === false) return
    return updateBefore.call(this, frame)
  }
  installed = true
}
