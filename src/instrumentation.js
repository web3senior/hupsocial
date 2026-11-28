/**
 * @file instrumentation.js
 * @description Runs once when a Next.js server process starts.
 *
 * Starts the hosted-agent task scheduler (lib/agentScheduler.js) on the Node.js server only — not
 * on the edge runtime, and not while `next build` collects pages. AGENT_TASKS_SCHEDULER=off turns
 * it off, for a process that should serve requests and nothing else.
 */

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return
  // OUTBOUND_PROXY routes the server's outbound HTTP through a local VPN client (lib/outboundProxy.js)
  if (process.env.OUTBOUND_PROXY) {
    const { applyOutboundProxy } = await import('@/lib/outboundProxy')
    applyOutboundProxy()
  }
  if (process.env.AGENT_TASKS_SCHEDULER !== 'off') {
    const { startAgentScheduler } = await import('@/lib/agentScheduler')
    startAgentScheduler()
  }
  // Hup Clash fights (lib/clash/runner.js); CLASH_RUNNER=off turns them off
  if (process.env.CLASH_RUNNER !== 'off') {
    const { startClashRunner } = await import('@/lib/clash/runner')
    startClashRunner()
  }
  if (process.env.ACHIEVEMENTS_SCHEDULER !== 'off') {
    const { startAchievementScheduler } = await import('@/lib/achievementScheduler')
    startAchievementScheduler()
  }
  // Stock Baskets drift checks (lib/stocks/scheduler.js); STOCKS_SCHEDULER=off turns them off
  if (process.env.STOCKS_SCHEDULER !== 'off') {
    const { startBasketScheduler } = await import('@/lib/stocks/scheduler')
    startBasketScheduler()
  }
}
