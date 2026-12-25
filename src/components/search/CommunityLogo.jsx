import clsx from 'clsx'
import { config } from '@/config/wagmi'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import styles from './CommunityLogo.module.scss'

// The directory tiles' logo width, so the picture is usually cached already
const LOGO_WIDTH = 120

const memberFormat = new Intl.NumberFormat(undefined, { notation: 'compact' })

/**
 * What a search result says about a community, from its directory row.
 * @param {Object} community A /api/v1/networks/communities row.
 * @returns {{key: string, href: string, name: string, detail: string}}
 */
export const describeCommunity = (community) => {
  const members = Number(community.member_count ?? 0)
  const network = config.chains.find((chain) => chain.id === Number(community.network_id))?.name
  return {
    key: `${community.network_id}:${community.id}`,
    href: `/communities/${community.network_id}/${community.id}`,
    name: community.name || `Community #${community.id}`,
    detail: [`${memberFormat.format(members)} ${members === 1 ? 'member' : 'members'}`, network].filter(Boolean).join(' · '),
  }
}

/** A community's picture beside its name, at the size `Profile` draws a person's. */
export default function CommunityLogo({ community }) {
  const { name } = describeCommunity(community)
  const logo = community.logo_url && (resolveStorageImageUrl(community.logo_url, { width: LOGO_WIDTH }) || community.logo_url)

  return logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- already sized by the image proxy
    <img src={logo} alt="" className={styles.logo} />
  ) : (
    <span className={clsx(styles.logo, styles['logo--letter'])} aria-hidden="true">
      {name.charAt(0).toUpperCase()}
    </span>
  )
}
