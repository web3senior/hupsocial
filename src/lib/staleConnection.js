/**
 * @file lib/staleConnection.js
 * @description Keeps a remembered wallet session from outliving the connector that held it.
 *
 * wagmi stores a connection's connector as plain data and swaps the working one back in while it
 * reconnects. Two things leave the data-only copy in place as the current connection: a wallet
 * that never answers the reconnect (an in-app browser whose provider is not ready), and a connect
 * attempt that fails while the remembered session is still current, which wagmi then reports as
 * connected. Every write and signature after that throws `connector.getChainId is not a function`.
 */

// A healthy reconnect answers well inside this; past it the remembered session is not coming back
const RECONNECT_GRACE_MS = 5000
const RESTORE_TIMEOUT_MS = 3000

const isRemembered = (connector) => Boolean(connector) && typeof connector.getChainId !== 'function'

const isSettling = (status) => status === 'reconnecting' || status === 'connecting'

const currentConnection = (config) => {
  const { connections, current } = config.state
  return current ? connections.get(current) : null
}

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), ms))])

/** The session as the working connector reports it, or null when the wallet no longer grants it */
const restore = async (connector) => {
  if (!(await connector.isAuthorized())) return null
  const data = await connector.connect({ isReconnecting: true })
  return data?.accounts?.length ? data : null
}

/** Puts the working connector in the remembered one's place, or ends the session it cannot back */
const settle = async (config) => {
  const remembered = currentConnection(config)?.connector
  if (!isRemembered(remembered)) return

  const connector = config.connectors.find((item) => item.id === remembered.id)
  const data = connector ? await withTimeout(restore(connector).catch(() => null), RESTORE_TIMEOUT_MS) : null

  // wagmi may have finished the job itself while the wallet was being asked
  if (!isRemembered(currentConnection(config)?.connector)) return

  if (!data) {
    config.setState((state) => ({ ...state, connections: new Map(), current: null, status: 'disconnected' }))
    return
  }

  // The same wiring wagmi's own reconnect gives a connector it brings back
  const { events } = config._internal
  connector.emitter.off('connect', events.connect)
  if (!connector.emitter.listenerCount('change')) connector.emitter.on('change', events.change)
  if (!connector.emitter.listenerCount('disconnect')) connector.emitter.on('disconnect', events.disconnect)

  config.setState((state) => ({
    ...state,
    connections: new Map([[connector.uid, { accounts: data.accounts, chainId: data.chainId, connector }]]),
    current: connector.uid,
    status: 'connected',
  }))
}

/**
 * Watches the wagmi store for a current connection that only exists as remembered data.
 * @returns {() => void} stops watching
 */
export function watchStaleConnection(config) {
  if (typeof window === 'undefined') return () => {}

  let timer = null
  let isBusy = false

  const clear = () => {
    clearTimeout(timer)
    timer = null
  }

  const run = async (isGraceOver) => {
    timer = null
    if (isBusy) return
    // A reconnect that began after this was queued gets its full grace
    if (!isGraceOver && isSettling(config.state.status)) return check()

    isBusy = true
    try {
      await settle(config)
    } finally {
      isBusy = false
      check()
    }
  }

  const check = () => {
    const connection = currentConnection(config)
    const { status } = config.state

    if (!connection || !isRemembered(connection.connector)) {
      clear()
      // A reconnect that answers after the session was given up on leaves a working connection
      // marked as disconnected, which the connect dialog would refuse as already connected
      if (connection && status === 'disconnected') config.setState((state) => ({ ...state, status: 'connected' }))
      return
    }

    if (isBusy) return

    if (isSettling(status)) {
      if (!timer) timer = setTimeout(() => run(true), RECONNECT_GRACE_MS)
      return
    }

    // Nothing is working on it any more: the remembered session is being passed off as live
    clear()
    timer = setTimeout(() => run(false), 0)
  }

  const unsubscribe = config.subscribe((state) => state, check)
  check()

  return () => {
    unsubscribe()
    clear()
  }
}
