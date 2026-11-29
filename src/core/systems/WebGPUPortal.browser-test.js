import * as THREE from '../extras/three'
import { ClippingGroup, ShadowNode, WebGPURenderer } from 'three/webgpu'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { createWebGPUPortalMaterial } from '../extras/WebGPUPortalMaterial'
import { installWebGPUShadowUpdates } from '../extras/WebGPUShadowUpdates'
import { Portal } from '../nodes/Portal'
import { ClientGraphics } from './ClientGraphics'

const output = document.querySelector('pre')
const assert = (condition, message) => {
  if (!condition) throw new Error(message)
}

try {
  installWebGPUShadowUpdates()
  const renderer = new WebGPURenderer({ antialias: false })
  renderer._getFallback = null
  await renderer.init()
  assert(renderer.backend.isWebGPUBackend, 'WebGPU backend unavailable')
  renderer.setSize(256, 256)
  renderer.setClearColor(0x111111, 1)
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
  const world = {
    stage: { scene: new THREE.Scene(), dirtyNodes: new Set(), octree: { insert() {}, remove() {}, move() {} } },
    entities: {},
    prefs: { postprocessing: false },
    settings: {},
    environment: { renderExposure: 1 },
    setHot() {},
    emit() {},
    camera,
  }
  const graphics = new ClientGraphics(world)
  Object.assign(graphics, {
    renderer,
    isWebGPU: true,
    createWebGPUPortalMaterial,
    ClippingGroup,
    perspectiveCamera: camera,
  })
  world.graphics = graphics
  const entrance = new Portal({ portalId: 'a', target: 'b', width: 3, height: 3, resolution: 256, updateRate: 0 })
  const exit = new Portal({ portalId: 'b', target: 'a', width: 3, height: 3, position: [0, 0, 10] })
  entrance.activate({ world })
  exit.activate({ world })
  for (const [color, y] of [
    [0x00ff00, 0.5],
    [0xff0000, -0.5],
  ]) {
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 1),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    )
    plane.position.set(0, y, 12)
    world.stage.scene.add(plane)
  }
  const blocked = new THREE.Mesh(
    new THREE.PlaneGeometry(4, 4),
    new THREE.MeshBasicMaterial({ color: 0x0000ff, side: THREE.DoubleSide })
  )
  blocked.position.z = 8
  world.stage.scene.add(blocked)
  camera.position.z = 4
  camera.updateMatrixWorld()
  const target = new THREE.RenderTarget(256, 256)
  renderer.setRenderTarget(target)
  const render = async () => {
    graphics.nextWebGPUFrame = 0
    graphics.render()
    const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, 256, 256)
    return (x, y) => Array.from(pixels.slice((y * 256 + x) * 4, (y * 256 + x) * 4 + 4))
  }
  let pixel = await render()
  const top = pixel(128, 105)
  const bottom = pixel(128, 151)
  assert(top[1] > top[0] * 2 && bottom[0] > bottom[1] * 2, `Wrong orientation or clipping: ${top}, ${bottom}`)
  entrance.previewFront = false
  pixel = await render()
  assert(
    pixel(128, 105)
      .slice(0, 3)
      .every(value => value < 5),
    'Disabled preview is not black'
  )
  entrance.previewFront = true
  entrance.setStatus('Destination unavailable')
  pixel = await render()
  assert(pixel(128, 105)[0] > 5 && pixel(128, 105)[1] < 100, 'Status image did not render')
  entrance.setStatus('')

  // A split avatar uses actual WebGPU clipping groups, with one mesh on each
  // side of the entrance. The far mesh must not leak into the source view.
  entrance.previewFront = false
  const avatarScene = new THREE.Group()
  for (const [x, z, color] of [
    [-0.6, -0.5, 0x0000ff],
    [0.6, 0.5, 0xffff00],
  ]) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    )
    mesh.position.set(x, 0, z)
    avatarScene.add(mesh)
  }
  world.stage.scene.add(avatarScene)
  const player = {
    base: { position: new THREE.Vector3(0, -0.8, 0.1) },
    avatar: { instance: { raw: { scene: avatarScene } }, getHeight: () => 1.6 },
  }
  world.entities.players = new Map([['test', player]])
  pixel = await render()
  const clipped = pixel(98, 128)
  const visible = pixel(166, 128)
  assert(clipped[2] < 10, `Avatar leaked through entrance: ${clipped}`)
  assert(visible[0] > 100 && visible[1] > 100, `Visible avatar half missing: ${visible}`)
  assert(graphics.portalAvatars.copies.has(player), 'Split avatar was not created')
  player.base.position.z = 5
  await render()
  assert(avatarScene.parent === world.stage.scene, 'Avatar scene was not restored')
  avatarScene.removeFromParent()
  entrance.previewFront = true

  // Portal and main renders share lights; shadow maps must only update in the
  // main view, including newly initialized lights and the sun's cascades.
  renderer.shadowMap.enabled = true
  const sun = new THREE.DirectionalLight(0xffffff, 1)
  sun.position.set(3, 8, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(128, 128)
  sun.shadow.shadowNode = new CSMShadowNode(sun, { cascades: 3, maxFar: 50 })
  world.stage.scene.add(sun, sun.target)
  const spot = new THREE.SpotLight(0xffffff, 10, 30, 1)
  spot.position.set(0, 5, 5)
  spot.castShadow = true
  spot.shadow.mapSize.set(128, 128)
  world.stage.scene.add(spot, spot.target)
  const receiverMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  for (const z of [1, 12, 12, 12]) {
    const receiver = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), receiverMaterial)
    receiver.position.set(1, 0, z)
    receiver.receiveShadow = true
    receiver.castShadow = true
    world.stage.scene.add(receiver)
  }
  let portalShadows = 0
  let mainShadows = 0
  let portalShadowChecks = 0
  const portalShadowNodes = new Set()
  const guardedUpdate = ShadowNode.prototype.updateBefore
  ShadowNode.prototype.updateBefore = function (frame) {
    if (graphics.renderingPortal) {
      portalShadowChecks++
      portalShadowNodes.add(this)
    }
    return guardedUpdate.call(this, frame)
  }
  const renderScene = renderer.render.bind(renderer)
  renderer.render = (scene, viewCamera) => {
    if (scene.overrideMaterial?.isShadowPassMaterial) {
      if (graphics.renderingPortal) portalShadows++
      else mainShadows++
    }
    return renderScene(scene, viewCamera)
  }
  graphics.nextWebGPUFrame = 0
  graphics.render()
  assert(portalShadows === 0, `Portal regenerated ${portalShadows} shadow maps on the first frame`)
  assert(portalShadowNodes.size > 0, 'Portal did not exercise shadow nodes')
  assert(portalShadowChecks === portalShadowNodes.size, `Shadow guard ran ${portalShadowChecks} times for ${portalShadowNodes.size} nodes`)
  assert(mainShadows > 0, 'Main view did not render shadow maps')
  const firstMainShadows = mainShadows
  spot.shadow.needsUpdate = true
  graphics.renderPortal(entrance, camera)
  assert(portalShadows === 0, `Portal regenerated ${portalShadows} shadow maps after warm-up`)
  assert(spot.shadow.needsUpdate, 'Portal consumed a pending main-view shadow update')
  await new Promise(resolve => {
    renderer.setAnimationLoop(() => {
      renderer.setAnimationLoop(null)
      resolve()
    })
  })
  graphics.nextWebGPUFrame = 0
  graphics.render()
  assert(mainShadows > firstMainShadows, 'Main shadow updates did not resume')

  // Even an unexpected shadow-casting light in a remote replica must not
  // generate a shadow map for the portal view.
  const remoteScene = new THREE.Scene()
  const remoteSpot = new THREE.SpotLight(0xffffff, 10, 30, 1)
  remoteSpot.position.set(0, 5, 12)
  remoteSpot.castShadow = true
  remoteSpot.shadow.mapSize.set(128, 128)
  remoteSpot.shadow.needsUpdate = true
  const remoteReceiver = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), receiverMaterial)
  remoteReceiver.position.z = 12
  remoteReceiver.receiveShadow = true
  remoteScene.add(remoteSpot, remoteSpot.target, remoteReceiver)
  const remoteWorld = {
    stage: { scene: remoteScene },
    graphics: { portals: new Set() },
    rig: new THREE.Object3D(),
    camera: new THREE.PerspectiveCamera(),
    environment: { lateUpdate() {}, csm: { update() {} } },
  }
  entrance.url = 'https://remote.example/'
  world.portalPreviews = { get: () => ({ world: remoteWorld, matrixWorld: exit.matrixWorld }) }
  graphics.renderPortal(entrance, camera)
  assert(remoteSpot.shadow.map, 'Remote shadow material was not exercised')
  assert(portalShadows === 0, 'Remote portal rendered a shadow map')
  assert(remoteSpot.shadow.needsUpdate, 'Remote portal consumed a pending shadow update')
  entrance.url = ''
  world.portalPreviews = null

  const savedTarget = renderer.getRenderTarget()
  renderer.shadowMap.autoUpdate = true
  const trackedRender = renderer.render
  renderer.render = (scene, viewCamera) => {
    if (graphics.renderingPortal) throw new Error('test portal failure')
    return trackedRender(scene, viewCamera)
  }
  let failed = false
  try {
    graphics.renderPortal(entrance, camera)
  } catch (error) {
    failed = error.message === 'test portal failure'
  }
  renderer.render = trackedRender
  assert(failed, 'Portal render failure was not propagated')
  assert(renderer.shadowMap.autoUpdate === true, 'Portal failure did not restore shadow updates')
  assert(renderer.getRenderTarget() === savedTarget, 'Portal failure did not restore render target')

  const image = await graphics.capturePortalArrival(entrance)
  assert(image.type === 'image/jpeg' && image.size > 0, 'Arrival preview was not captured')
  assert(renderer.getRenderTarget() === savedTarget, 'Capture did not restore render target')
  entrance.deactivate()
  exit.deactivate()
  target.dispose()
  ShadowNode.prototype.updateBefore = guardedUpdate
  output.textContent = JSON.stringify({ pass: true, backend: 'webgpu', top, bottom, captureBytes: image.size })
  document.title = 'PASS: WebGPU portal'
} catch (error) {
  output.textContent = JSON.stringify({ pass: false, error: error.stack })
  document.title = 'FAIL: WebGPU portal'
}
