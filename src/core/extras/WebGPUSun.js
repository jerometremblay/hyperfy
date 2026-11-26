import { DirectionalLight, Vector3 } from 'three'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'

export class WebGPUSun {
  constructor(scene, options) {
    this.light = new DirectionalLight(0xffffff, options.lightIntensity)
    this.lights = [this.light]
    this.lightDirection = new Vector3(0, -1, 0)
    this.light.castShadow = options.castShadow
    if (options.castShadow) {
      const shadow = this.light.shadow
      shadow.mapSize.setScalar(options.shadowMapSize)
      shadow.bias = options.shadowBias
      shadow.normalBias = options.shadowNormalBias
      shadow.shadowNode = new CSMShadowNode(this.light, {
        cascades: options.cascades,
        maxFar: 100,
        mode: 'practical',
      })
    }
    this.update()
    scene.add(this.light, this.light.target)
  }

  set camera(camera) {
    const node = this.light.shadow.shadowNode
    if (node?.camera) node.camera = camera
  }

  update() {
    this.light.visible = this.light.intensity !== 0
    this.light.position.copy(this.lightDirection).negate()
  }

  updateFrustums() {
    const node = this.light.shadow.shadowNode
    if (node?.camera) node.updateFrustums()
  }

  dispose() {
    this.light.removeFromParent()
    this.light.target.removeFromParent()
    this.light.shadow.shadowNode?.dispose()
    this.light.dispose()
  }
}
