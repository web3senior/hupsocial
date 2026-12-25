import { profileFallbackFromRow } from '@/hooks/useProfile'

// The same page the profile itself canonicalizes to, so a result opens where a byline would
export const profileHref = (person) => (person.username ? `/@${person.username}` : `/${person.address}`)

/** What `Profile` paints for someone a search found, until their own profile has loaded. */
export const personFallback = (person) =>
  profileFallbackFromRow({
    wallet_address: person.address,
    display_name: person.name,
    username: person.username,
    profile_image: person.avatar,
  })
