/**
 * @file lib/dm/dmRecovery.js
 * @description The way back into messages without the password. Nobody can look the password up or
 * reset it, so a browser where messages are open can show a recovery code: 24 letters and numbers
 * that open them on any other.
 *
 * The messages key is sealed under the code and filed at an address made from it (lib/dm/dmKeys.js),
 * in the same store as the contacts list. The server gains one more blob it cannot read, under one
 * more address that names nobody. The code is enough on its own to read everything, so the app asks
 * for it to be kept as safe as the password.
 */

import { fetchDmKey, fetchDmVault, saveDmVault } from '@/lib/dm/dmApi'
import { openJson, sealJson } from '@/lib/dm/dmEnvelope'
import { keepDmKey } from '@/lib/dm/dmKeyStore'
import { cleanRecoveryCode, deriveRecoveryCode, deriveRecoveryKeys, isSamePublicKey, publicKeyOf } from '@/lib/dm/dmKeys'

const codedError = (message, code) => Object.assign(new Error(message), { code })

/**
 * The wallet's recovery code. Its sealed copy of the key is stored first, so a code that has been
 * shown is always one that works.
 * @param {string} address
 * @param {string} dmKey The messages key this browser holds open.
 * @returns {Promise<string>}
 */
export async function recoveryCodeFor(address, dmKey) {
  const code = deriveRecoveryCode(dmKey, address)
  const { slot, sealSeed } = deriveRecoveryKeys(code, address)
  const stored = await fetchDmVault(slot.address)
  const opened = stored.ciphertext ? await openJson(sealSeed, stored.ciphertext) : null
  if (opened?.key !== dmKey) {
    await saveDmVault(slot.privKeyHex, { ciphertext: await sealJson(sealSeed, { key: dmKey }), version: (Number(stored.version) || 0) + 1 })
  }
  return code
}

/**
 * Opens messages with a recovery code, and keeps them open on this browser as the password does.
 * @param {string} address
 * @param {string} input As it was typed or pasted.
 * @returns {Promise<string>} The messages key.
 * @throws {Error} code RECOVERY_CODE_INCOMPLETE, RECOVERY_CODE_WRONG or STORAGE_BLOCKED.
 */
export async function openWithRecoveryCode(address, input) {
  const code = cleanRecoveryCode(input)
  if (!code) throw codedError('That is not a whole code. It has 24 letters and numbers.', 'RECOVERY_CODE_INCOMPLETE')
  const { slot, sealSeed } = deriveRecoveryKeys(code, address)
  const [stored, published] = await Promise.all([fetchDmVault(slot.address), fetchDmKey(address)])
  const opened = stored.ciphertext ? await openJson(sealSeed, stored.ciphertext) : null
  if (!opened?.key) throw codedError('That code does not open this wallet’s messages. Check it for a typo.', 'RECOVERY_CODE_WRONG')
  // Whoever started over since then has another key, and this one opens nothing people write to now
  if (!isSamePublicKey(published?.publicKey, publicKeyOf(opened.key))) {
    throw codedError('That code is from before you started over. It no longer opens your messages.', 'RECOVERY_CODE_WRONG')
  }
  if (!(await keepDmKey(address, opened.key))) throw codedError('This browser is blocking storage, so messages cannot stay open', 'STORAGE_BLOCKED')
  return opened.key
}
