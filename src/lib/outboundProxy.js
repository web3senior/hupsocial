/**
 * @file lib/outboundProxy.js
 * @description Sends the server's outbound HTTP (fetch included) through OUTBOUND_PROXY when it is
 * set. Server-only; loaded by instrumentation.js on the Node.js runtime alone, so `node:http`
 * never reaches the Edge bundle.
 *
 * Node never reads the Windows system proxy, so on a machine whose browser reaches the world
 * through a local VPN client (127.0.0.1:10808 and the like) the server still connects directly —
 * and some APIs (Robinhood's, Coinbase's) refuse or don't resolve from that direct route. Set it in
 * .env.local for development; production leaves it unset. Local addresses always go direct.
 * Read once at server start: after changing it, restart the dev server.
 */

import http from 'node:http'

export const applyOutboundProxy = () => {
  const proxy = process.env.OUTBOUND_PROXY
  if (!proxy) return
  if (typeof http.setGlobalProxyFromEnv !== 'function') {
    console.warn('[proxy] OUTBOUND_PROXY is set but this Node has no http.setGlobalProxyFromEnv (needs Node 25+)')
    return
  }
  const noProxy = ['localhost', '127.0.0.1', '::1', process.env.NO_PROXY].filter(Boolean).join(',')
  http.setGlobalProxyFromEnv({ HTTPS_PROXY: proxy, HTTP_PROXY: proxy, NO_PROXY: noProxy })
  console.info(`[proxy] outbound HTTP goes through ${proxy}`)
}
