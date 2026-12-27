/**
 * @file lib/insights/postFormats.js
 * @description What kind of post a post is, for comparing how each kind does. Read from the post's
 * content document, where every attachment sits under its own key.
 */

/* Ordered by what a reader would call the post: a poll with a photo is a poll, and a song posted
   with a cover picture is a song. The quote comes last of the attachments, since a quote that
   brings a video is remembered for the video. */
const ATTACHMENTS = [
  ['article', 'article'],
  ['poll', 'poll'],
  ['song', 'song'],
  ['nftDrop', 'drop'],
  ['nftListing', 'nft'],
  ['predictMarket', 'prediction'],
  ['hupFund', 'fundraiser'],
  ['hupTask', 'task'],
  ['proposal', 'proposal'],
  ['tokenTrade', 'trade'],
  ['miniApp', 'app'],
]

/** Every kind, by the name a list of them shows. */
export const POST_FORMAT_LABELS = {
  text: 'Text',
  photo: 'Photo',
  video: 'Video',
  audio: 'Audio',
  quote: 'Quote',
  article: 'Article',
  poll: 'Poll',
  song: 'Song',
  drop: 'NFT drop',
  nft: 'NFT for sale',
  prediction: 'Prediction',
  fundraiser: 'Fundraiser',
  task: 'Task',
  proposal: 'Proposal',
  trade: 'Trade',
  app: 'Mini app',
  locked: 'Members only',
}

/** The photos, videos and audio a post carries. Never those of a locked post. */
export const postMedia = (content) => {
  if (!Array.isArray(content?.elements) || content.encrypted) return []
  const items = content.elements.find((element) => element?.type === 'media')?.data?.items
  return Array.isArray(items) ? items.filter(Boolean) : []
}

/**
 * @param {Object|string|null} content A post's parsed content.
 * @returns {string} A key of POST_FORMAT_LABELS.
 */
export function postFormat(content) {
  if (!content || typeof content !== 'object') return 'text'
  if (content.encrypted) return 'locked'

  const attachment = ATTACHMENTS.find(([key]) => content[key])
  if (attachment) return attachment[1]

  const media = postMedia(content)
  if (media.some((item) => item.type === 'video')) return 'video'
  if (media.some((item) => item.type === 'audio')) return 'audio'
  if (media.length > 0) return 'photo'
  return content.quoteOf ? 'quote' : 'text'
}

/** A still picture that stands for the post in a list, as a storage reference, or null. */
export function postThumbnail(content) {
  if (content?.article?.cover) return content.article.cover
  const item = postMedia(content).find((entry) => !entry.spoiler && (entry.type === 'image' || (entry.type === 'video' && entry.poster)))
  if (!item) return null
  return (item.type === 'video' ? item.poster : item.cid) || null
}
