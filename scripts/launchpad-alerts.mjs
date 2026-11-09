// Run once from a scheduler, or keep --watch running alongside next start.
import '../src/tests/launchpad/loader.mjs'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'

const require = createRequire(import.meta.url)
createRequire(require.resolve('next/package.json'))('@next/env').loadEnvConfig(process.cwd())
const { runRetentionWorker } = await import('../src/lib/launchpad/retentionDelivery.js')
const { default: pool } = await import('../src/lib/db.js')
const watch = process.argv.includes('--watch')
const controller = new AbortController()
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => controller.abort())

try {
  do {
    try {
      const result = await runRetentionWorker()
      if (result.delivered || !watch) console.log(JSON.stringify(result))
    } catch (error) {
      console.error('[launchpad alerts]', error.message)
      if (!watch) process.exitCode = 1
    }
    if (!watch || controller.signal.aborted) break
    await delay(60_000, undefined, { signal: controller.signal }).catch((error) => {
      if (error.name !== 'AbortError') throw error
    })
  } while (!controller.signal.aborted)
} finally {
  await pool.end()
}
