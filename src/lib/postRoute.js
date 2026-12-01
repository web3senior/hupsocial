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
