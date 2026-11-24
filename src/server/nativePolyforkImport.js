import { createHash } from 'node:crypto'
import { resolveNativePolyfork } from './resolveNativePolyfork.js'
import { compileNativePolyfork } from './compileNativePolyfork.js'

// Both browser and agent imports must retain publisher provenance and identical bytes.
export async function prepareNativePolyfork(options, resolve = resolveNativePolyfork, compile = compileNativePolyfork) {
  const source = await resolve(options)
  const compiled = await compile(source)
  const sourceHash = createHash('sha256').update(source).digest('hex')
  const bytes = Buffer.from(`${compiled}\n// source-sha256:${sourceHash}\n`)
  if (bytes.length > 512000) throw new Error('Compiled Polyfork model is too large')
  return { source, bytes, hash: createHash('sha256').update(bytes).digest('hex') }
}
