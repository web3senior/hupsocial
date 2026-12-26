import { sameAddress } from '@/lib/address'
import { openRow } from '@/lib/dm/dmLines'

// Counts can stay flat after a read or at the unread cap. Compare message IDs instead.
// The first snapshot is history, except for requests discovered after the initial scan.
export async function incomingDmSenders({ conversations, before, heads, reads, me, activePeer }) {
  const senders = []
  for (const entry of conversations) {
    const { address, rooms } = entry
    if (sameAddress(address, me) || sameAddress(address, activePeer)) continue
    for (const { topic, sender } of rooms) {
      const previous = before.get(topic)
      const head = heads.get(topic)
      const last = head?.last
      if (!previous && !entry.newRequest) continue
      if (!head?.unread || !last || last.senderKey === sender.address) continue
      if (last.id <= Math.max(previous?.last?.id ?? 0, reads[topic] ?? 0)) continue
      // Reactions and ordinary messages look identical until the envelope is opened.
      const line = await openRow(last, rooms, { me, peer: address })
      if (!line || line.kind === 'reaction') continue
      senders.push(address)
      break
    }
  }
  return senders
}
