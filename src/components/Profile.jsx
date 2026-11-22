'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { useProfile } from '@/hooks/useProfile'
import { useFollowState } from '@/hooks/useFollowState'
import { toRelativeTime } from '@/lib/dateHelper'
import { config } from '@/config/wagmi'
import { isSolanaNetworkId, solanaChainFor } from '@/config/solana'
import { addressTag, isEvmAddress, shortAddress } from '@/lib/address'
import { useChatDockStore } from '@/stores/useChatDockStore'
import { getAddress } from 'viem'
import AgentBadge from './ui/AgentBadge'
import AmbassadorBadge from './ui/AmbassadorBadge'
import Avatar from './ui/Avatar'
import CopyButton from './ui/CopyButton'
import PremiumBadge from './ui/PremiumBadge'
import Shimmer from './ui/Shimmer'
import { Identicon } from './ui/UniversalIdentity/Identicon'
import NativePopover from './ui/NativePopover'
import clsx from 'clsx'
import { CaretRightIcon, UsersThreeIcon } from '@phosphor-icons/react'
import UPlogo from '@/../public/up.png'
import styles from './Profile.module.scss'

export default function Profile({ creator, createdAt, networkId, variant = 'full', size = 32, hoverCard = true, imageCard = false, fingerprint = true, linkBox = false, onNavigate, className, fallback, tag = null, community = null, showAddress = true, timeHref, onTimeClick, minimal = false, badgeSize = 'sm' }) {
  const router = useRouter()
  // `fallback` is the name and picture a post row already carries (profileFallbackFromRow):
  // the byline paints with it at once and the fetched profile replaces it
  const { profile } = useProfile(creator, fallback)
  const [popoverOpened, setPopoverOpened] = useState(false)

  // Derived check for layout variations sharing the full metadata sub-row
  const isFullLike = variant === 'full' || variant === 'fullWithoutTime' || variant === 'stacked'

  // The picture's laid-out size, handed to the stylesheet so the shimmer that stands in for it
  // reserves the same box and the fingerprint keeps its proportion. Only `imageOnly` surfaces
  // have reason to move it — a face strip is smaller than a byline.
  //
  // 32px is the byline default, the size Instagram sets a post header's picture at. It costs no
  // less to fetch than a larger slot would — every size from 24 up to 48 rounds to the same 96px
  // rung of the avatar ladder — so this is a layout call, not a bandwidth one.
  const avatarBox = { '--profile-avatar-size': `${size}px` }

  // Extract network configuration based on current chain identifier
  const chainInfo = useMemo(() => {
    if (!networkId) return null
    return isSolanaNetworkId(networkId) ? solanaChainFor(networkId) : config.chains.find((c) => c.id === Number(networkId)) ?? null
  }, [networkId])

  // Truncate public wallet keys into compact readable hashes
  const truncatedAddress = useMemo(() => {
    return shortAddress(creator)
  }, [creator])

  // Name plus a short address discriminator, the way non-UP handles are shown.
  // The address can be absent when the profile fetch failed, so fall back to the
  // creator prop — an upstream hiccup must not take the whole list down with it.
  //
  // A claimed username is the name itself: it is unique and chosen, so it needs no discriminator
  // and no second `@handle` beside it.
  const displayName = useMemo(() => {
    if (profile?.username) return profile.username
    if (profile?.fullName) return profile.fullName
    const walletAddress = profile?.wallet_address || creator
    return walletAddress ? `${profile?.name}#${addressTag(walletAddress)}` : profile?.name
  }, [profile, creator])

  // The canonical page for this account: its handle wherever there is one, so a link copied out
  // of a feed is the same link the profile itself canonicalizes to.
  const profileHref = profile?.username ? `/@${profile.username}` : creator ? `/${creator}` : '#'

  const handleUniversalProfile = (e) => {
    e.stopPropagation()
    const url = `https://universaleverything.io/${creator}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  // Placeholder until there is something to show: with no fallback that is the whole fetch,
  // with one it is never (isLoading stays true through a fetch even when fallback data paints)
  if (!profile) {
    return (
      <div className={clsx(styles.profileShimmer, 'flex align-items-center gap-050', className)} style={avatarBox}>
        {variant !== 'nameOnly' && <div className={clsx(styles.profileShimmer__item,'rounded-full')} style={{ width: size, height: size, flexShrink: 0 }} />}
        {variant !== 'imageOnly' && (
          <div className="flex flex-column gap-025">
            <div className="flex flex-row gap-025">
              <div className={clsx(styles.profileShimmer__item,'rounded-full')} style={{ width: 80, height: 16 }} />
              <div className={clsx(styles.profileShimmer__item,'rounded-full')} style={{ width: 16, height: 16 }} />
              <div className={clsx(styles.profileShimmer__item,'rounded-full')} style={{ width: 16, height: 16 }} />
              <div className={clsx(styles.profileShimmer__item,'rounded-full')} style={{ width: 16, height: 16 }} />
            </div>
          </div>
        )}
      </div>
    )
  }

  // The picture is the same whether it opens the hover card or, inside that card, links out.
  const picture = (
    <>
      <Avatar
        className={clsx(styles.imageWrapper__avatar, 'rounded-full')}
        alt={profile.name}
        src={profile.profileImage}
        size={size}
        decorations={profile.decorations}
      />
      {/* The fingerprint tells lookalike profiles apart; a purely decorative picture — a corner
          of a tile — can drop it and show the face alone. Beside a name it is shown in the hover
          card instead, next to the handle, which keeps the byline's badge row short. */}
      {fingerprint && variant === 'imageOnly' && (
        <Identicon
          name={profile.name}
          profileImage={profile.profileImage}
          address={creator}
          // Half the picture on a byline, but capped: past a 48px avatar the mark is a
          // discriminator beside a face, not a second picture competing with it
          size={Math.min(24, Math.round(size / 2))}
          className={clsx(styles.imageWrapper__fingerprint)}
        />
      )}
    </>
  )

  // The name opens the profile card. Mounted on first
  // open only: the card reads the follower contract, which a feed of bylines shouldn't pay for.
  const withCard = (trigger) => (
    <NativePopover
      trigger={trigger}
      openOnHover
      placement="bottom-start"
      onToggle={(e) => {
        if (e.newState === 'open') setPopoverOpened(true)
      }}
    >
      {() => (popoverOpened ? (
        <ProfileHoverCard creator={creator} profile={profile} displayName={displayName} profileHref={profileHref} />
      ) : null)}
    </NativePopover>
  )

  // Hover-only prefetch: visible links re-prefetch on every router cache invalidation,
  // which looped the chat's sender names into a render per link per second
  const nameLink = (
    <Link
      href={profileHref}
      prefetch={false}
      className={styles.name}
      onClick={(e) => e.stopPropagation()}
      onMouseEnter={() => creator && router.prefetch(profileHref)}
      onFocus={() => creator && router.prefetch(profileHref)}
    >
      {displayName}
    </Link>
  )

  const Container = linkBox ? Link : 'div'
  const containerProps = linkBox ? {
    href: profileHref,
    prefetch: false,
    onClick: onNavigate,
    onMouseEnter: () => creator && router.prefetch(profileHref),
    onFocus: () => creator && router.prefetch(profileHref),
  } : {}

  return (
    <Container {...containerProps} className={clsx(styles.profile, linkBox && styles['profile--linked'], 'flex', className)} style={avatarBox}>
      {/* Only the name opens the card, and the picture links straight to the profile; `imageCard`
          lets a face shown alone (a coin card's creator) open the card too */}
      {/* `nameOnly` is imageOnly's other half: the byline without the picture, for layouts that
          place the face themselves (a feed row with a large avatar spanning two lines) */}
      {variant === 'nameOnly' ? null : linkBox ? <span className={styles.imageWrapper}>{picture}</span> : imageCard && variant === 'imageOnly' ? withCard(
        <Link
          href={profileHref}
          prefetch={false}
          className={styles.imageWrapper}
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => creator && router.prefetch(profileHref)}
          onFocus={() => creator && router.prefetch(profileHref)}
          aria-label={`Open the profile of ${profile.name}`}
        >
          {picture}
        </Link>,
      ) : (
        <Link
          href={profileHref}
          prefetch={false}
          className={styles.imageWrapper}
          onClick={(e) => e.stopPropagation()}
          onMouseEnter={() => creator && router.prefetch(profileHref)}
          onFocus={() => creator && router.prefetch(profileHref)}
          aria-label={`Open the profile of ${profile.name}`}
        >
          {picture}
        </Link>
      )}

      {variant !== 'imageOnly' && (
        <div className={clsx(styles.nameColumn, 'flex flex-column align-items-start justify-content-center')}>
          <div className={styles.nameRow}>
            {linkBox ? <span className={styles.name}>{displayName}</span> : hoverCard ? withCard(nameLink) : nameLink}
            {/* Straight after the name, the way a paid mark is read everywhere else. It is a
                claim about the account, not about the post's chain, so it takes no chain colour. */}
            <PremiumBadge premium={profile.premium} size={badgeSize} />
            {/* `minimal` stops here: picture, name and the blue check, for tight rows like a live
                activity feed where the other marks don't fit */}
            {!minimal && (
            <>
            {/* Hup's own mark for its ambassadors, given by an admin — beside the paid one, since
                both are claims Hup makes about the account. */}
            {/* TODO(achievements): byline — include featured achievements in feed payloads first. */}
            <AmbassadorBadge roles={profile.roles} linked={!linkBox} />
            <CommunityBadge badge={profile.badge} iconOnly linked={!linkBox} />
            {/* The automated mark sits ahead of the chain and Universal Profile glyphs: those two
                say where a post came from, this one says what published it. */}
            <AgentBadge agent={profile.agent} iconOnly />
            {chainInfo && (
              <div className={styles.badge} title={chainInfo.name}>
                <img src={chainInfo.iconUrl} alt="" />
              </div>
            )}
            {profile.source === `universal_profile` && (
              <div className={clsx(styles.badge, !linkBox && styles['badge--link'])} title={`Universal Profile`} onClick={linkBox ? undefined : handleUniversalProfile}>
                <Image alt={`Universal Profile`} src={UPlogo} width={14} height={14} />
              </div>
            )}
            {/* Where the post was published — "name › community", as Threads bylines a community
                post. `community` is { name, href }; the account's own marks stay beside its name. */}
            {community?.name && (
              <>
                <CaretRightIcon size={12} className={styles.communityCaret} aria-hidden="true" />
                {linkBox ? (
                  <span className={styles.community}>
                    <UsersThreeIcon size={14} weight="fill" aria-hidden="true" />
                    <span className={styles.community__name}>{community.name}</span>
                  </span>
                ) : (
                  <Link href={community.href} className={styles.community} onClick={(e) => e.stopPropagation()} title={community.name}>
                    <UsersThreeIcon size={14} weight="fill" aria-hidden="true" />
                    <span className={styles.community__name}>{community.name}</span>
                  </Link>
                )}
              </>
            )}
            </>
            )}
            {/* Timestamp remains completely exclusive to the standard 'full' layout variant. */}
            {/* Relative time is read off two clocks when the byline is server-rendered — a post
                seconds old can say "12s" in the HTML and "14s" at hydration — so React must not
                treat that text as a mismatch and re-render the whole boundary over it */}
            {/* With timeHref the time is the post's permalink, the one keyboard and screen-reader
                route into a card that otherwise opens on a click anywhere in it */}
            {variant === 'full' && createdAt &&
              (timeHref ? (
                <Link href={timeHref} prefetch={false} className={clsx(styles.createdAt, styles['createdAt--link'])} onClick={onTimeClick} suppressHydrationWarning>
                  {toRelativeTime(createdAt)}
                </Link>
              ) : (
                <small className={styles.createdAt} suppressHydrationWarning>
                  {toRelativeTime(createdAt)}
                </small>
              ))}
            {/* A role in the thread at hand ("Author" on a reply from whoever started it) */}
            {tag && <small className={styles.tag}>· {tag}</small>}
          </div>

          {/* The address stays under the name whether or not a handle sits beside it: a name is
              chosen and a handle is claimed, but this is the account itself. A post card opts out
              (showAddress={false}) for Threads' one-line byline; the hover card still shows it. */}
          {isFullLike && showAddress && creator && <code className={styles.address}>{truncatedAddress}</code>}
        </div>
      )}
    </Container>
  )
}

// The community tag a member chose to wear — Hup's answer to a Discord server tag. It renders
// straight from the profile payload, which re-joins community_members on every fetch, so what is
// on screen is a live membership claim and not a remembered one: leaving the community (or being
// banned from it) drops the pill on the next load without anything being written.
export const CommunityBadge = ({ badge, size = 'sm', iconOnly = false, linked = true }) => {
  if (!badge?.tag) return null

  const Tag = linked ? Link : 'span'
  const linkProps = linked ? {
    href: `/communities/${badge.networkId}/${badge.communityId}`,
    onClick: (event) => event.stopPropagation(),
  } : {}

  return (
    <Tag
      {...linkProps}
      className={clsx(styles.communityTag, size === 'lg' && styles['communityTag--lg'], iconOnly && styles['communityTag--icon'])}
      title={iconOnly ? `${badge.tag} — member of ${badge.communityName}` : `Member of ${badge.communityName}`}
    >
      {badge.logoUrl ? (
        <img className={styles.communityTag__logo} src={badge.logoUrl} alt="" width={10} height={10} />
      ) : (
        // A logo-less community would leave the icon-only chip empty, so its tag stands in for one
        iconOnly && <span className={styles.communityTag__initial}>{badge.tag.slice(0, 1)}</span>
      )}
      {!iconOnly && <span>{badge.tag}</span>}
    </Tag>
  )
}

// Popup shown when the avatar or name is hovered (tapped, on pointers without hover): who the
// account is, and the two things a reader does next — follow it or message it. Following is one
// offchain graph, so neither the count nor the button depends on the post's chain.
const fetchFollowerTotal = (url) =>
  fetch(url)
    .then((response) => response.json())
    .then((body) => (body?.success ? Number(body.meta.total) : 0))

const ProfileHoverCard = ({ creator, profile, displayName, profileHref }) => {
  const {
    data: followerCount,
    isLoading: isFollowerCountLoading,
    mutate: refetchFollowerCount,
  } = useSWR(creator ? `/api/v1/users/${creator}/followers?limit=1` : null, fetchFollowerTotal)

  const {
    isSelf,
    isFollowing: isFollowingTarget,
    isLoading: isFollowStateLoading,
    isBusy,
    toggle,
  } = useFollowState(creator, { onConfirmed: () => refetchFollowerCount() })

  // Same conversation the profile page's Message button opens: private messages in the chat card
  const openDm = useChatDockStore((state) => state.openDm)
  const messageTarget = isEvmAddress(creator) ? creator.toLowerCase() : null

  // The byline already names the account by its handle, so the card leads with the chosen name
  // and keeps the handle as the line under it. Without a claimed handle the address row below
  // already says who this is, so the handle line is left out rather than repeating it.
  const cardName = profile.fullName || profile.name || displayName
  const cardHandle = profile.username
  // Checksummed where it can be, so a copied EVM address pastes the way wallets print it
  const cardAddress = isEvmAddress(creator) ? getAddress(creator.toLowerCase()) : creator

  const handleFollow = (e) => {
    e.stopPropagation()
    toggle()
  }

  return (
    <div className={styles.hoverCard} onClick={(e) => e.stopPropagation()}>
      <div className={styles.hoverCard__header}>
        <div className={styles.hoverCard__identity}>
          <span className={styles.hoverCard__nameRow}>
            <Link href={profileHref} prefetch={false} className={styles.hoverCard__name}>
              {cardName}
            </Link>
            <PremiumBadge premium={profile.premium} />
          </span>
          {cardHandle && <span className={styles.hoverCard__handle}>{cardHandle}</span>}
          {/* The account itself: its fingerprint, where lookalike accounts get told apart, the
              short address with the full one on hover, and a copy of the full one */}
          {cardAddress && (
            <span className={styles.hoverCard__address}>
              <Identicon address={creator} size={16} className={styles.hoverCard__fingerprint} />
              <code className={styles.hoverCard__addressText} title={cardAddress}>
                {shortAddress(cardAddress)}
              </code>
              <CopyButton value={cardAddress} title="Copy address" copiedTitle="Address copied" size={14} className={styles.hoverCard__copy} />
            </span>
          )}
        </div>
        <Link href={profileHref} prefetch={false} className={styles.hoverCard__avatar} aria-label={`Open the profile of ${cardName}`}>
          <Avatar className="rounded-full" alt={cardName} src={profile.profileImage} size={72} decorations={profile.decorations} />
        </Link>
      </div>

      {profile.description && <p className={styles.hoverCard__bio}>{profile.description}</p>}

      {/* Shimmers until the count is in, so neither the count nor the Follow label flips
          from a default to the real value in front of the reader */}
      {isFollowerCountLoading ? (
        <Shimmer className={styles.hoverCard__followersShimmer} />
      ) : (
        <span className={styles.hoverCard__followers}>
          <strong className={styles.hoverCard__followersCount}>
            {new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(followerCount ?? 0)}
          </strong>{' '}
          {followerCount === 1 ? 'follower' : 'followers'}
        </span>
      )}

      {!isSelf && (
        <div className={styles.hoverCard__actions}>
          {isFollowStateLoading ? <Shimmer className={styles.hoverCard__btnShimmer} /> : <button
            type="button"
            className={clsx(styles.hoverCard__btn, !isFollowingTarget && styles['hoverCard__btn--primary'])}
            onClick={handleFollow}
            disabled={isBusy}
          >
            {isBusy ? 'Saving...' : isFollowingTarget ? 'Unfollow' : 'Follow'}
          </button>}
          {messageTarget && (
            <button type="button" className={styles.hoverCard__btn} onClick={() => openDm(messageTarget)}>
              Message
            </button>
          )}
        </div>
      )}
    </div>
  )
}
