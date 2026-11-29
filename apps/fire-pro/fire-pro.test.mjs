import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { FireSimulation } from 'threejs-fire-pro'

const script = await readFile(new URL('./script.js', import.meta.url), 'utf8')
function run(values = {}, isClient = true, isWebGPU = false) {
  const props = { ...values }
  const created = []
  const added = new Set()
  const listeners = {}
  const appListeners = {}
  let fields
  const app = {
    configure(f) { fields = f; for (const item of f) if (item.key && props[item.key] === undefined) props[item.key] = item.initial },
    create(type, options) {
      const position = { values: options.position, set(...values) { this.values = values } }
      const node = { nodeType: type, ...options, position }
      created.push(node)
      return node
    },
    add(node) { added.add(node) }, remove(node) { added.delete(node) },
    on(name, callback) { appListeners[name] = callback },
    off(name) { delete appListeners[name] },
  }
  const world = { isClient, isWebGPU, isBuilding: false, on(name, callback) { listeners[name] = callback } }
  vm.runInNewContext(script, { app, props, world, console })
  return { props, fields, created, added, listeners, appListeners }
}

test('the standalone app exposes valid Fire Pro defaults', () => {
  const { fields, created } = run()
  assert.ok(fields.filter(f => f.key).length >= 50)
  const fire = created.find(n => n.nodeType === 'fire')
  assert.ok(fire)
  const simulation = new FireSimulation(fire.settings.simulation)
  const emitter = simulation.addFire({ ...fire.settings.emitter, shape: { type: 'sphere', radius: fire.radius } })
  simulation.addForce({ ...fire.settings.turbulence, type: 'turbulence' })
  assert.equal(simulation.getOptions().voxelSize, 0.06)
  assert.equal(emitter.getOptions().shape.radius, 0.4)
  simulation.dispose()
})

test('WebGPU skips the old flame placeholder while WebGL keeps its fallback', () => {
  const gpu = run({}, true, true)
  const gl = run()
  const flames = result => result.created.filter(node => node.nodeType === 'prim' && node.type === 'sphere')
  assert.equal(flames(gpu).length, 0)
  assert.equal(gpu.appListeners.update, undefined)
  assert.equal(flames(gl).length, 9)
  assert.equal(typeof gl.appListeners.update, 'function')
})

test('edited controls reach the simulation and fallback settings', () => {
  const { created } = run({ voxelSize: 0.1, flameColor: '#ff0000', radius: 0.7, velocitySpeed: 2,
    velocityX: 1, velocityY: 0, fuelEnabled: true, sourceFuel: 2, showLogs: false, lightEnabled: false })
  const fire = created.find(n => n.nodeType === 'fire')
  const simulation = new FireSimulation(fire.settings.simulation)
  const emitter = simulation.addFire({ ...fire.settings.emitter, shape: { type: 'sphere', radius: fire.radius } })
  assert.equal(simulation.getOptions().voxelSize, 0.1)
  assert.equal(simulation.getOptions().flame.color, '#ff0000')
  assert.equal(simulation.getOptions().fuel.enabled, true)
  assert.equal(emitter.getOptions().emission.fuelRate, 2)
  assert.equal(emitter.getOptions().velocity.speed, 2)
  assert.ok(created.filter(n => n.nodeType === 'light' || n.nodeType === 'prim' && n.type === 'cylinder').every(n => n.active === false))
  simulation.dispose()
})

test('live fields update the existing fire, logs, light, selection and fallback', () => {
  const { props, fields, created, appListeners } = run()
  const restart = Array.from(fields.filter(f => f.key && !f.live), f => f.key)
  assert.deepEqual(restart, ['voxelSize', 'brickSize', 'velocityDivisor', 'smokeDivisor', 'scalarMacCormack', 'seed'])
  const fire = created.find(n => n.nodeType === 'fire')
  const light = created.find(n => n.nodeType === 'light')
  const selection = created.find(n => n.nodeType === 'prim' && n.opacity === 0)
  const fallback = created.filter(n => n.nodeType === 'prim' && n.type === 'sphere')
  const logs = created.filter(n => n.nodeType === 'prim' && n.type === 'cylinder')
  appListeners.props({ ...props, radius: 0.7, height: 0.8, sourceX: 0.2, brightness: 2,
    emitting: false, turbulenceStrength: 4, showLogs: false, lightEnabled: false,
    lightIntensity: 30, lightX: 1 })
  assert.equal(created.find(n => n.nodeType === 'fire'), fire)
  assert.equal(fire.radius, 0.7)
  assert.deepEqual(fire.position.values, [0.2, 0.8, 0])
  assert.equal(fire.settings.simulation.flame.brightness, 2)
  assert.equal(fire.settings.emitter.active, false)
  assert.equal(fire.settings.turbulence.strength, 4)
  assert.equal(light.active, false)
  assert.equal(light.intensity, 30)
  assert.deepEqual(light.position.values, [1, 0.54, -0.18])
  assert.equal(selection.position.values[0], 0.2)
  assert.ok(logs.every(n => !n.active))
  assert.ok(fallback.every(n => !n.active))
})

test('every live field produces options accepted by Fire Pro', () => {
  const { props, fields, created, appListeners } = run()
  const fire = created.find(n => n.nodeType === 'fire')
  const simulation = new FireSimulation(fire.settings.simulation)
  const emitter = simulation.addFire({ ...fire.settings.emitter, shape: { type: 'sphere', radius: fire.radius } })
  const force = simulation.addForce({ ...fire.settings.turbulence, type: 'turbulence' })
  let current = { ...props }
  for (const field of fields.filter(f => f.key && f.live)) {
    let value
    if (field.type === 'range') value = Math.min(field.max, current[field.key] + field.step)
    else if (field.type === 'toggle') value = !current[field.key]
    else if (field.type === 'color') value = '#123456'
    else if (field.type === 'switch') value = field.options.find(option => option.value !== current[field.key]).value
    current = { ...current, [field.key]: value }
    appListeners.props(current)
    const { voxelSize, brickSize, velocityDivisor, smokeDivisor, scalarMacCormack, seed, ...mutable } =
      fire.settings.simulation
    assert.doesNotThrow(() => {
      simulation.configure(mutable)
      emitter.configure(fire.settings.emitter)
      force.configure(fire.settings.turbulence)
    }, field.key)
  }
  simulation.dispose()
})

test('the invisible selection target exists only in build mode', () => {
  const { created, added, listeners } = run({ showLogs: false })
  const selection = created.find(n => n.nodeType === 'prim' && n.opacity === 0)
  assert.ok(selection)
  assert.equal(added.has(selection), false)
  listeners['build-mode'](true)
  assert.equal(added.has(selection), true)
  listeners['build-mode'](false)
  assert.equal(added.has(selection), false)
})

test('server declares controls without running an animation or simulation', () => {
  const { fields, created } = run({}, false)
  assert.ok(fields.length > 50)
  assert.equal(created.length, 0)
})
