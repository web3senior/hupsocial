import { ASSISTANT_PATH } from '@/config/hupi'

/**
 * A post's own page: /networks/{networkId}/{postId}, with no deeper segment (embed, markdown).
 * Matched by path, so a post opened in place over a feed (PostOverlayHost) matches too.
 */
export const POST_ROUTE = /^\/networks\/[^/]+\/[^/]+\/?$/

/**
 * @param {string | null | undefined} pathname
 * @returns {boolean} Whether the path is a post details page.
 */
export const isPostRoute = (pathname) => POST_ROUTE.test(pathname ?? '')

/** Pages that hide the phone's bottom tab bar: post pages, and Hup Island's full-screen world. */
export const hidesBottomNav = (pathname) => isPostRoute(pathname) || pathname === '/islands'

// Pages whose own controls use the phone's bottom-right corner (a chat's Send, the actions over a
// short, a game), or that are already a place to write
const COMPOSE_FREE_ROUTES = [ASSISTANT_PATH, '/agents', '/shorts', '/games', '/compose', '/screensaver']

/** Pages where the phone's round New post button (components/Footer) stays away. */
export const hidesCompose = (pathname) =>
  hidesBottomNav(pathname) || COMPOSE_FREE_ROUTES.some((route) => pathname === route || pathname?.startsWith(`${route}/`))
