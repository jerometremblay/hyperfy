import assert from 'node:assert/strict'
import test from 'node:test'
import { CubeTexture, Object3D, Scene, Vector3, WebGPUCoordinateSystem } from 'three'
import { IndoorEnvironment } from './IndoorEnvironment.js'

class Target {
  constructor() {
    this.texture = new CubeTexture()
    this.texture.mipmapsAutoUpdate = true
    this.disposed = false
  }
  dispose() { this.disposed = true }
}

function setup() {
  const house = { isApp: true, data: { id: 'house', blueprint: 'house' }, root: new Object3D() }
  house.root.add(new Object3D())
  house.root.updateMatrixWorld(true)
  const chair = { isApp: true, root: new Object3D() }
  chair.root.updateMatrixWorld(true)
  const items = new Map([['house', house]])
  const world = {
    network: { playerReady: true },
    loader: { loading: { pending: 0 } },
    blueprints: { get: () => ({ name: 'Larch House — Wired Lighting Circuits' }) },
    entities: { items, get: id => items.get(id) },
    settings: { dayNightCycle: true },
    environment: { solarDirection: new Vector3(0, 1, 0) },
    stage: { scene: new Scene(), refreshes: 0, refreshIndoorEnvironments() { this.refreshes++ } },
  }
  const renderer = {
    coordinateSystem: WebGPUCoordinateSystem,
    xr: { enabled: true },
    target: 'previous', face: 3, mip: 2,
    renders: [],
    getRenderTarget() { return this.target },
    getActiveCubeFace() { return this.face },
    getActiveMipmapLevel() { return this.mip },
    setRenderTarget(target, face, mip) { this.target = target; this.face = face; this.mip = mip },
    render(scene, camera) {
      this.renders.push({ target: this.target, face: this.face, camera, xr: this.xr.enabled, boundsVisible: scene.getObjectByName('indoor-environment-bounds')?.visible })
    },
  }
  return { world, renderer, house, chair, indoor: new IndoorEnvironment(world, Target) }
}

function captureFaces(indoor, renderer, now) {
  for (let i = 0; i < 6; i++) indoor.capture(renderer, now + i)
}

test('captures one face per frame and publishes only complete double-buffered maps', () => {
  const { indoor, renderer, world, chair } = setup()
  for (let i = 0; i < 5; i++) {
    indoor.capture(renderer, i)
    assert.equal(indoor.getMap({ ctx: { entity: chair } }), null)
    assert.equal(renderer.renders.length, i + 1)
  }
  indoor.capture(renderer, 5)
  const first = indoor.getMap({ ctx: { entity: chair } })
  assert.ok(first)
  assert.deepEqual(renderer.renders.map(render => render.face), [0, 1, 2, 3, 4, 5])
  assert.ok(renderer.renders.every(render => render.xr === false))
  assert.ok(renderer.renders.every(render => render.boundsVisible === false))
  assert.equal(indoor.boundsHelper.visible, true)
  assert.equal(renderer.target, 'previous')
  assert.equal(renderer.face, 3)
  assert.equal(renderer.mip, 2)
  assert.equal(renderer.xr.enabled, true)
  assert.equal(world.stage.refreshes, 1)
  assert.equal(first.pmremVersion, 1)

  indoor.capture(renderer, 59_999)
  assert.equal(renderer.renders.length, 6)
  for (let i = 0; i < 5; i++) {
    indoor.capture(renderer, 60_005 + i)
    assert.equal(indoor.getMap({ ctx: { entity: chair } }), first)
    assert.notEqual(renderer.renders.at(-1).target.texture, first)
  }
  indoor.capture(renderer, 60_010)
  const second = indoor.getMap({ ctx: { entity: chair } })
  assert.notEqual(second, first)
  assert.equal(world.stage.refreshes, 2)
  assert.equal(second.pmremVersion, 1)
  indoor.dispose()
})

