import { Box3, CubeCamera, HalfFloatType, Matrix4, Vector3 } from 'three'

const houseName = 'Larch House — Wired Lighting Circuits'
// Interior of the main building in Larch House's local coordinates.
const bounds = new Box3(new Vector3(-8.8, 0, -7.3), new Vector3(8.8, 9.5, 7.3))
const refreshInterval = 60_000
const minimumRefreshInterval = 1_000
const sunMovementThreshold = Math.cos(0.5 * Math.PI / 180)

export class IndoorEnvironment {
  constructor(world, CubeRenderTarget) {
    this.world = world
    this.CubeRenderTarget = CubeRenderTarget
    this.position = new Vector3()
    this.inverse = new Matrix4()
    this.capturedSunDirection = new Vector3()
    this.face = 0
  }

  capture(renderer, now = performance.now()) {
    if (this.failed || !this.world.network.playerReady || this.world.loader.loading.pending) return
    if (this.house && this.world.entities.get(this.house.data.id) !== this.house) this.reset()
    if (!this.house) {
      this.house = [...this.world.entities.items.values()].find(
        app => app.isApp && this.world.blueprints.get(app.data.blueprint)?.name === houseName
      )
      if (!this.house?.root.children.length) {
        this.house = null
        return
      }
    }

    const sunDirection = this.world.settings.dayNightCycle && this.world.environment?.solarDirection
    const sunMoved = sunDirection?.lengthSq() > 0 && this.capturedSunDirection.lengthSq() > 0 &&
      sunDirection.dot(this.capturedSunDirection) < sunMovementThreshold
    if (!this.capturing) {
      if (this.target && now < this.nextCaptureAt && !(sunMoved && now >= this.nextSunCaptureAt)) return
      if (!this.backTarget) this.backTarget = new this.CubeRenderTarget(128, { type: HalfFloatType })
      if (!this.camera) this.camera = new CubeCamera(0.15, 150, this.backTarget)
      this.camera.renderTarget = this.backTarget
      this.camera.position.set(1, 1.8, -2).applyMatrix4(this.house.root.matrixWorld)
      this.camera.updateMatrixWorld()
      if (this.camera.coordinateSystem !== renderer.coordinateSystem) {
        this.camera.coordinateSystem = renderer.coordinateSystem
        this.camera.updateCoordinateSystem()
      }
      this.captureSunDirection = sunDirection?.clone() || null
      this.face = 0
      this.capturing = true
    }

    const previousTarget = renderer.getRenderTarget()
    const previousFace = renderer.getActiveCubeFace()
    const mip = renderer.getActiveMipmapLevel()
    const xr = renderer.xr.enabled
    const mipmapsAutoUpdate = this.backTarget.texture.mipmapsAutoUpdate
    try {
      renderer.xr.enabled = false
      this.backTarget.texture.mipmapsAutoUpdate = this.face === 5 && mipmapsAutoUpdate
      renderer.setRenderTarget(this.backTarget, this.face, 0)
      if (renderer.reversedDepthBuffer && renderer.autoClear === false) renderer.clearDepth()
      renderer.render(this.world.stage.scene, this.camera.children[this.face])
    } catch (error) {
      this.failed = true
      this.capturing = false
      this.backTarget.dispose()
      this.backTarget = null
      console.warn('Indoor environment capture failed', error)
      return
    } finally {
      if (this.backTarget) this.backTarget.texture.mipmapsAutoUpdate = mipmapsAutoUpdate
      renderer.setRenderTarget(previousTarget, previousFace, mip)
      renderer.xr.enabled = xr
    }

    if (++this.face < 6) return
    this.backTarget.texture.needsPMREMUpdate = true
    const previous = this.target
    this.target = this.backTarget
    this.backTarget = previous
    this.capturing = false
    this.nextCaptureAt = now + refreshInterval
    this.nextSunCaptureAt = now + minimumRefreshInterval
    if (this.captureSunDirection) this.capturedSunDirection.copy(this.captureSunDirection).normalize()
    else this.capturedSunDirection.set(0, 0, 0)
    this.world.stage.refreshIndoorEnvironments()
  }

  getMap(node) {
    const entity = node.ctx?.entity
    if (!this.target || !entity?.isApp || entity === this.house || this.world.entities.get(this.house.data.id) !== this.house) return null
    this.inverse.copy(this.house.root.matrixWorld).invert()
    this.position.setFromMatrixPosition(entity.root.matrixWorld).applyMatrix4(this.inverse)
    return bounds.containsPoint(this.position) ? this.target.texture : null
  }

  reset() {
    const target = this.target
    this.target = null
    this.house = null
    this.capturing = false
    if (target) this.world.stage.refreshIndoorEnvironments()
    target?.dispose()
    this.backTarget?.dispose()
    this.backTarget = null
    this.camera = null
    this.capturedSunDirection.set(0, 0, 0)
  }

  dispose() {
    this.target?.dispose()
    this.backTarget?.dispose()
  }
}
