import { createServer } from 'node:http'
import { build } from 'esbuild'

createServer(async (request, response) => {
  if (request.url === '/test.js') {
    const bundle = await build({
      entryPoints: ['src/core/extras/IndoorAmbient.browser-test.js'],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      write: false,
    })
    response.setHeader('Content-Type', 'text/javascript')
    response.end(bundle.outputFiles[0].contents)
  } else {
    response.setHeader('Content-Type', 'text/html')
    response.end('<!doctype html><title>Indoor ambient test</title><pre>Running…</pre><script type="module" src="/test.js"></script>')
  }
}).listen(0, '127.0.0.1', function () {
  console.log(`Open http://127.0.0.1:${this.address().port} in a WebGPU-capable browser`)
})
