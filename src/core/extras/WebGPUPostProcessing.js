import { RenderPipeline } from 'three/webgpu'
import { pass, renderOutput, vec4 } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'

export class WebGPUPostProcessing {
  constructor(renderer, scene, camera) {
    this.pipeline = new RenderPipeline(renderer)
    this.pipeline.outputColorTransform = false
    this.scenePass = pass(scene, camera)
    const depth = this.scenePass.getTextureNode('depth')
    this.ambientOcclusion = ao(depth, null, camera)
    this.ambientOcclusion.resolutionScale = 0.5
    this.denoisedAO = denoise(this.ambientOcclusion.getTextureNode(), depth, null, camera)
    this.effects = []
  }

  render(bloomEnabled, aoEnabled) {
    const index = Number(bloomEnabled) + 2 * Number(aoEnabled)
    if (!this.effects[index]) {
      const scene = this.scenePass.getTextureNode()
      let color = scene.rgb
      if (aoEnabled) color = color.mul(this.denoisedAO.r)
      const glow = bloomEnabled ? bloom(vec4(color, scene.a), 0.5, 0.8, 1) : null
      if (glow) {
        glow.smoothWidth.value = 0.3
        color = color.add(glow.rgb)
      }
      const antialiasing = smaa(renderOutput(vec4(color, scene.a)))
      this.effects[index] = { glow, antialiasing }
    }
    const { antialiasing } = this.effects[index]
    if (this.pipeline.outputNode !== antialiasing) {
      this.pipeline.outputNode = antialiasing
      this.pipeline.needsUpdate = true
    }
    this.pipeline.render()
  }

  dispose() {
    this.pipeline.dispose()
    this.scenePass.dispose()
    this.denoisedAO.dispose()
    this.ambientOcclusion.dispose()
    for (const effect of this.effects) {
      effect?.glow?.dispose()
      effect?.antialiasing.dispose()
    }
  }
}
