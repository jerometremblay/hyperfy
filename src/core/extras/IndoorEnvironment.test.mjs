import assert from 'node:assert/strict'
import test from 'node:test'
import { CubeTexture, Object3D, Vector3, WebGPUCoordinateSystem } from 'three'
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
    stage: { scene: {}, refreshes: 0, refreshIndoorEnvironments() { this.refreshes++ } },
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
    render(scene, camera) { this.renders.push({ target: this.target, face: this.face, camera, xr: this.xr.enabled }) },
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
  indoor.dispose()
})
