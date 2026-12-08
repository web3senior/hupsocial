/**
 * @file lib/islandLocalsAdmin.js
 * @description What the island's regulars (Mara, Kai, Juno) know, the site's side. Server-only.
 * The admin writes it (island_local_knowledge): one text every regular knows and one each. The
 * presence server's islandLocals.mjs rereads it every half minute and adds it to their AI prompt.
 */

import { LOCALS, LOCAL_KNOWLEDGE_ALL, LOCAL_KNOWLEDGE_KEYS, LOCAL_KNOWLEDGE_MAX, LOCAL_PREFIX } from '@/components/island/localsWorld'
import { LayoutError } from '@/lib/islandLayout'

const now = () => Math.floor(Date.now() / 1000)

/** What the admin sees: each key's text, everyone's first, with who it's for. */
export async function readLocalsAdmin(db) {
  const [rows] = await db.execute('SELECT local_id, knowledge FROM island_local_knowledge')
  const saved = new Map(rows.map((row) => [row.local_id, String(row.knowledge ?? '')]))
  const locals = LOCALS.map((local) => {
    const key = local.id.slice(LOCAL_PREFIX.length)
    return { key, name: local.name, role: local.role, emoji: local.emoji, knowledge: saved.get(key) ?? '' }
  })
  return {
    knowledgeMax: LOCAL_KNOWLEDGE_MAX,
    everyone: saved.get(LOCAL_KNOWLEDGE_ALL) ?? '',
    locals,
  }
}

/** Sets what one regular (or, under 'all', every regular) knows; in their prompt within half a minute. */
export async function setLocalKnowledge(db, key, text) {
  if (!LOCAL_KNOWLEDGE_KEYS.includes(key)) throw new LayoutError('Unknown local')
  const knowledge = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  if (knowledge.length > LOCAL_KNOWLEDGE_MAX) throw new LayoutError(`Keep it under ${LOCAL_KNOWLEDGE_MAX} characters`)
  await db.execute(
    `INSERT INTO island_local_knowledge (local_id, knowledge, updated_at) VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE knowledge = VALUES(knowledge), updated_at = VALUES(updated_at)`,
    [key, knowledge || null, now()],
  )
  return knowledge
}
