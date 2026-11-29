import { Node } from './Node'
import * as THREE from '../extras/three'

const emitterScale = new THREE.Vector3()
const constructionSettings = ['voxelSize', 'brickSize', 'velocityDivisor', 'smokeDivisor', 'scalarMacCormack', 'seed']

// The simulation is world-space, so only its emitter follows the Hyperfy node.
// Settings start from Fire Pro's fireplace preset, with a bounded voxel budget.
const fireplace = {
  brickSize: 16,
  voxelSize: 0.06,
  smokeDivisor: 2,
  grid: { maxVoxels: 1000000, ground: false },
  flame: { lifespan: 0.65, heatRate: 3, smokeRate: 0.15, expansionRate: 0.3, cooling: 0.62, brightness: 0.9, opacity: 1, temperature: 3200, sootGlow: 1 },
  smoke: { dissipation: 0.8, color: '#25292e', density: 1, scattering: 0.38, shadowDensity: 3.5 },
  motion: { buoyancy: 1.6, smokeWeight: 0.12, damping: 0.1, vorticity: 3.2 },
  lighting: { illuminateScene: false },
  rendering: { lightingDivisor: 4, filter: 'quadratic', raySteps: 96, halfResolution: true },
}

function copySettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('[fire] settings must be an object')
  const json = JSON.stringify(value)
  if (!json || json.length > 32768) throw new Error('[fire] settings exceed 32 KB')
  const result = JSON.parse(json)
  const budget = result.simulation?.grid?.maxVoxels
  if (budget !== undefined && (!Number.isFinite(budget) || budget < 4096 || budget > 8000000)) {
    throw new Error('[fire] maxVoxels must be between 4096 and 8000000')
  }
  return result
}

function hasRemovedSettings(previous, next) {
  for (const key of Object.keys(previous)) {
    if (!(key in next)) return true
    const oldValue = previous[key], newValue = next[key]
    if (oldValue && newValue && typeof oldValue === 'object' && typeof newValue === 'object' &&
        !Array.isArray(oldValue) && !Array.isArray(newValue) && hasRemovedSettings(oldValue, newValue)) return true
  }
  return false
}

function changedGroups(previous, next) {
  const patch = {}
  for (const key of Object.keys(next)) {
    if (JSON.stringify(previous[key]) !== JSON.stringify(next[key])) patch[key] = next[key]
  }
  return patch
}

export class Fire extends Node {
  constructor(data = {}) {
    super(data)
    this.name = 'fire'
    this._radius = 0.48
    this._onReady = null
    this._settings = {}
    this.generation = 0
    this.simulation = null
    this.emitter = null
    this.turbulence = null
    this.readyNotified = false
    this.onUpdate = delta => {
      if (!this.simulation) return
      this.simulation.update(delta)
      // Leave the fallback visible while the simulation fills its first voxels.
      if (!this.readyNotified && this.simulation.stats.simulationTime >= 0.25) {
        this.readyNotified = true
        if (this._onReady) Reflect.apply(this._onReady, undefined, [])
      }
    }
  }

  mount() {
    this.needsRebuild = false
    if (!this.ctx.world.network.isClient || !this.ctx.world.graphics?.isWebGPU) return
    this.load(++this.generation)
  }

