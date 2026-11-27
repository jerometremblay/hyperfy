import { Box3, CubeCamera, HalfFloatType, Matrix4, Vector3 } from 'three'

const houseName = 'Larch House — Wired Lighting Circuits'
// Interior of the main building in Larch House's local coordinates.
const bounds = new Box3(new Vector3(-8.8, 0, -7.3), new Vector3(8.8, 9.5, 7.3))

export class IndoorEnvironment {
  constructor(world, CubeRenderTarget) {
    this.world = world
    this.CubeRenderTarget = CubeRenderTarget
    this.position = new Vector3()
    this.inverse = new Matrix4()
  }

  capture(renderer) {
    if (this.target || this.failed || !this.world.network.playerReady || this.world.loader.loading.pending) return
    const house = [...this.world.entities.items.values()].find(
      app => app.isApp && this.world.blueprints.get(app.data.blueprint)?.name === houseName
    )
    if (!house?.root.children.length) return
    const scene = this.world.stage.scene
    const target = new this.CubeRenderTarget(128, { type: HalfFloatType })
    const camera = new CubeCamera(0.15, 150, target)
    camera.position.set(1, 1.8, -2).applyMatrix4(house.root.matrixWorld)
    const previousTarget = renderer.getRenderTarget()
    const face = renderer.getActiveCubeFace()
    const mip = renderer.getActiveMipmapLevel()
    const xr = renderer.xr.enabled
    try {
      camera.update(renderer, scene)
    } catch (error) {
      this.failed = true
      target.dispose()
      console.warn('Indoor environment capture failed', error)
      return
    } finally {
      renderer.setRenderTarget(previousTarget, face, mip)
      renderer.xr.enabled = xr
    }
    this.house = house
    this.target = target
    this.world.stage.refreshIndoorEnvironments()
  }

  getMap(node) {
    const entity = node.ctx?.entity
    if (!this.target || !entity?.isApp || entity === this.house || this.world.entities.get(this.house.data.id) !== this.house) return null
    this.inverse.copy(this.house.root.matrixWorld).invert()
    this.position.setFromMatrixPosition(entity.root.matrixWorld).applyMatrix4(this.inverse)
    return bounds.containsPoint(this.position) ? this.target.texture : null
  }

  dispose() {
    this.target?.dispose()
  }
}
