import 'dotenv-flow/config'
import fs from 'fs-extra'
import path from 'path'
import { fork, execSync } from 'child_process'
import * as esbuild from 'esbuild'
import { hyperfySkillPlugin } from './hyperfy-skill-plugin.mjs'
import { fileURLToPath } from 'url'
import { polyfillNode } from 'esbuild-plugin-polyfill-node'

function replaceThreeCode(source, original, replacement) {
  if (source.split(original).length !== 2) {
    throw new Error(`Three.js spotlight exclusion patch no longer matches: ${original}`)
  }
  return source.replace(original, replacement)
}

function patchWebGLSpotlights(source) {
  source = replaceThreeCode(source, 'float penumbraCos;', `float penumbraCos;\\n\\t\\tmat4 exclusionA;\\n\\t\\tmat4 exclusionB;`)
  source = replaceThreeCode(source, 'if ( spotAttenuation > 0.0 ) {', `
    vec4 surface = vec4( geometryPosition, 1.0 );
    vec3 boxLimit = vec3( 1.0 );
    bool excluded = all( lessThanEqual( abs( ( spotLight.exclusionA * surface ).xyz ), boxLimit ) ) ||
      all( lessThanEqual( abs( ( spotLight.exclusionB * surface ).xyz ), boxLimit ) );
    if ( spotAttenuation > 0.0 && ! excluded ) {
  `.trim().replaceAll('\n', '\\n'))
  source = replaceThreeCode(source, 'penumbraCos: 0,', `penumbraCos: 0,
    exclusionA: new Matrix4(),
    exclusionB: new Matrix4(),`)
  return replaceThreeCode(source, 'const uniforms = state.spot[ spotLength ];', `const uniforms = state.spot[ spotLength ];
    const boxes = light.exclusionMatrices;
    if ( boxes?.[ 0 ] ) uniforms.exclusionA.multiplyMatrices( boxes[ 0 ], camera.matrixWorld );
    else uniforms.exclusionA.makeScale( 0, 0, 0 ).setPosition( 2, 0, 0 );
    if ( boxes?.[ 1 ] ) uniforms.exclusionB.multiplyMatrices( boxes[ 1 ], camera.matrixWorld );
    else uniforms.exclusionB.makeScale( 0, 0, 0 ).setPosition( 2, 0, 0 );`)
}

function patchWebGPUSpotlights(source) {
  const attenuation = 'let lightColor = colorNode.mul( spotAttenuation ).mul( lightAttenuation );'
  return replaceThreeCode(source, attenuation, `${attenuation}
    if ( light.exclusionMatrices ) {
      const surface = vec4( builder.context.positionWorld ?? positionWorld, 1 );
      for ( const matrix of light.exclusionMatrices ) {
        const boxPoint = uniform( matrix ).setGroup( renderGroup ).mul( surface ).xyz;
        const inside = boxPoint.abs().lessThanEqual( vec3( 1 ) ).all();
        lightColor = inside.select( vec3( 0 ), lightColor );
      }
    }`)
}

const dev = process.argv.includes('--dev')
const dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.join(dirname, '../')
const buildDir = path.join(rootDir, 'build')

if (!dev) {
  await fs.emptyDir(path.join(buildDir, 'public'))
}

// Build the recipe sandbox separately: recipes never run in the world thread.
for (const options of [
  {
    entryPoints: ['src/core/extras/polyspoonBrowserWorker.js'],
    outfile: 'build/public/polyspoon-worker.js',
    platform: 'browser',
    format: 'esm',
  },
  {
    entryPoints: ['src/server/polyspoonNodeWorker.js'],
    outfile: 'build/polyspoon-worker-node.js',
    platform: 'node',
    format: 'esm',
    packages: 'external',
  },
]) {
  const workerCtx = await esbuild.context({ ...options, bundle: true, minify: !dev })
  if (dev) await workerCtx.watch()
  else {
    await workerCtx.rebuild()
    await workerCtx.dispose()
  }
}

/**
 * Build Client
 */

const clientPublicDir = path.join(rootDir, 'src/client/public')
const clientBuildDir = path.join(rootDir, 'build/public')
const clientHtmlSrc = path.join(rootDir, 'src/client/public/index.html')
const clientHtmlDest = path.join(rootDir, 'build/public/index.html')

