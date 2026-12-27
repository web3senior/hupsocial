/**
 * @file config/points.js
 * @description What each thing on Hup adds to a wallet's score. lib/leaderboard.js builds its SQL
 * from these weights and the leaderboard page explains points with them, so the two can never
 * disagree.
 */

/**
 * Every action a wallet takes (post, comment, repost, like, tip) also earns `perAction` on top of its
 * own weight. Followers score `followerScale × √followers`, so follow farming flattens out fast. Each
 * hosted agent a wallet launched scores `agent`: creating one is free, but an owner holds at most
 * AGENT_LIMIT (lib/hostedAgentMessages.js) and only agents still held count, so deleting and
 * recreating never adds up past that cap.
 */
export const SOCIAL_SCORE_WEIGHTS = {
  post: 10,
  comment: 4,
  repost: 5,
  likeReceived: 8,
  likeGiven: 1,
  view: 1,
  tipReceived: 25,
  tipGiven: 10,
  followerScale: 40,
  agent: 10,
  perAction: 2,
}

/** What `followers` qualified followers add to a score. */
export const followerPoints = (followers) => Math.floor(Math.sqrt(followers) * SOCIAL_SCORE_WEIGHTS.followerScale)
