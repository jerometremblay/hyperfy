import { AmbientLight, Matrix4 } from 'three'
import { AmbientLightNode } from 'three/webgpu'
import { float, positionWorld, select, uniform, vec3, vec4 } from 'three/tsl'
import {
  houseName, mainHalfWidth, mainFront, mainBack, extensionHalfWidth, extensionBack, extensionCeiling, roofHeight,
} from './IndoorEnvironment.js'

class LocalAmbientLight extends AmbientLight {}

class LocalAmbientLightNode extends AmbientLightNode {
  constructor(light) {
    super(light)
    this.houseInverse = uniform(light.houseInverse)
  }

  setup({ context }) {
    const position = this.houseInverse.mul(vec4(positionWorld, 1)).xyz
    const absX = position.x.abs()
    const main = position.z.greaterThanEqual(mainFront).and(position.z.lessThanEqual(mainBack))
      .and(absX.lessThanEqual(mainHalfWidth))
      .and(position.y.lessThanEqual(float(roofHeight(0)).sub(absX.mul(3.8 / 9))))
    const extension = position.z.greaterThan(mainBack).and(position.z.lessThanEqual(extensionBack))
      .and(absX.lessThanEqual(extensionHalfWidth)).and(position.y.lessThanEqual(extensionCeiling))
    const inside = position.y.greaterThanEqual(0).and(main.or(extension))
    context.irradiance.addAssign(select(inside, this.colorNode, vec3(0)))
  }
}

LocalAmbientLight.registerNode(LocalAmbientLightNode)

export class IndoorAmbient {
  constructor(world) {
    this.world = world
    this.light = new LocalAmbientLight('#ffd29a', 0)
    this.light.houseInverse = new Matrix4()
    this.world.stage.scene.add(this.light)
    this.nextSearch = 0
  }

  update(now = performance.now()) {
    if (this.house && this.world.entities.get(this.house.data.id) !== this.house) {
      this.house = null
      this.light.intensity = 0
      this.nextSearch = 0
    }
    if (!this.house && now >= this.nextSearch) {
      this.nextSearch = now + 1000
      this.house = [...this.world.entities.items.values()].find(
        app => app.isApp && this.world.blueprints.get(app.data.blueprint)?.name === houseName
      )
    }
    if (!this.house?.root) return
    this.light.houseInverse.copy(this.house.root.matrixWorld).invert()
    const value = this.house.blueprint?.props?.interiorFill
    const fill = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(3, value)) : 1
    this.light.intensity = 0.5 * fill
  }

  dispose() {
    this.light.removeFromParent()
    this.light.dispose()
  }
}
