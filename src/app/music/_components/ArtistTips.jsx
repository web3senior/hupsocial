'use client'

/**
 * @file app/music/_components/ArtistTips.jsx
 * @description The tips an artist got, for the one who made it: what they were worth, where they go, and
 * who gave them.
 */

import useSWR from 'swr'
import { HandCoinsIcon } from '@phosphor-icons/react'
import { ContentSpinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import CopyButton from '@/components/ui/CopyButton'
import DialogSheet from '@/components/ui/DialogSheet'
import WalletKind from '@/components/WalletKind'
import { MUSIC_URL, musicRequest, useMusicSession } from '@/hooks/useMusic'
import { useWalletKind } from '@/hooks/useWalletKind'
import { shortAddress } from '@/lib/address'
import { formatRelativeTime } from '@/lib/collectionAuditFormat'
import EditorSheet from './EditorSheet'
import MusicButton from './MusicButton'
import styles from './ArtistTips.module.scss'

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const coins = new Intl.NumberFormat('en', { maximumSignificantDigits: 4 })

/**
 * @param {Object} props
 * @param {{ id: number, name: string }} props.artist
 * @param {() => void} props.onExited
 */
export default function ArtistTips({ artist, onExited }) {
  return (
    <EditorSheet
      title={
        <>
          Tips for <bdi>{artist.name}</bdi>
        </>
      }
      onExited={onExited}
    >
      {({ artists }) => {
        const own = artists.find(({ id }) => id === artist.id)
        return own ? <Tips artist={own} /> : null
      }}
    </EditorSheet>
  )
}

function Tips({ artist }) {
  const { session } = useMusicSession()
  const { data, error, mutate } = useSWR([`${MUSIC_URL}/artists/${artist.id}/earnings`, session], ([url]) => musicRequest(url, { session }))
  const to = artist.wallet ?? artist.owner
  const kind = useWalletKind(to)?.kind

  return (
    <DialogSheet.Body className={styles.body}>
      <div className={styles.total}>
        {data ? (
          <>
            <strong>{dollars.format(data.usd)}</strong>
            <span>{data.count ? `in ${data.count} ${data.count === 1 ? 'tip' : 'tips'}, by what they were worth that day` : 'No tips yet'}</span>
          </>
        ) : error ? (
          <>
            <span role="alert">{error.message}</span>
            <MusicButton onClick={() => mutate()}>Try again</MusicButton>
          </>
        ) : (
          <ContentSpinner />
        )}
      </div>

      <section className={styles.goes}>
        <div>
          <h3>Tips go to</h3>
          <p>
            {artist.wallet ? (
              <>
                The wallet you entered for <bdi>{artist.name}</bdi>
              </>
            ) : kind === 'profile' ? (
              'Your Universal Profile'
            ) : (
              'Your wallet'
            )}
          </p>
          <p className={styles.goes__address}>
            <WalletKind kind={kind} />
            <span title={to} dir="ltr">
              {shortAddress(to)}
            </span>
            <CopyButton value={to} title="Copy the address" copiedTitle="Address copied" />
          </p>
        </div>
        <MusicButton href={`/music/create?edit=${artist.id}`}>Change</MusicButton>
      </section>

      {data && (
        <section aria-labelledby="latest-tips">
          <h3 id="latest-tips">Latest tips</h3>
          {data.tips.length ? (
            <ul className={styles.tips}>
              {data.tips.map((tip) => (
                <li key={`${tip.networkId} ${tip.hash}`}>
                  <Profile creator={tip.from} variant="fullWithoutTime" hoverCard={false} />
                  <div className={styles.tips__what}>
                    <strong>
                      {coins.format(tip.amount)} {tip.symbol}
                    </strong>
                    <span>
                      {tip.usd !== null && `${dollars.format(tip.usd)} · `}
                      {formatRelativeTime(new Date(tip.sentAt * 1000))}
                    </span>
                    {tip.song && (
                      <span>
                        for “<bdi>{tip.song.title}</bdi>”
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.nothing}>
              <HandCoinsIcon size={20} aria-hidden="true" />
              Everyone can tip <bdi>{artist.name}</bdi> from its page and from its songs.
            </p>
          )}
        </section>
      )}
    </DialogSheet.Body>
  )
}