  async load(generation) {
    let simulation
    try {
      const { FireSimulation } = await import('threejs-fire-pro')
      if (!this.mounted || generation !== this.generation) return
      const settings = this._settings
      const overrides = settings.simulation || {}
      const options = { ...fireplace, ...overrides }
      for (const group of ['grid', 'flame', 'smoke', 'motion', 'fuel', 'lighting', 'rendering']) {
        options[group] = { ...fireplace[group], ...overrides[group] }
      }
      simulation = new FireSimulation(options)
      const emitter = simulation.addFire({
        ...settings.emitter,
        shape: { type: 'sphere', radius: this._radius },
        emission: { flame: 1, heatRate: 3, smokeRate: 0, ...settings.emitter?.emission },
      })
      const turbulence = simulation.addForce({ strength: 0.6, scale: 4.8, ...settings.turbulence, type: 'turbulence' })
      await simulation.initialize(this.ctx.world.graphics.renderer)
      if (!this.mounted || generation !== this.generation) {
        simulation.dispose()
        return
      }
      this.simulation = simulation
      this.emitter = emitter
      this.turbulence = turbulence
      this.applyLiveSettings(settings, this._settings)
      this.updateEmitter()
      this.ctx.world.stage.scene.add(simulation)
      this.ctx.entity.on('update', this.onUpdate)
    } catch (error) {
      if (this.simulation === simulation) {
        this.ctx.entity.off('update', this.onUpdate)
        this.ctx.world.stage.scene.remove(simulation)
        this.simulation = null
        this.emitter = null
        this.turbulence = null
      }
      simulation?.dispose()
      if (this.mounted && generation === this.generation) console.error('[fire] initialization failed', error)
    }
  }

  applyLiveSettings(previous, next) {
    if (!this.simulation) return
    const simulation = changedGroups(previous.simulation || {}, next.simulation || {})
    for (const key of constructionSettings) delete simulation[key]
    if (Object.keys(simulation).length) this.simulation.configure(simulation)
    const emitter = changedGroups(previous.emitter || {}, next.emitter || {})
    if (Object.keys(emitter).length) this.emitter.configure(emitter)
    const turbulence = changedGroups(previous.turbulence || {}, next.turbulence || {})
    if (Object.keys(turbulence).length) this.turbulence.configure(turbulence)
  }

  updateEmitter() {
    if (!this.emitter) return
    this.matrixWorld.decompose(this.emitter.object.position, this.emitter.object.quaternion, emitterScale)
    this.emitter.configure({
      shape: { radius: Math.max(0.01, Math.min(16, this._radius * Math.max(...emitterScale.toArray().map(Math.abs)))) },
    })
    this.emitter.object.updateMatrixWorld(true)
  }

  commit(didMove) {
    if (this.needsRebuild) {
      this.unmount()
      this.mount()
      return
    }
    if (didMove) this.updateEmitter()
  }

  unmount() {
    this.generation++
    this.ctx.entity.off('update', this.onUpdate)
    if (this.simulation) {
      this.ctx.world.stage.scene.remove(this.simulation)
      this.simulation.dispose()
    }
    this.simulation = null
    this.emitter = null
    this.turbulence = null
    this.readyNotified = false
  }

  copy(source, recursive) {
    super.copy(source, recursive)
    this._radius = source._radius
    this._onReady = source._onReady
    this._settings = copySettings(source._settings)
    return this
  }

  getProxy() {
    if (!this.proxy) {
      const self = this
      const proxy = {
        get radius() { return self._radius },
        set radius(value) {
          if (typeof value !== 'number' || !Number.isFinite(value) || value < 0.01 || value > 16) {
            throw new Error('[fire] radius must be between 0.01 and 16 metres')
          }
          if (self._radius === value) return
          self._radius = value
          self.updateEmitter()
        },
        set settings(value) {
          const next = copySettings(value)
          const previous = self._settings
          self._settings = next
          const requiresRebuild = constructionSettings.some(key => previous.simulation?.[key] !== next.simulation?.[key]) ||
            hasRemovedSettings(previous, next)
          if (requiresRebuild && self.mounted) {
            self.needsRebuild = true
            self.setDirty()
          } else if (!self.needsRebuild) {
            self.applyLiveSettings(previous, next)
          }
        },
        get onReady() { return self._onReady },
        set onReady(value) {
          if (value != null && typeof value !== 'function') throw new Error('[fire] onReady must be a function or null')
          self._onReady = value
        },
      }
      this.proxy = Object.defineProperties(proxy, Object.getOwnPropertyDescriptors(super.getProxy()))
    }
    return this.proxy
  }
}
