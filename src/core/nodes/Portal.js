import * as THREE from '../extras/three'
import { Node } from './Node'
import { portalFields } from '../extras/portalFields'
import { checkPortalDestination } from '../extras/portalDestination'
import { getPortalArrival, parsePortalPose } from '../extras/portalArrival'
import { hashFile } from '../utils-client'
import { getPortalTransform, isPortalMoving, supportsPortalTraversal } from '../extras/portalTraversal'

function createView() {
  return {
    camera: new THREE.PerspectiveCamera(),
    textureMatrix: new THREE.Matrix4(),
    target: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }),
    lastRender: -Infinity,
    disposed: false,
  }
}

/** A doorway with native travel and per-eye destination previews. */
export class Portal extends Node {
  constructor(data = {}) {
    super(data)
    this.name = 'portal'
    this.portalId = data.portalId || ''
    this.target = data.target || ''
    this.url = data.url || ''
    this.appConfig = data.appConfig ?? false
    this.previousPosition = new THREE.Vector3()
    this.hasPreviousPosition = false
    // A restored player must leave the doorway before it can trigger travel.
    this.inside = true
    this.destinationError = ''
    this.nextDestinationCheck = 0
    this.destinationFailures = 0
    this.width = data.width ?? 1.6
    this.height = data.height ?? 2.4
    this.resolution = data.resolution ?? 256
    this.updateRate = data.updateRate ?? 15
    this.doubleside = data.doubleside ?? false
    this.previewFront = data.previewFront ?? true
    this.previewBack = data.previewBack ?? true
  }

