/**
 * The id of the build being served, used for Next's version-skew protection (`deploymentId` in
 * next.config.mjs) and reported by /api/version so open tabs can tell a newer release is live.
 * Read by next.config.mjs, so this file stays plain ESM with no `@/` imports.
 *
 * NEXT_DEPLOYMENT_ID wins when set. Otherwise the id is the release folder's own name: every
 * release is built in /srv/hupsocial/releases/<yyyymmdd>-<hash> and served from there (`current`
 * is a symlink, and the resolved path is the real folder), so `next build` and `next start` agree
 * without anyone passing a variable. Anywhere else, such as local dev, there is no id and skew
 * protection stays off.
 */
import { realpathSync } from 'node:fs'
import { basename } from 'node:path'

const RELEASE_FOLDER = /^\d{8}-[0-9a-f]{7,40}$/

export function getDeploymentId() {
  // Next inlines this variable at compile time, and an unset one becomes `false`, not undefined
  const fromEnv = process.env.NEXT_DEPLOYMENT_ID
  if (typeof fromEnv === 'string' && fromEnv.trim()) return fromEnv.trim()

  try {
    const folder = basename(realpathSync(process.cwd()))
    return RELEASE_FOLDER.test(folder) ? folder : undefined
  } catch {
    return undefined
  }
}
