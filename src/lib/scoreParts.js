/**
 * @file lib/scoreParts.js
 * @description Where a ranked wallet's points come from: the counts on its leaderboard row times the
 * weights the server scores with (config/points.js), so the parts add up to the total beside them.
 */

import { SOCIAL_SCORE_WEIGHTS as W, followerPoints } from '@/config/points'

// Every action a wallet takes earns `perAction` on top of its own weight
const PARTS = [
  { id: 'posts', label: 'Posts', field: 'root_posts', each: W.post + W.perAction },
  { id: 'comments', label: 'Comments', field: 'comments_made', each: W.comment + W.perAction },
  { id: 'reposts', label: 'Reposts', field: 'reposts_made', each: W.repost + W.perAction },
  { id: 'likes-received', label: 'Likes received', field: 'likes_received', each: W.likeReceived },
  { id: 'views', label: 'Views', field: 'views_received', each: W.view },
  { id: 'tips-received', label: 'Tips received', field: 'tips_received', each: W.tipReceived },
  { id: 'followers', label: 'Followers', field: 'follower_count', score: followerPoints },
  { id: 'likes-sent', label: 'Likes sent', field: 'likes_given', each: W.likeGiven + W.perAction },
  { id: 'tips-sent', label: 'Tips sent', field: 'tips_given', each: W.tipGiven + W.perAction },
  { id: 'agents', label: 'Agents launched', field: 'agents_launched', each: W.agent },
]

/**
 * What a wallet's points are made of, biggest first; anything worth nothing is left out.
 * @param {Object} row A row of /api/v1/leaderboard.
 * @returns {Array<{id: string, label: string, count: number, points: number}>}
 */
export function scoreParts(row) {
  return PARTS.map(({ id, label, field, each, score }) => {
    const count = Number(row?.[field] ?? 0)
    return { id, label, count, points: score ? score(count) : count * each }
  })
    .filter((part) => part.points > 0)
    .sort((a, b) => b.points - a.points)
}
