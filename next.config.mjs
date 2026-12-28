import { CHAT_EMBED_ORIGINS } from './src/config/chatEmbed.mjs'
import { getDeploymentId } from './src/config/deployment.mjs'

/**
 * Frame policy for mini apps.
 *
 * `frame-src *` is intentional: registered apps are arbitrary third-party origins chosen by
 * developers, so a static allowlist is impossible here. Containment comes from ordinary
 * cross-origin policy (the frame runs sandboxed WITH allow-same-origin so real dapps keep
 * storage and WebCrypto, but its origin is its own — the embed resolver refuses frame URLs on
 * Hup's origin, the only case where that flag would grant parent access) plus the bridge, which
 * never proxies a signature without an explicit user confirmation.
 *
 * `frame-ancestors` is the part that matters defensively: it stops Hup from being framed by
 * arbitrary pages, which is what would otherwise let a hostile page wrap the app and harvest
 * clicks on the very confirmation dialogs the bridge relies on. universaleverything.io is the
 * deliberate exception — Hup runs as a mini app on LUKSO Grid profiles, where the Grid host
 * hands Hup the visitor's wallet over up-provider (see src/lib/upProviderClient.js). Localhost
 * ancestors are allowed in dev only, so the Grid-host harness can frame the dev server.
 */
const FRAME_ANCESTORS = [
  "'self'",
  'https://universaleverything.io',
  'https://*.universaleverything.io',
  ...(process.env.NODE_ENV === 'development' ? ['http://localhost:*', 'https://localhost:*'] : []),
].join(' ')

const CONTENT_SECURITY_POLICY = [`frame-ancestors ${FRAME_ANCESTORS}`, 'frame-src *', "object-src 'none'", "base-uri 'self'"].join('; ')

/**
 * Post embeds are the deliberate hole in the policy above, and only for the embed document at
 * /networks/{networkId}/{postId}/embed. Framing the app is dangerous because a hostile wrapper
 * could harvest clicks on the bridge's confirmation dialogs; that document has nothing to
 * harvest — no wallet, no session, no forms, no app shell, just a rendered post and outbound
 * links (see src/app/networks/[networkId]/[postId]/embed/route.js). It frames nothing itself,
 * which is why frame-src drops to 'none' here.
 */
const EMBED_CONTENT_SECURITY_POLICY = ['frame-ancestors *', "frame-src 'none'", "object-src 'none'", "base-uri 'self'"].join('; ')

/**
 * The chat widget is framed by a fixed allowlist, not by anyone: unlike the post embed it holds
 * a wallet session and a composer, which is exactly what a hostile wrapper would harvest clicks on.
 */
const CHAT_EMBED_CONTENT_SECURITY_POLICY = [
  `frame-ancestors 'self' ${CHAT_EMBED_ORIGINS.join(' ')}${
    process.env.NODE_ENV === 'development' ? ' http://localhost:* https://localhost:*' : ''
  }`,
  'frame-src *',
  "object-src 'none'",
  "base-uri 'self'",
].join('; ')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Version-skew protection. Each release deletes the last one's chunks and Server Action ids, so
  // a tab opened before a deploy would 404 on the next chunk it lazy-loads. With an id set, Next
  // notices the mismatch on that tab's next navigation or Server Action and reloads the page
  // instead. Unset in local dev (see src/config/deployment.mjs).
  deploymentId: getDeploymentId(),
  experimental: {
    // A navigation, prefetch or Server Action that hits a dead network no longer throws to
    // error.jsx — Next keeps it pending and replays it once connectivity returns, so the route
    // sits on its loading.jsx skeleton the way X's timeline does. Also exposes next/offline.
    // Client-side fetch() (the feeds' getPosts) is NOT covered: those keep their own retry state.
    useOffline: true,
    // Keeps a visited dynamic page (a post, a profile) in the client cache for 30s, so returning
    // to it — back, forward, or tapping it again — paints from memory instead of waiting on the
    // server. 30s was Next's own default before 15; long enough to cover a read-and-return, short
    // enough that counts and replies do not go noticeably stale.
    staleTimes: {
      dynamic: 30,
    },
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: CONTENT_SECURITY_POLICY },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
      {
        // The worker now owns the offline app shell, so it must never come from a stale HTTP
        // cache — otherwise a shipped strategy change can't reach already-installed clients.
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
      {
        // Must stay after the catch-all: matching rules apply in order, and for a repeated key
        // the last value wins — this is what lifts frame-ancestors for the embed document alone.
        source: '/networks/:networkId/:postId/embed',
        headers: [{ key: 'Content-Security-Policy', value: EMBED_CONTENT_SECURITY_POLICY }],
      },
      {
        // After the catch-all for the same reason as the post embed above
        source: '/embed/chat',
        headers: [{ key: 'Content-Security-Policy', value: CHAT_EMBED_CONTENT_SECURITY_POLICY }],
      },
      {
        source: '/chat-widget.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        // The embed loader runs on the pages that host embeds, i.e. anyone's origin
        source: '/embed.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
      {
        // The guest SDK is meant to be loaded by mini apps on their own origins
        source: '/miniapp-sdk.js',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=3600' },
        ],
      },
    ]
  },
  async redirects() {
    return [
      // Hup Clash moved under the games hub
      {
        source: '/agents/clash/:path*',
        destination: '/games/clash/:path*',
        permanent: true,
      },
      // Legacy misspelled route — the page moved to /bazaar
      {
        source: '/bazzar',
        destination: '/bazaar',
        permanent: true,
      },
      // The stock market list now sits beside the baskets on /stocks. Exact path only: each stock's
      // own page stays at /stocks/market/:ticker
      {
        source: '/stocks/market',
        destination: '/stocks',
        permanent: false,
      },
      // Up or Down and the community markets share one hub on /predict. Exact path only: each
      // market's own page stays at /predict/updown/:marketId
      {
        source: '/predict/updown',
        destination: '/predict',
        permanent: false,
      },
      // The owner's agents moved up to /agents; sending an outside agent now lives on /docs#agents
      {
        source: '/agents/mine',
        destination: '/agents',
        permanent: true,
      },
      // The assistant's page, from when it was called Hupi (config/hupi.js)
      {
        source: '/hupi',
        destination: '/ai',
        permanent: true,
      },
      // The admin console moved up from /admin/contracts; browsers carry a #section across the hop
      {
        source: '/admin/contracts',
        destination: '/admin',
        permanent: true,
      },
      // The launchpad and its token pages left this app entirely, so /trade no longer exists and
      // these pointed at nothing — which the profile route then answered with a 200 "Profile Not
      // Found". Sending them to the feed keeps an old shared link resolving without inventing a
      // destination, and `permanent: false` leaves the door open if the pages ever come back.
      {
        source: '/launches',
        destination: '/',
        permanent: false,
      },
      {
        source: '/launches/:path*',
        destination: '/',
        permanent: false,
      },
    ]
  },
}

export default nextConfig