test('large sun movement refreshes early and a removed house releases both textures', () => {
  const { indoor, renderer, world, chair } = setup()
  captureFaces(indoor, renderer, 0)
  const first = indoor.target
  world.environment.solarDirection.set(1, 0, 0)
  indoor.capture(renderer, 1004)
  assert.equal(renderer.renders.length, 6)
  indoor.capture(renderer, 1005)
  assert.equal(renderer.renders.length, 7)
  for (let i = 1; i < 6; i++) indoor.capture(renderer, 1005 + i)
  const second = indoor.target
  world.entities.items.clear()
  indoor.capture(renderer, 2000)
  assert.equal(indoor.getMap({ ctx: { entity: chair } }), null)
  assert.equal(first.disposed, true)
  assert.equal(second.disposed, true)
  assert.equal(world.stage.refreshes, 3)
})

test('a failed refresh keeps the last complete map and restores renderer state', () => {
  const { indoor, renderer, chair } = setup()
  captureFaces(indoor, renderer, 0)
  const first = indoor.getMap({ ctx: { entity: chair } })
  renderer.render = () => { throw new Error('render failed') }
  const warn = console.warn
  console.warn = () => {}
  try { indoor.capture(renderer, 60_005) } finally { console.warn = warn }
  assert.equal(indoor.getMap({ ctx: { entity: chair } }), first)
  assert.equal(renderer.target, 'previous')
  assert.equal(renderer.xr.enabled, true)
  assert.equal(indoor.failed, true)
  assert.equal(indoor.boundsHelper.visible, true)
  indoor.dispose()
})

test('draws the exact interior bounds in the transformed house and removes them with it', () => {
  const { indoor, renderer, house, world } = setup()
  house.root.position.set(10, 2, -4)
  house.root.rotation.y = 0.7
  house.root.scale.set(2, 1.5, 0.75)
  house.root.updateMatrixWorld(true)
  captureFaces(indoor, renderer, 0)
  const helper = indoor.boundsHelper
  const points = helper.geometry.getAttribute('position')
  const first = new Vector3().fromBufferAttribute(points, 0)
  assert.deepEqual(first.toArray(), [-9, 0, -7.5])
  assert.ok(helper.localToWorld(first.clone()).distanceTo(
    first.clone().applyMatrix4(house.root.matrixWorld)
  ) < 1e-9)
  assert.ok(Array.from(points.array).includes(Math.fround(12.35)))
  house.root.position.x += 5
  house.root.updateMatrixWorld(true)
  indoor.capture(renderer, 10)
  assert.ok(helper.localToWorld(first.clone()).distanceTo(
    first.clone().applyMatrix4(house.root.matrixWorld)
  ) < 1e-9)
  world.entities.items.clear()
  indoor.capture(renderer, 20)
  assert.equal(world.stage.scene.getObjectByName('indoor-environment-bounds'), undefined)
})

test('covers the main roof and rear extension without including the space outside', () => {
  const { indoor, renderer, chair } = setup()
  captureFaces(indoor, renderer, 0)
  const isInside = (x, y, z) => {
    chair.root.position.set(x, y, z)
    chair.root.updateMatrixWorld(true)
    return !!indoor.getMap({ ctx: { entity: chair } })
  }
  for (const point of [
    [8.99, 0.12, 0], [-9, 5.9, -7.5], [0, 9.74, 0],
    [3, 5.98, 12.35], [-3, 0, 8], [0, 3.3, 10],
  ]) assert.equal(isInside(...point), true, `inside ${point}`)
  for (const point of [
    [9.01, 1, 0], [0, 1, -7.51], [0, 9.76, 0],
    [8, 7, 0], [3.01, 1, 10], [0, 5.99, 10], [0, 1, 12.36], [0, -0.01, 0],
  ]) assert.equal(isInside(...point), false, `outside ${point}`)
  indoor.dispose()
})
