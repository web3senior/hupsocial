export const ROLES = {
  team: { label: 'Hup Team', color: 'purple', description: 'Official Hup team member' },
  patron: { label: 'Funding Member', color: 'gold', description: 'Helped fund Hup development' },
  contributor: { label: 'Contributor', color: 'gold', description: 'Contributed work to Hup' },
  partner: { label: 'Official Partner', color: 'gold', description: 'Official partner of Hup' },
  ambassador: { label: 'Hupster', color: 'green', description: 'Community ambassador helping Hup grow' },
}

export const ROLE_IDS = Object.keys(ROLES)

export const isRole = (value) => typeof value === 'string' && Object.hasOwn(ROLES, value)

/** Given and taken like a role and kept in the same table, but a permission: no mark comes with it. */
export const APP_REVIEWER = 'app_moderator'

export const PERMISSIONS = {
  [APP_REVIEWER]: { label: 'App reviewer', description: 'Decides which apps run inside Hup, and can hide or feature an app' },
}

export const isGrantable = (value) => isRole(value) || (typeof value === 'string' && Object.hasOwn(PERMISSIONS, value))

const PREMIUM_BADGE = { label: 'Hup Premium', color: 'blue', description: 'Active Hup Premium membership' }

/**
 * The one checkmark a profile wears: its highest role, else Premium, else none. Anything coloured
 * to go with a badge asks here too, so it never picks a different one than PremiumBadge draws.
 * @param {{ roles?: string[], premium?: { premium?: boolean } }} [profile]
 * @returns {{ label: string, color: 'purple'|'gold'|'green'|'blue', description: string }|null}
 */
export const badgeFor = (profile) => {
  const role = ROLES[ROLE_IDS.find((id) => profile?.roles?.includes(id))]
  return role ?? (profile?.premium?.premium ? PREMIUM_BADGE : null)
}

/**
 * The tag a Hupster puts on the Hup post that links to what they published elsewhere. Posts by
 * Hupsters carrying it make up the /hupsters proof feed, where anyone can check the link and tip.
 */
export const HUPSTER_TAG = 'hupsters'

// Applications carry at most this many proof links, and a note of at most this many characters.
export const APPLICATION_MAX_LINKS = 3
export const APPLICATION_MESSAGE_MAX = 500

// How long a declined applicant waits before the form opens again.
export const REAPPLY_AFTER_DAYS = 14

const ACTION_VERBS = { review: 'Review contributions for', grant: 'Grant', revoke: 'Revoke', decline: 'Decline' }

export const isRoleAction = (value) => Object.hasOwn(ACTION_VERBS, value)

/**
 * The message the admin signs to grant, revoke or decline, built the same way on the client and
 * the server so the signature recovers to the admin wallet.
 * @param {{ action: 'grant'|'revoke'|'decline', wallet: string, role: string, nonce: string }} params
 * @returns {string}
 */
export const roleMessage = ({ action, wallet, role, nonce }) =>
  `${ACTION_VERBS[action]} a Hup role.\nWallet: ${wallet}\nRole: ${role}\nNonce: ${nonce}`

/**
 * The message an applicant signs, proving the application comes from the wallet it names.
 * @param {{ wallet: string, nonce: string }} params
 * @returns {string}
 */
export const applicationMessage = ({ wallet, nonce }) => `Apply to be a ${ROLES.ambassador.label}.\nWallet: ${wallet}\nNonce: ${nonce}`

/**
 * The proof links an applicant typed, one per line: trimmed, http(s) only, deduplicated, capped.
 * @param {string|string[]} raw
 * @returns {string[]}
 */
export const parseProofLinks = (raw) => {
  const lines = Array.isArray(raw) ? raw : String(raw ?? '').split(/\s+/)
  const links = []
  for (const line of lines) {
    const value = String(line).trim()
    if (!value || value.length > 300) continue
    try {
      const url = new URL(value)
      if ((url.protocol === 'https:' || url.protocol === 'http:') && !links.includes(url.href)) links.push(url.href)
    } catch {
      // Not a URL; dropped rather than stored as text a reviewer would click
    }
    if (links.length === APPLICATION_MAX_LINKS) break
  }
  return links
}