{
  const clientCtx = await esbuild.context({
    entryPoints: ['src/client/index.js', 'src/client/particles.js'],
    entryNames: '/[name]-[hash]',
    outdir: clientBuildDir,
    platform: 'browser',
    format: 'esm',
    bundle: true,
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
    treeShaking: true,
    minify: !dev,
    sourcemap: true,
    metafile: true,
    jsx: 'automatic',
    jsxImportSource: '@firebolt-dev/jsx',
    define: {
      'process.env.NODE_ENV': dev ? '"development"' : '"production"',
    },
    loader: {
      '.js': 'jsx',
    },
    alias: {
      react: 'react', // always use our own local react (jsx)
    },
    plugins: [
      hyperfySkillPlugin(),
      {
        name: 'three-renderer-patches',
        setup(build) {
          build.onLoad({ filter: /[\\/]three\.module\.js$/ }, async ({ path: file }) => ({
            contents: patchWebGLSpotlights(await fs.readFile(file, 'utf-8')),
            loader: 'js',
          }))
          build.onLoad({ filter: /[\\/]three\.webgpu\.js$/ }, async ({ path: file }) => {
            const source = await fs.readFile(file, 'utf-8')
            // Preserve Three's fallback texture when an image has no source yet.
            const guard = /image === undefined(?= \) \{\s*warn\( 'Renderer: Texture marked for update but image is undefined\.' )/
            // Filter sprites and geometry before culling and sorting in shadow passes.
            // Keep walking children, and keep receiver-only objects in VSM passes.
            const cullCheck = 'if ( this.isCulled( object, camera ) === false ) {'
            if (source.split(cullCheck).length !== 3) {
              throw new Error('Three.js WebGPU shadow culling patch no longer matches the drawing pipeline')
            }
            const shadowCullCheck =
              'if ( ( ! clippingContext.shadowPass || object.castShadow === true || ' +
              '( object.receiveShadow && renderer.shadowMap.type === VSMShadowMap ) ) && ' +
              'this.isCulled( object, camera ) === false ) {'
            const specularContributions = [
              'builder.context.radiance.addAssign( radiance );',
              'clearcoatRadiance.addAssign( isolateClearcoatRadiance );',
            ]
            for (const contribution of specularContributions) {
              if (source.split(contribution).length !== 2) {
                throw new Error('Three.js WebGPU HDR specular patch no longer matches EnvironmentNode')
              }
            }
            const contents = source
              .replace(guard, 'image === null || image === undefined')
              .replaceAll(cullCheck, shadowCullCheck)
              .replace(specularContributions[0], `if ( ! builder.renderer.disableEnvironmentSpecular ) ${specularContributions[0]}`)
              .replace(specularContributions[1], `if ( ! builder.renderer.disableEnvironmentSpecular ) ${specularContributions[1]}`)
            return { contents: patchWebGPUSpotlights(contents), loader: 'js' }
          })
        },
      },
      polyfillNode({}),
      {
        name: 'client-finalize-plugin',
        setup(build) {
          build.onEnd(async result => {
            if (result.errors.length) return
            // copy over public files
            await fs.copy(
              path.join(rootDir, 'node_modules/three/examples/jsm/libs/draco/gltf'),
              path.join(clientBuildDir, 'draco')
            )
            await fs.copy(clientPublicDir, clientBuildDir, { filter: source => source !== clientHtmlSrc })
            // copy physx wasm to public
            const physxWasmSrc = path.join(rootDir, 'src/core/physx-js-webidl.wasm')
            const physxWasmDest = path.join(rootDir, 'build/public/physx-js-webidl.wasm')
            await fs.copy(physxWasmSrc, physxWasmDest)
            // find js output files
            const metafile = result.metafile
            const outputFiles = Object.keys(metafile.outputs)
            const jsPath = outputFiles
              .find(file => file.includes('/index-') && file.endsWith('.js'))
              .split('build/public')[1]
            const particlesPath = outputFiles
              .find(file => file.includes('/particles-') && file.endsWith('.js'))
              .split('build/public')[1]
            // inject into html and copy over
            let htmlContent = await fs.readFile(clientHtmlSrc, 'utf-8')
            htmlContent = htmlContent.replace('{jsPath}', jsPath)
            htmlContent = htmlContent.replace('{particlesPath}', particlesPath)
            htmlContent = htmlContent.replaceAll('{buildId}', Date.now())
            await fs.writeFile(`${clientHtmlDest}.tmp`, htmlContent)
            await fs.rename(`${clientHtmlDest}.tmp`, clientHtmlDest)
          })
        },
      },
    ],
  })
  if (dev) {
    await clientCtx.watch()
  }
  const buildResult = await clientCtx.rebuild()
  fs.writeFileSync(path.join(buildDir, 'meta.json'), JSON.stringify(buildResult.metafile, null, 2))
  if (!dev) {
    await clientCtx.dispose()
  }
}

/**
 * Build Server
 */

let spawn

{
  const serverCtx = await esbuild.context({
    entryPoints: ['src/server/index.js'],
    outfile: 'build/index.js',
    platform: 'node',
    format: 'esm',
    bundle: true,
    treeShaking: true,
    minify: false,
    sourcemap: true,
    packages: 'external',
    define: {
      'process.env.CLIENT': 'false',
      'process.env.SERVER': 'true',
    },
    plugins: [
      hyperfySkillPlugin(),
      {
        name: 'server-finalize-plugin',
        setup(build) {
          build.onEnd(async result => {
            // copy over physx js
            const physxIdlSrc = path.join(rootDir, 'src/core/physx-js-webidl.js')
            const physxIdlDest = path.join(rootDir, 'build/physx-js-webidl.js')
            await fs.copy(physxIdlSrc, physxIdlDest)
            // copy over physx wasm
            const physxWasmSrc = path.join(rootDir, 'src/core/physx-js-webidl.wasm')
            const physxWasmDest = path.join(rootDir, 'build/physx-js-webidl.wasm')
            await fs.copy(physxWasmSrc, physxWasmDest)
            // start the server or stop here
            if (dev) {
              // (re)start server
              spawn?.kill('SIGTERM')
              spawn = fork(path.join(rootDir, 'build/index.js'))
            }
          })
        },
      },
    ],
    loader: {},
  })
  if (dev) {
    await serverCtx.watch()
  } else {
    await serverCtx.rebuild()
    await serverCtx.dispose()
  }
}
