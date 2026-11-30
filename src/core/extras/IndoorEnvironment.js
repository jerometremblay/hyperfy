import { BufferGeometry, CubeCamera, Float32BufferAttribute, Group, HalfFloatType, LineBasicMaterial, LineSegments, Matrix4, Vector3 } from 'three'

export const houseName = 'Larch House — Wired Lighting Circuits'
// The boundaries run through the wall logs and roof/ceiling panels.
export const mainHalfWidth = 9
export const mainFront = -7.5
export const mainBack = 7.5
export const extensionHalfWidth = 3
export const extensionBack = 12.35
export const extensionCeiling = 5.98
export const roofHeight = x => 9.75 - Math.abs(x) * (3.8 / 9)
const eaveHeight = roofHeight(mainHalfWidth)
const refreshInterval = 60_000
const minimumRefreshInterval = 1_000
const sunMovementThreshold = Math.cos(0.5 * Math.PI / 180)

function containsIndoorPoint(point) {
  if (point.y < 0) return false
  if (point.z >= mainFront && point.z <= mainBack && Math.abs(point.x) <= mainHalfWidth) {
    return point.y <= roofHeight(point.x)
  }
  return point.z > mainBack && point.z <= extensionBack &&
    Math.abs(point.x) <= extensionHalfWidth && point.y <= extensionCeiling
}

function createBoundsHelper() {
  const points = []
  const line = (a, b) => points.push(...a, ...b)
  const outline = (z, rear) => {
    if (rear) {
      line([-9, 0, z], [-3, 0, z])
      line([3, 0, z], [9, 0, z])
    } else {
      line([-9, 0, z], [9, 0, z])
    }
    for (const side of [-1, 1]) {
      line([side * mainHalfWidth, 0, z], [side * mainHalfWidth, eaveHeight, z])
      line([side * mainHalfWidth, eaveHeight, z], [0, roofHeight(0), z])
    }
  }
  outline(mainFront, false)
  outline(mainBack, true)
  for (const side of [-1, 1]) {
    for (const y of [0, eaveHeight]) {
      line([side * mainHalfWidth, y, mainFront], [side * mainHalfWidth, y, mainBack])
    }
    for (const y of [0, extensionCeiling]) {
      line([side * extensionHalfWidth, y, mainBack], [side * extensionHalfWidth, y, extensionBack])
    }
    line([side * extensionHalfWidth, 0, extensionBack], [side * extensionHalfWidth, extensionCeiling, extensionBack])
  }
  line([0, roofHeight(0), mainFront], [0, roofHeight(0), mainBack])
  line([-extensionHalfWidth, 0, extensionBack], [extensionHalfWidth, 0, extensionBack])
  line([-extensionHalfWidth, extensionCeiling, extensionBack], [extensionHalfWidth, extensionCeiling, extensionBack])
  line([-extensionHalfWidth, extensionCeiling, mainBack], [extensionHalfWidth, extensionCeiling, mainBack])
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  const helper = new LineSegments(geometry, new LineBasicMaterial({
    color: 0x00ffff, depthTest: false, depthWrite: false, toneMapped: false,
  }))
  helper.name = 'indoor-environment-bounds'
  helper.renderOrder = 10000
  helper.frustumCulled = false
  return helper
}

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

    if (!this.boundsGroup) {
      this.boundsHelper = createBoundsHelper()
      this.boundsGroup = new Group()
      this.boundsGroup.matrixAutoUpdate = false
      this.boundsGroup.add(this.boundsHelper)
      this.world.stage.scene.add(this.boundsGroup)
    }
    this.boundsGroup.matrix.copy(this.house.root.matrixWorld)
    this.boundsGroup.updateMatrixWorld(true)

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
    const boundsVisible = this.boundsHelper.visible
    try {
      renderer.xr.enabled = false
      this.boundsHelper.visible = false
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
      this.boundsHelper.visible = boundsVisible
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
    return containsIndoorPoint(this.position) ? this.target.texture : null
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
    this.boundsGroup?.removeFromParent()
    this.boundsHelper?.geometry.dispose()
    this.boundsHelper?.material.dispose()
    this.boundsGroup = null
    this.boundsHelper = null
  }

  dispose() {
    this.target?.dispose()
    this.backTarget?.dispose()
    this.boundsGroup?.removeFromParent()
    this.boundsHelper?.geometry.dispose()
    this.boundsHelper?.material.dispose()
    this.boundsGroup = null
    this.boundsHelper = null
  }
}
