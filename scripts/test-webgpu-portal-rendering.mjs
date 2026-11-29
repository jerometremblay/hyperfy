import { createServer } from 'node:http'
import { build } from 'esbuild'
import { polyfillNode } from 'esbuild-plugin-polyfill-node'

createServer(async (request, response) => {
  if (request.url === '/test.js') {
    const bundle = await build({
      entryPoints: ['src/core/systems/WebGPUPortal.browser-test.js'],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      plugins: [polyfillNode({})],
      write: false,
    })
    response.setHeader('Content-Type', 'text/javascript')
    response.end(bundle.outputFiles[0].contents)
  } else {
    response.setHeader('Content-Type', 'text/html')
    response.end(
      '<!doctype html><title>WebGPU portal test</title><pre>Running…</pre><script type="module" src="/test.js"></script>'
    )
  }
}).listen(3337, '127.0.0.1', () => console.log('Open http://127.0.0.1:3337 in a WebGPU-capable browser'))
