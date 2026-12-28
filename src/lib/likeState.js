/**
 * @file lib/likeState.js
 * @description What a post's heart shows: how many likes there are, and whether the viewer's is
 * among them. Kept in the SWR cache under one key per post and viewer, so whatever learns a newer
 * number can hand it over. The faces on a post's picture do that with every answer they get.
 */

/**
 * @param {Object} post
 * @param {string} [viewer] The wallet that acts on the post's chain.
 * @returns {string|null} The SWR key, null for a post without an id.
 */
export const likeStateKey = (post, viewer) =>
  post?.id ? `posts/${post.network_id}/${post.id}/${viewer || 'anonymous'}/likes` : null

/**
 * The state a post row describes. Its numbers are as old as the row.
 * @param {{ is_liked?: boolean|number, total_likes?: number }} row
 */
export const likeStateOf = ({ is_liked, total_likes }) => ({
  isLiked: is_liked === 1 || is_liked === true,
  likeCount: Number(total_likes) || 0,
  isProcessing: false,
})

/**
 * Takes over newer numbers, for SWR's mutate. A like still being sent stays as it is: the heart is
 * then ahead of the server, and an answer from before it would empty the heart again.
 * @param {Object} state
 */
export const unlessSending = (state) => (shown) => (shown?.isProcessing ? shown : state)

export const likesUrl = (post, viewer, limit) =>
  `/api/v1/networks/${post.network_id}/${post.id}/likes?limit=${limit}${viewer ? `&viewer_address=${viewer}` : ''}`

/**
 * The newest people who like a post, and what its heart shows at that same moment.
 * @param {string} url From likesUrl.
 * @returns {Promise<{ likers: Object[], state: Object }>}
 */
export async function fetchLikes(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Could not load the likes')
  const { data, meta } = await response.json()
  return { likers: data, state: likeStateOf({ is_liked: meta.viewerLiked, total_likes: meta.total }) }
}
