import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'

// Exercise the real initialization path without requiring a GPU in the test runner.
const bundle = await build({
  entryPoints: [new URL('./ClientGraphics.js', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
  plugins: [{
    name: 'renderer-test-dependencies',
    setup(build) {
      build.onResolve({ filter: /.*/ }, args => {
        if (args.path === 'three/webgpu') return { path: 'webgpu', namespace: 'renderer-test' }
        if (args.path === 'three/tsl') return { path: 'tsl', namespace: 'renderer-test' }
        if (args.importer.endsWith('/ClientGraphics.js')) {
          if (args.path === '../extras/three') return { path: 'three', namespace: 'renderer-test' }
          if (args.path === './System' || args.path === 'postprocessing' || args.path === 'n8ao' ||
              args.path.startsWith('../extras/')) return { path: 'dependencies', namespace: 'renderer-test' }
        }
      })
      build.onLoad({ filter: /.*/, namespace: 'renderer-test' }, args => {
        if (args.path === 'three') return { contents: `
          export class Vector3 {}
          export class Matrix4 {}
          export class Frustum {}
          export class OrthographicCamera {}
          export class MeshStandardMaterial { copy() {} }
          export const Texture = {}
          export const NoToneMapping = 0, SRGBColorSpace = 1, PCFShadowMap = 2, HalfFloatType = 3
          export class WebGLRenderer {
            constructor() { globalThis.rendererTest.webgl++; this.domElement = { dataset: {}, style: {}, addEventListener() {} }; this.shadowMap = {}; this.xr = {}; this.capabilities = { getMaxAnisotropy: () => 1 } }
            setSize() {} setClearColor() {} setPixelRatio() {}
          }
        ` }
        if (args.path === 'webgpu') return { contents: `
          export class WebGPURenderer {
            constructor() { globalThis.rendererTest.webgpu++; this.isWebGPURenderer = true; this.backend = { isWebGPUBackend: true }; this.domElement = { dataset: {}, style: {} }; this.shadowMap = {}; this.xr = {} }
            async init() { if (globalThis.rendererTest.fail === 'init') throw Error('GPU unavailable') }
            async dispose() { globalThis.rendererTest.disposed++ }
            setSize() {} setClearColor() {} setPixelRatio() {} getMaxAnisotropy() { return 1 }
          }
          export class MeshStandardNodeMaterial {}
          export class CubeRenderTarget {}
          export class ClippingGroup {}
        ` }
        if (args.path === 'tsl') return { contents: 'export const attribute = () => ({ mul() {} })' }
        return { contents: `
          export class System { constructor(world) { this.world = world } }
          export class PortalAvatars {}
          export class PhotoCapture {}
          export class CachedLightShadows {}
          export class CameraOcclusion {}
          export class IndoorEnvironment { constructor() { if (globalThis.rendererTest.fail === 'environment') throw Error('environment failed') } }
          export class IndoorAmbient { dispose() {} }
          export class WebGPUPostProcessing {
            constructor() {}
            dispose() { globalThis.rendererTest.postDisposed++ }
          }
          export function installWebGPUShadowUpdates() {}
          export function createWebGPUPortalMaterial() {}
          export function updatePortalCamera() {}
          export function limitLightShadows() {}
          export function getPortalArrival() {}
          export function getPixelViewport() {}
          export const ISOMETRIC_VIEW_HEIGHT = 10
          export class EffectComposer { addPass() {} }
          export class RenderPass {}
          export class EffectPass { setEffects() {} recompile() {} }
          export class SMAAEffect {}
          export class ToneMappingEffect {}
          export class BloomEffect {}
          export class N8AOPostPass { constructor() { this.configuration = {} } }
          export const SMAAPreset = {}, ToneMappingMode = {}, BlendFunction = {}
        ` }
      })
    },
  }],
})
const { ClientGraphics } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].contents).toString('base64')}`)

async function initialize(query = '', fail = null) {
  globalThis.rendererTest = { webgpu: 0, webgl: 0, disposed: 0, postDisposed: 0, fail }
  globalThis.window = { location: { href: `https://example.test/${query}` } }
  globalThis.ResizeObserver = class { observe() {} }
  const world = {
    stage: { scene: {} },
    camera: {},
    settings: { ao: false },
    prefs: { shadows: 'none', dpr: 1, postprocessing: false, on() {} },
  }
  const graphics = new ClientGraphics(world)
  await graphics.init({ viewport: { offsetWidth: 100, offsetHeight: 100, appendChild() {} } })
  return graphics
}

test('WebGPU is the default and an explicit WebGL selection skips it', async () => {
  const gpu = await initialize()
  assert.equal(gpu.isWebGPU, true)
  assert.equal(gpu.renderer.domElement.dataset.renderer, 'webgpu')
  assert.equal(globalThis.rendererTest.webgpu, 1)
  const gl = await initialize('?renderer=webgl')
  assert.equal(gl.isWebGPU, false)
  assert.equal(gl.renderer.domElement.dataset.renderer, 'webgl')
  assert.equal(globalThis.rendererTest.webgpu, 0)
})

test('default initialization falls back to WebGL and disposes a failed WebGPU candidate', async () => {
  const originalWarn = console.warn
  console.warn = () => {}
  try {
    const graphics = await initialize('', 'init')
    assert.equal(graphics.isWebGPU, false)
    assert.equal(globalThis.rendererTest.disposed, 1)
    const afterPartialSetup = await initialize('', 'environment')
    assert.equal(afterPartialSetup.isWebGPU, false)
    assert.equal(globalThis.rendererTest.disposed, 1)
    assert.equal(globalThis.rendererTest.postDisposed, 1)
    assert.equal(afterPartialSetup.createWebGPUPortalMaterial, null)
  } finally {
    console.warn = originalWarn
  }
})

test('an explicit WebGPU request still reports initialization failure', async () => {
  await assert.rejects(initialize('?renderer=webgpu', 'init'), /GPU unavailable/)
  assert.equal(globalThis.rendererTest.disposed, 1)
})
