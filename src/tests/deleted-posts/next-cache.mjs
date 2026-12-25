// Stands in for next/cache, which only works inside Next. An answer is kept for good, which is what
// Next does with an expired one whose refresh fails, and a deleted post's refresh always fails.
import { registerHooks } from 'node:module'

const SOURCE = `export const unstable_cache = (read) => {
  const kept = new Map()
  return async (...args) => {
    const key = JSON.stringify(args)
    if (!kept.has(key)) kept.set(key, await read(...args))
    return structuredClone(kept.get(key))
  }
}`

registerHooks({
  resolve: (specifier, context, next) =>
    specifier === 'next/cache'
      ? { url: `data:text/javascript,${encodeURIComponent(SOURCE)}`, shortCircuit: true }
      : next(specifier, context),
})
