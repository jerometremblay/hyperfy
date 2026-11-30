import * as THREE from 'three'
import { WebGPURenderer } from 'three/webgpu'
import { IndoorAmbient } from './IndoorAmbient.js'

const output = document.querySelector('pre')
const assert = (condition, message) => { if (!condition) throw new Error(message) }
const nextFrame = () => new Promise(requestAnimationFrame)

try {
  const renderer = new WebGPURenderer({ antialias: false })
  renderer._getFallback = null
  await renderer.init()
  assert(renderer.backend.isWebGPUBackend, 'WebGPU backend unavailable')
  renderer.setSize(32, 32)
  const scene = new THREE.Scene()
  const house = {
    isApp: true, data: { id: 'house', blueprint: 'house' },
    blueprint: { props: { interiorFill: 1 } }, root: new THREE.Object3D(),
  }
  house.root.updateMatrixWorld(true)
  const items = new Map([['house', house]])
  const world = {
    stage: { scene },
    entities: { items, get: id => items.get(id) },
    blueprints: { get: () => ({ name: 'Larch House — Wired Lighting Circuits' }) },
  }
  const ambient = new IndoorAmbient(world)
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100)
  const geometry = new THREE.BoxGeometry(0.32, 1, 1)
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 })
  const mesh = new THREE.InstancedMesh(geometry, material, 1)
  mesh.frustumCulled = false
  scene.add(mesh)
  const target = new THREE.RenderTarget(32, 32)
  renderer.setRenderTarget(target)
  const device = renderer.backend.device
  device.pushErrorScope('validation')
  const pixel = async (position, side = 1) => {
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(...position))
    mesh.instanceMatrix.needsUpdate = true
    camera.position.set(position[0] + side * 5, position[1], position[2])
    camera.lookAt(...position)
    camera.updateMatrixWorld()
    ambient.update()
    renderer.render(scene, camera)
    await nextFrame()
    renderer.render(scene, camera)
    const pixels = new Uint8Array(await renderer.readRenderTargetPixelsAsync(target, 16, 16, 1, 1))
    return [...pixels.slice(0, 3)]
  }
  const insideWall = await pixel([9, 2, 0], -1)
  const outsideWall = await pixel([9, 2, 0], 1)
  const extension = await pixel([0, 2, 10])
  const outsideExtension = await pixel([4, 2, 10])
  const aboveRoof = await pixel([0, 10, 0])
  assert(insideWall[0] > 15 && insideWall[0] > insideWall[1] && insideWall[1] > insideWall[2],
    `Inside wall is not warm: ${insideWall}`)
  assert(outsideWall[0] < 5, `Outside wall received indoor light: ${outsideWall}`)
  assert(extension[0] > 15 && outsideExtension[0] < 5 && aboveRoof[0] < 5,
    `Incorrect volume: ${extension}, ${outsideExtension}, ${aboveRoof}`)
  house.blueprint.props.interiorFill = 0
  const switchedOff = await pixel([9, 2, 0], -1)
  assert(switchedOff[0] < 5, `Slider zero did not remove ambient: ${switchedOff}`)
  house.blueprint.props.interiorFill = 2
  const brighter = await pixel([9, 2, 0], -1)
  assert(brighter[0] > insideWall[0], `Slider did not increase ambient: ${brighter}, ${insideWall}`)
  house.root.position.set(10, 0, 0)
  house.root.updateMatrixWorld(true)
  const movedInside = await pixel([19, 2, 0], -1)
  const oldInside = await pixel([0, 2, 0], -1)
  assert(movedInside[0] > 15 && oldInside[0] < 5, `Ambient did not follow house: ${movedInside}, ${oldInside}`)
  await device.queue.onSubmittedWorkDone()
  const error = await device.popErrorScope()
  assert(!error, `WebGPU validation failed: ${error?.message}`)
  ambient.dispose()
  output.textContent = JSON.stringify({ pass: true, insideWall, outsideWall, extension, brighter })
} catch (error) {
  output.textContent = JSON.stringify({ pass: false, error: error.message, stack: error.stack })
  console.error(error)
}
