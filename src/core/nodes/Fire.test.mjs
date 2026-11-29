import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { EventEmitter } from 'node:events'

const bundle = await build({
  entryPoints: [new URL('./Fire.js', import.meta.url).pathname],
  bundle: true, format: 'esm', platform: 'node', write: false,
  plugins: [{
    name: 'mock-fire-pro',
    setup(build) {
      build.onResolve({ filter: /^threejs-fire-pro$/ }, () => ({ path: 'fire-pro', namespace: 'fire-test' }))
      build.onLoad({ filter: /.*/, namespace: 'fire-test' }, () => ({ contents: `
        import { Object3D } from 'three'
        export class FireSimulation extends Object3D {
          constructor(options) { super(); this.options = options; this.stats = { simulationTime: 0 }; globalThis.testFireSimulation = this }
          addFire(options) { this.source = { options, object: new Object3D(), configure(patch) { this.patch = patch } }; return this.source }
          addForce(options) { this.force = { options, configure(patch) { this.patch = patch } }; return this.force }
          configure(patch) { this.patch = patch }
          async initialize() { if (globalThis.testFireWait) await globalThis.testFireWait; if (globalThis.testFireFail) throw new Error('GPU unavailable') }
          update(delta) { this.delta = delta; this.stats.simulationTime += delta }
          dispose() { this.disposed = true }
        }
      `, resolveDir: process.cwd() }))
    },
  }],
})
const { Fire } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`)

function fixture(webgpu = true) {
  const entity = new EventEmitter()
  const scene = { items: new Set(), add(item) { this.items.add(item) }, remove(item) { this.items.delete(item) } }
  const world = { network: { isClient: true }, graphics: { isWebGPU: webgpu, renderer: {} }, stage: { scene, dirtyNodes: new Set() } }
  const node = new Fire()
  node.ctx = { world, entity }
  node.mounted = true
  return { entity, scene, node }
}

test('WebGL leaves the fallback untouched', () => {
  const { node, entity, scene } = fixture(false)
  let ready = false
  node.getProxy().onReady = () => { ready = true }
  node.mount()
  assert.equal(ready, false)
  assert.equal(entity.listenerCount('update'), 0)
  assert.equal(scene.items.size, 0)
})

test('fire follows world transforms, updates, and releases resources', async () => {
  const { node, entity, scene } = fixture()
  let ready = false
  let callbackReceiver = 'not called'
  const proxy = node.getProxy()
  proxy.radius = 0.3
  proxy.onReady = function () { ready = true; callbackReceiver = this }
  node.matrixWorld.makeTranslation(4, 5, 6)
  await node.load(++node.generation)
  const sim = node.simulation
  assert.equal(ready, false)
  assert.equal(sim.source.options.shape.radius, 0.3)
  assert.deepEqual(sim.source.object.position.toArray(), [4, 5, 6])
  node.matrixWorld.makeTranslation(7, 8, 9)
  node.commit(true)
  assert.deepEqual(sim.source.object.position.toArray(), [7, 8, 9])
  proxy.radius = 0.4
  assert.deepEqual(sim.source.patch, { shape: { radius: 0.4 } })
  entity.emit('update', 0.1)
  assert.equal(sim.delta, 0.1)
  assert.equal(ready, false)
  entity.emit('update', 0.15)
  assert.equal(ready, true)
  assert.equal(callbackReceiver, undefined)
  node.unmount()
  assert.equal(entity.listenerCount('update'), 0)
  assert.equal(scene.items.size, 0)
  assert.equal(sim.disposed, true)
})

test('unmount during initialization disposes the late simulation', async () => {
  const { node, entity, scene } = fixture()
  let release
  globalThis.testFireWait = new Promise(resolve => { release = resolve })
  const loading = node.load(++node.generation)
  await new Promise(resolve => setTimeout(resolve, 10))
  const sim = globalThis.testFireSimulation
  node.unmount()
  release()
  await loading
  delete globalThis.testFireWait
  assert.equal(sim.disposed, true)
  assert.equal(entity.listenerCount('update'), 0)
  assert.equal(scene.items.size, 0)
})

test('settings reach Fire Pro and rebuilding disposes the previous simulation', async () => {
  const { node, entity, scene } = fixture()
  const settings = {
    simulation: { voxelSize: 0.1, grid: { maxVoxels: 500000 }, flame: { brightness: 2 } },
    emitter: { emission: { heatRate: 7 }, velocity: { direction: [1, 0, 0], speed: 3 } },
    turbulence: { strength: 4, scale: 3 },
  }
  node.getProxy().settings = settings
  node.needsRebuild = false
  settings.simulation.flame.brightness = 9
  await node.load(++node.generation)
  const original = node.simulation
  assert.equal(original.options.voxelSize, 0.1)
  assert.equal(original.options.grid.maxVoxels, 500000)
  assert.equal(original.options.flame.brightness, 2)
  assert.equal(original.source.options.emission.heatRate, 7)
  assert.equal(original.source.options.velocity.speed, 3)
  assert.equal(original.force.options.strength, 4)
  node.matrixWorld.makeScale(2, 2, 2)
  node.commit(true)
  assert.equal(original.source.patch.shape.radius, 0.96)
  node.getProxy().settings = { simulation: { voxelSize: 0.2 } }
  node.commit(false)
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(original.disposed, true)
  assert.equal(node.simulation.options.voxelSize, 0.2)
  assert.equal(entity.listenerCount('update'), 1)
  assert.equal(scene.items.size, 1)
  node.unmount()
})

test('mutable settings configure the running simulation and handles without rebuilding', async () => {
  const { node, entity, scene } = fixture()
  const proxy = node.getProxy()
  const settings = {
    simulation: { voxelSize: 0.1, flame: { brightness: 1 } },
    emitter: { active: true, velocity: null },
    turbulence: { strength: 2 },
  }
  proxy.settings = settings
  node.needsRebuild = false
  await node.load(++node.generation)
  const sim = node.simulation
  proxy.settings = {
    simulation: { voxelSize: 0.1, flame: { brightness: 3 } },
    emitter: { active: false, velocity: { direction: [1, 0, 0], speed: 2 } },
    turbulence: { strength: 4 },
  }
  node.commit(false)
  assert.equal(node.simulation, sim)
  assert.equal(sim.disposed, undefined)
  assert.deepEqual(sim.patch, { flame: { brightness: 3 } })
  assert.deepEqual(sim.source.patch, { active: false, velocity: { direction: [1, 0, 0], speed: 2 } })
  assert.deepEqual(sim.force.patch, { strength: 4 })
  assert.equal(entity.listenerCount('update'), 1)
  assert.equal(scene.items.size, 1)
  node.unmount()
})

test('live edits made during initialization reach the simulation when it becomes ready', async () => {
  const { node } = fixture()
  const proxy = node.getProxy()
  proxy.settings = { simulation: { flame: { brightness: 1 } }, turbulence: { strength: 1 } }
  node.needsRebuild = false
  let release
  globalThis.testFireWait = new Promise(resolve => { release = resolve })
  const loading = node.load(++node.generation)
  await new Promise(resolve => setTimeout(resolve, 10))
  proxy.settings = { simulation: { flame: { brightness: 4 } }, turbulence: { strength: 3 } }
  release()
  await loading
  delete globalThis.testFireWait
  assert.deepEqual(node.simulation.patch, { flame: { brightness: 4 } })
  assert.deepEqual(node.turbulence.patch, { strength: 3 })
  node.unmount()
})

test('rejects oversized voxel budgets', () => {
  const { node } = fixture()
  assert.throws(() => { node.getProxy().settings = { simulation: { grid: { maxVoxels: 8000001 } } } }, /maxVoxels/)
})
