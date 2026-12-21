import { isWalletAddress, normalizeAddress, sameAddress } from './address.js'

export class ProfilePinError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export const profilePinMessage = ({ address, networkId, postId, pinned, nonce, issuedAt }) => [
  pinned ? 'Pin a post to my Hup profile' : 'Unpin a post from my Hup profile',
  '',
  `Wallet: ${normalizeAddress(address)}`,
  `Network: ${networkId}`,
  `Post: ${postId}`,
  `Nonce: ${nonce}`,
  `Timestamp: ${issuedAt}`,
].join('\n')

// Match the unsigned keys in the index without rounding BIGINT strings through Number.
const validId = (id) => (typeof id === 'string' || Number.isSafeInteger(id)) &&
  /^[1-9]\d{0,19}$/.test(id) && BigInt(id) <= 18446744073709551615n

export async function saveProfilePin(db, body, verifySignature) {
  const address = normalizeAddress(body?.address)
  if (!isWalletAddress(address) || !validId(body.networkId) || !validId(body.postId) || typeof body.pinned !== 'boolean') {
    throw new ProfilePinError('A wallet, network, post and pin action are required')
  }
  const { networkId, postId, pinned, nonce, issuedAt, signature, chainId } = body
  if (typeof signature !== 'string' || !signature || signature.length > 16384 ||
    typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce) ||
    !Number.isSafeInteger(issuedAt) || Math.abs(Date.now() - issuedAt) > 300_000) {
    throw new ProfilePinError('A recent wallet signature and nonce are required')
  }
  if (!await verifySignature(address, profilePinMessage(body), signature, { chainId })) {
    throw new ProfilePinError('Signature does not match this wallet', 401)
  }

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    // Only the nonce endpoint lowercases Solana addresses.
    const [used] = await connection.execute(
      'DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()',
      [nonce, address.toLowerCase()],
    )
    if (!used.affectedRows) throw new ProfilePinError('Nonce is missing or expired')
    if (pinned) {
      const [posts] = await connection.execute(
        `SELECT wallet_address FROM posts WHERE network_id = ? AND id = ?
          AND is_deleted = 0 AND is_comment IS NULL AND COALESCE(is_repost, 0) = 0
          AND NOT (COALESCE(parent_id, 0) <> 0 AND content_type = 1) FOR UPDATE`,
        [networkId, postId],
      )
      if (!sameAddress(posts[0]?.wallet_address, address)) {
        throw new ProfilePinError('You can only pin your own original posts', 403)
      }
      await connection.execute(
        `INSERT INTO profile_pins (wallet_address, network_id, post_id) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE network_id = VALUES(network_id), post_id = VALUES(post_id)`,
        [address, networkId, postId],
      )
    } else {
      // An older open tab must never remove the owner's newer choice.
      await connection.execute(
        'DELETE FROM profile_pins WHERE wallet_address = ? AND network_id = ? AND post_id = ?',
        [address, networkId, postId],
      )
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