  mount() {
    this.needsRebuild = false
    const world = this.ctx.world
    if (!this.portalId) {
      const props = this.appConfig ? this.ctx.entity?.blueprint?.props : null
      this.portalId = props?.portalId || this.ctx.entity?.data.id || this.id
    }
    if (this.appConfig && this.ctx.entity) {
      const entity = this.ctx.entity
      const props = entity.blueprint.props
      this.url = props.destination || ''
      this.target = props.destinationPortalId || ''
      this.doubleside = props.doubleside === true || props.doubleside === 'true'
      this.resolution = props.resolution === 'max' ? 'max' : Number(props.resolution ?? 256)
      this.updateRate = Number(props.updateRate ?? 15)
    }
    if (!world.graphics || world.isPreview) return
    if (this.appConfig && this.ctx.entity) {
      this.ctx.entity.fields = portalFields(this.portalId, () => this.refreshArrivalPreview())
      this.ctx.entity.onFields?.(this.ctx.entity.fields)
    }
    world.setHot(this, true)
    const geometry = new THREE.PlaneGeometry(this.width, this.height)
    this.view = createView()
    this.views = new Map()
    const material = world.graphics.isWebGPU
      ? world.graphics.createWebGPUPortalMaterial(this)
      : new THREE.ShaderMaterial({
          side: THREE.DoubleSide,
          uniforms: {
            preview: { value: this.view.target.texture },
            textureMatrix: { value: this.view.textureMatrix },
            linked: { value: false },
            fallback: { value: new THREE.Color('#000000') },
            doubleside: { value: this.doubleside },
            previewFront: { value: this.previewFront },
            previewBack: { value: this.previewBack },
            status: { value: null },
            showStatus: { value: false },
            inactive: { value: new THREE.Color('#d3d3d3') },
          },
          vertexShader: `
        uniform mat4 textureMatrix;
        varying vec4 portalUV;
        varying vec2 surfaceUV;
        #include <clipping_planes_pars_vertex>
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          surfaceUV = uv;
          portalUV = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }
      `,
          fragmentShader: `
        uniform sampler2D preview;
        uniform bool linked;
        uniform vec3 fallback;
        uniform bool doubleside;
        uniform bool previewFront;
        uniform bool previewBack;
        uniform vec3 inactive;
        uniform sampler2D status;
        uniform bool showStatus;
        varying vec2 surfaceUV;
        varying vec4 portalUV;
        #include <clipping_planes_pars_fragment>
        void main() {
          #include <clipping_planes_fragment>
          if (!doubleside && !gl_FrontFacing) {
            gl_FragColor = vec4(inactive, 1.0);
          } else if (gl_FrontFacing ? !previewFront : !previewBack) {
            gl_FragColor = vec4(fallback, 1.0);
          } else if (showStatus) {
            vec2 statusUV = vec2(gl_FrontFacing ? surfaceUV.x : 1.0 - surfaceUV.x, surfaceUV.y);
            gl_FragColor = texture2D(status, statusUV);
          } else {
            gl_FragColor = linked ? vec4(texture2DProj(preview, portalUV).rgb, 1.0)
                                 : vec4(fallback, 1.0);
          }
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
        })
    this.mesh = new THREE.Mesh(geometry, material)
    this.mesh.matrixAutoUpdate = false
    this.mesh.matrixWorldAutoUpdate = false
    this.mesh.matrixWorld.copy(this.matrixWorld)
    if (!world.graphics.isWebGPU) {
      this.mesh.onBeforeRender = (_renderer, _scene, camera) => world.graphics.renderPortal(this, camera)
    }
    world.stage.scene.add(this.mesh)
    world.graphics.portals.add(this)
    this.sItem = {
      matrix: this.matrixWorld,
      geometry,
      material,
      getEntity: () => this.ctx.entity,
      node: this,
    }
    world.stage.octree.insert(this.sItem)
  }

  getView(eye) {
    if (!this.views.has(eye)) this.views.set(eye, this.views.size ? createView() : this.view)
    return this.views.get(eye)
  }

  commit(didMove) {
    if (didMove) {
      this.ctx.world.physics?.portalCollisions?.clear()
      this.hasPreviousPosition = false
      this.inside = true
    }
    if (this.needsRebuild) {
      this.unmount()
      this.mount()
    } else if (didMove && this.mesh) {
      this.mesh.matrixWorld.copy(this.matrixWorld)
      this.ctx.world.stage.octree.move(this.sItem)
    }
  }

  unmount() {
    this.ctx.world.physics?.portalCollisions?.clear()
    this.cancelDestinationCheck()
    this.statusTexture?.dispose()
    this.statusTexture = null
    this.statusMessage = null
    if (!this.mesh) return
    const world = this.ctx.world
    world.setHot(this, false)
    this.hasPreviousPosition = false
    this.inside = true
    world.graphics.portals.delete(this)
    world.stage.scene.remove(this.mesh)
    world.stage.octree.remove(this.sItem)
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
    for (const view of new Set([this.view, ...this.views.values()])) {
      view.target.dispose()
      view.disposed = true
      if (!view.sparkUpdating) view.spark?.dispose()
    }
    this.views.clear()
    this.mesh = null
    this.view = null
    this.sItem = null
  }

  copy(source, recursive) {
    super.copy(source, recursive)
    this.portalId = source.portalId
    this.target = source.target
    this.url = source.url
    this.appConfig = source.appConfig
    this.width = source.width
    this.height = source.height
    this.resolution = source.resolution
    this.updateRate = source.updateRate
    this.doubleside = source.doubleside
    this.previewFront = source.previewFront
    this.previewBack = source.previewBack
    return this
  }

  get portalId() {
    return this._portalId
  }
  set portalId(value) {
    if (typeof value !== 'string') throw new Error('[portal] portalId must be a string')
    this._portalId = value
  }

  get target() {
    return this._target
  }
  set target(value) {
    if (typeof value !== 'string') throw new Error('[portal] target must be a string')
    if (this._target === value) return
    this._target = value
    this.cancelDestinationCheck()
  }

  get url() {
    return this._url
  }
  set url(value) {
    if (typeof value !== 'string') throw new Error('[portal] url must be a string')
    const url = value.trim()
    if (url && !['http:', 'https:'].includes(new URL(url).protocol))
      throw new Error('[portal] url must be an HTTP(S) URL')
    if (this._url === url) return
    this._url = url
    this.cancelDestinationCheck()
  }

  cancelDestinationCheck() {
    this.destinationController?.abort()
    this.destinationController = null
    this.destinationCheck = null
    this.nextDestinationCheck = 0
    this.destinationFailures = 0
    this.destinationError = ''
  }

  setStatus(message) {
    if (!this.mesh || this.statusMessage === message) return
    this.statusMessage = message
    this.mesh.material.uniforms.showStatus.value = !!message
    if (!message || typeof document === 'undefined') return
    if (!this.statusTexture) {
      const canvas = document.createElement('canvas')
      canvas.width = 512
      canvas.height = 768
      this.statusTexture = new THREE.CanvasTexture(canvas)
      this.statusTexture.colorSpace = THREE.SRGBColorSpace
      this.mesh.material.uniforms.status.value = this.statusTexture
    }
    const canvas = this.statusTexture.image
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#332329'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 32px sans-serif'
    ctx.fillText(message === 'Checking destination…' ? 'Please wait' : 'Destination unavailable', 256, 320)
    ctx.font = '26px sans-serif'
    const words = message.split(' ')
    let line = ''
    let y = 380
    for (const word of words) {
      const next = line ? `${line} ${word}` : word
      if (ctx.measureText(next).width > 440 && line) {
        ctx.fillText(line, 256, y)
        y += 36
        line = word
      } else line = next
    }
    ctx.fillText(line, 256, y)
    this.statusTexture.needsUpdate = true
  }

  checkRemoteDestination(force = false) {
    if (this.destinationCheck && !force) return this.destinationCheck
    if (force) this.destinationController?.abort()
    const controller = new AbortController()
    this.destinationController = controller
    this.setStatus('Checking destination…')
    const timeout = setTimeout(() => controller.abort(), 5000)
    this.destinationCheck = checkPortalDestination(this.url, this.target, globalThis.fetch, controller.signal)
      .then(error => {
        if (this.destinationController !== controller || !this.mesh) return false
        this.destinationError = error
        const unavailable =
          error === 'Remote destination timed out' ||
          error === 'Remote world unreachable' ||
          error?.startsWith('Remote world unavailable')
        if (unavailable) {
          this.destinationFailures++
          const delay = Math.min(30000 * 2 ** (this.destinationFailures - 1), 300000)
          this.nextDestinationCheck = performance.now() + delay
        } else {
          this.destinationFailures = 0
          this.nextDestinationCheck = performance.now() + 30000
        }
        this.setStatus(error)
        return !error
      })
      .finally(() => {
        clearTimeout(timeout)
        if (this.destinationController === controller) {
          this.destinationController = null
          this.destinationCheck = null
        }
      })
    return this.destinationCheck
  }

  refreshDestinationStatus() {
    if (this.url) {
      if (this.ctx.world.portalPreviews?.get(this)?.world.network.frozen) {
        this.destinationError = ''
        this.setStatus('')
        return
      }
      if (performance.now() >= this.nextDestinationCheck) this.checkRemoteDestination()
    } else {
      const destination =
        this.getTraversalReturn() ||
        [...this.ctx.world.graphics.portals].find(
          portal => portal !== this && portal.portalId === this.target && !portal.ctx.entity?.data.mover
        )
      this.setStatus(destination ? '' : this.target ? 'Destination portal not found' : 'No destination configured')
    }
  }

  getTraversalReturn() {
    const crossing = this.ctx.world.entities.player?.portalTraversal
    const copy = this.ctx.world.graphics.portalAvatars?.copies.get(this.ctx.world.entities.player)
    const source = crossing?.destination === this ? crossing.source : copy?.destination === this ? copy.source : null
    if (!source?.mesh || isPortalMoving(source)) return null
    return source
  }

  update() {
    const world = this.ctx.world
    this.refreshDestinationStatus()
    const player = world.entities.player
    const moving = this.ctx.entity ? !!this.ctx.entity.data.mover : this.ctx.moving
    if (moving) {
      this.hasPreviousPosition = false
      this.inside = true
      return
    }
    if (!player?.controller?.controller) return
    const methods = world.apps.worldMethods
    if (methods.getQueryParam(this.ctx.entity, 'portalId') === this.portalId) {
      const pose = parsePortalPose(methods.getQueryParam(this.ctx.entity, 'portalPose'))
      this.arrive(player, pose?.position, pose?.direction)
      methods.setQueryParam(this.ctx.entity, 'portalId', null)
      methods.setQueryParam(this.ctx.entity, 'portalPose', null)
      return
    }
    if (this.updateTraversal(player)) return
    const inverse = new THREE.Matrix4().copy(this.matrixWorld).invert()
    const position = player.base.position.clone().applyMatrix4(inverse)
    let entryPosition = position
    const inVolume =
      Math.abs(position.x) <= this.width / 2 &&
      Math.abs(position.y) <= this.height / 2 + 0.1 &&
      Math.abs(position.z) <= 0.3
    let entered = inVolume
    // Catch a fast step crossing the aperture even if both samples miss its volume.
    if (this.hasPreviousPosition && this.previousPosition.z * position.z < 0) {
      const fraction = this.previousPosition.z / (this.previousPosition.z - position.z)
      const crossing = this.previousPosition.clone().lerp(position, fraction)
      if (Math.abs(crossing.x) <= this.width / 2 && Math.abs(crossing.y) <= this.height / 2 + 0.1) {
        entered = true
        entryPosition = crossing
        entryPosition.z = this.previousPosition.z
      }
    }
    if (entered && !this.inside && (this.doubleside || entryPosition.z >= 0)) {
      this.travel(player, entryPosition, inverse)
      // Local travel can teleport during this update; retain the arrival position.
      position.copy(player.base.position).applyMatrix4(inverse)
    }
    this.inside = inVolume
    this.previousPosition.copy(position)
    this.hasPreviousPosition = true
  }

  updateTraversal(player) {
    if (this.url || isPortalMoving(this)) return false
    const world = this.ctx.world
    const inverse = new THREE.Matrix4().copy(this.matrixWorld).invert()
    const position = player.base.position.clone().applyMatrix4(inverse)
    const destination =
      !this.url &&
      (this.getTraversalReturn() ||
        [...world.graphics.portals].find(
          portal => portal !== this && portal.portalId === this.target && !isPortalMoving(portal)
        ))
    if (destination && player.crossPortal && supportsPortalTraversal(this, destination)) {
      // Unlike remote travel, touching the doorway is not a crossing. Sample
      // the actual feet-plane intersection, retaining the entire frame's motion.
      if (
        this.hasPreviousPosition &&
        this.previousPosition.z * position.z < 0 &&
        (this.doubleside || this.previousPosition.z > 0)
      ) {
        const fraction = this.previousPosition.z / (this.previousPosition.z - position.z)
        const crossing = this.previousPosition.clone().lerp(position, fraction)
        if (Math.abs(crossing.x) <= this.width / 2 && Math.abs(crossing.y) <= this.height / 2 + 0.1) {
          player.crossPortal(getPortalTransform(this, destination))
          player.portalTraversal = { source: this, destination }
          for (const portal of world.graphics.portals) {
            portal.hasPreviousPosition = false
            portal.inside = true
          }
          // Seed the exit immediately so backing out works without a cooldown.
          destination.previousPosition.copy(player.base.position).applyMatrix4(destination.matrixWorld.clone().invert())
          destination.hasPreviousPosition = true
          return true
        }
      }
      // Retain the approach side while standing exactly on the plane.
      if (position.z !== 0) {
        this.previousPosition.copy(position)
        this.hasPreviousPosition = true
      } else {
        this.previousPosition.x = position.x
        this.previousPosition.y = position.y
      }
      return true
    }
    return false
  }

  travel(player, position, inverse) {
    if (!this.doubleside && position.z < 0) return
    const world = this.ctx.world
    const direction = new THREE.Vector3(0, 0, -1)
      .applyQuaternion(world.camera.getWorldQuaternion(new THREE.Quaternion()))
      .transformDirection(inverse)
    if (this.url) {
      if (this.pendingTravel) return
      const url = this.url
      const target = this.target
      const pose = JSON.stringify([...position.toArray(), ...direction.toArray()])
      this.pendingTravel = this.checkRemoteDestination(true)
        .then(available => {
          if (!available || !this.mesh || this.url !== url || this.target !== target || this.ctx.entity?.data.mover)
            return
          const destination = new URL(url)
          if (target) {
            destination.searchParams.set('portalId', target)
            destination.searchParams.set('portalPose', pose)
          }
          world.apps.worldMethods.open(this.ctx.entity, destination.href, false)
        })
        .finally(() => {
          this.pendingTravel = null
        })
      return this.pendingTravel
    }
    if (!this.target || this.target === this.portalId) return
    const destination = [...world.graphics.portals].find(
      portal => portal !== this && portal.portalId === this.target && !portal.ctx.entity?.data.mover
    )
    if (!destination) {
      this.setStatus('Destination portal not found')
      return
    }
    destination.arrive(player, position, direction)
  }

  arrive(player, sourcePosition, sourceDirection) {
    player.teleport(getPortalArrival(this, sourcePosition, sourceDirection))
    // A teleport is not movement through any of the intervening doorways.
    for (const portal of this.ctx.world.graphics.portals) {
      portal.inside = true
      portal.hasPreviousPosition = false
    }
  }

  async refreshArrivalPreview() {
    const world = this.ctx.world
    const entity = this.ctx.entity
    if (this.savingArrivalPreview || !this.mounted || entity?.data.mover || !world.entities.player?.isBuilder()) return
    this.savingArrivalPreview = true
    try {
      world.emit('toast', 'Saving arrival preview…')
      const blob = await world.graphics.capturePortalArrival(this)
      const file = new File([blob], 'arrival-preview.jpg', { type: 'image/jpeg' })
      const hash = await hashFile(file)
      const url = `asset://${hash}.jpg`
      await world.network.upload(file)
      if (!this.mounted || entity.data.mover) return
      const blueprint = world.blueprints.get(entity.blueprint.id)
      const props = { ...blueprint.props, [`arrivalImage_${this.portalId}`]: { type: 'image', name: file.name, url } }
      const change = { id: blueprint.id, version: blueprint.version + 1, props }
      world.loader.insert('image', url, file)
      world.blueprints.modify(change)
      world.network.send('blueprintModified', change)
      world.emit('toast', 'Arrival preview saved')
    } catch (error) {
      console.error('Could not save arrival preview', error)
      world.emit('toast', 'Could not save arrival preview')
    } finally {
      this.savingArrivalPreview = false
    }
  }

  get width() {
    return this._width
  }
  set width(value) {
    if (!Number.isFinite(value) || value <= 0) throw new Error('[portal] width must be positive')
    if (this._width === value) return
    this._width = value
    this.needsRebuild = true
    this.setDirty()
  }

  get height() {
    return this._height
  }
  set height(value) {
    if (!Number.isFinite(value) || value <= 0) throw new Error('[portal] height must be positive')
    if (this._height === value) return
    this._height = value
    this.needsRebuild = true
    this.setDirty()
  }

  get doubleside() {
    return this._doubleside
  }
  set doubleside(value) {
    if (typeof value !== 'boolean') throw new Error('[portal] doubleside must be a boolean')
    if (this._doubleside === value) return
    this._doubleside = value
    if (this.mesh) {
      this.mesh.material.uniforms.doubleside.value = value
    }
  }

  get resolution() {
    return this._resolution
  }
  set resolution(value) {
    if (![256, 512, 1024, 'max'].includes(value)) throw new Error('[portal] resolution must be 256, 512, 1024, or max')
    this._resolution = value
  }

  get updateRate() {
    return this._updateRate
  }
  set updateRate(value) {
    if (![0, 15, 30].includes(value)) throw new Error('[portal] updateRate must be 0 (every frame), 15, or 30')
    this._updateRate = value
  }

  get previewFront() {
    return this._previewFront
  }
  set previewFront(value) {
    this.setPreviewSide('previewFront', value)
  }

  get previewBack() {
    return this._previewBack
  }
  set previewBack(value) {
    this.setPreviewSide('previewBack', value)
  }

  setPreviewSide(key, value) {
    if (typeof value !== 'boolean') throw new Error(`[portal] ${key} must be a boolean`)
    if (this[`_${key}`] === value) return
    this[`_${key}`] = value
    if (this.mesh) this.mesh.material.uniforms[key].value = value
    // Reopening must refresh immediately, even at a low preview update rate.
    for (const view of new Set([this.view, ...(this.views?.values() || [])])) {
      if (view) view.lastRender = -Infinity
    }
  }

  getProxy() {
    if (!this.proxy) {
      const self = this
      const proxy = {}
      for (const key of [
        'portalId',
        'target',
        'url',
        'width',
        'height',
        'resolution',
        'updateRate',
        'doubleside',
        'previewFront',
        'previewBack',
      ]) {
        Object.defineProperty(proxy, key, {
          enumerable: true,
          get: () => self[key],
          set: value => {
            self[key] = value
          },
        })
      }
      this.proxy = Object.defineProperties(proxy, Object.getOwnPropertyDescriptors(super.getProxy()))
    }
    return this.proxy
  }
}
