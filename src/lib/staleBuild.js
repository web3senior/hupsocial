/**
 * Errors that mean this tab is running a build the server no longer has. Each release replaces
 * the last one's chunks and Server Action ids, so a tab opened before a deploy fails the next
 * time it lazy-loads code or calls an action. Only a full reload fixes it; retrying can't.
 */
const STALE_BUILD_MESSAGES = [
  /Loading (?:CSS )?chunk [\w-]+ failed/i,
  /Failed to load chunk/i,
  /Failed to fetch dynamically imported module/i,
  /Importing a module script failed/i,
  /error loading dynamically imported module/i,
  /Failed to find Server Action/i,
]

const RELOAD_KEY = 'hup:stale-build-reload'
// One automatic reload per this window: if the fresh page fails the same way, the problem is not
// a stale build, and reloading again would only loop.
const RELOAD_COOLDOWN_MS = 30_000

export function isStaleBuildError(error) {
  if (!error) return false
  if (error.name === 'ChunkLoadError') return true
  const message = typeof error === 'string' ? error : error.message
  return typeof message === 'string' && STALE_BUILD_MESSAGES.some((pattern) => pattern.test(message))
}

/** Reloads the page unless it already did so moments ago. Returns whether it reloaded. */
export function reloadForNewBuild() {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
    if (Date.now() - last < RELOAD_COOLDOWN_MS) return false
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    // Storage blocked: without the guard nothing stops a reload loop, which is worse than the
    // error screen, whose button still reloads by hand.
    return false
  }
  window.location.reload()
  return true
}
