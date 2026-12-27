'use client'

/**
 * @file components/music/MusicSheet.jsx
 * @description The music player in full: the song as a record, its words, and what plays next.
 */

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'
import { Morph } from 'cube-motion/react'
import { SparkleIcon, XIcon } from '@phosphor-icons/react'
import DialogSheet from '@/components/ui/DialogSheet'
import EmptyState from '@/components/ui/EmptyState'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Shimmer from '@/components/ui/Shimmer'
import { artistPath, songPath } from '@/config/music'
import { useSong } from '@/hooks/useMusic'
import { jumpToSong, showInPlayer, shutPlayer, unqueueSong } from '@/lib/music/player'
import { comingSongs } from '@/lib/music/queue'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import { useMusicStore } from '@/stores/useMusicStore'
import { lightClass, lightStyle } from './light'
import PlayControls from './PlayControls'
import SongCover from './SongCover'
import SongHeart from './SongHeart'
import SongMenu from './SongMenu'
import SongRecord from './SongRecord'
import SongWords from './SongWords'
import VolumeLine from './VolumeLine'
import styles from './MusicSheet.module.scss'

function UpNext() {
  const queue = useMusicStore((now) => now.queue)
  const coming = comingSongs(queue)
  if (!coming.length) return <EmptyState>This is the last song. Add more with the ⋯ beside any song.</EmptyState>
  return (
    <ol className={styles.next}>
      {coming.map(({ key, song }) => (
        <li key={key} className={styles.next__row}>
          <button type="button" className={styles.next__song} onClick={() => jumpToSong(key)} aria-label={`Play ${song.title} by ${song.artist.name}`}>
            <SongCover song={song} className={styles.next__cover} />
            <span className={styles.next__words}>
              <span className={styles.next__title}>{song.title}</span>
              <span className={styles.next__artist}>{song.artist.name}</span>
            </span>
            <span className={styles.next__time}>{clock(song.seconds)}</span>
          </button>
          <button type="button" className={styles.next__take} onClick={() => unqueueSong(key)} aria-label={`Take ${song.title} out of the queue`} title="Take out">
            <XIcon size={14} weight="bold" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ol>
  )
}

function Words({ song }) {
  const { data, error, mutate } = useSong(song.id)
  // The maker of a song that is not out yet has its words already
  const words = song.words === undefined ? data?.words : song.words
  if (words !== undefined) return <SongWords words={words} language={song.language} />
  if (error)
    return (
      <EmptyState action={<button type="button" onClick={() => mutate()}>Try again</button>}>The words did not load.</EmptyState>
    )
  return (
    <Shimmer className={styles.waiting}>
      <span />
      <span />
      <span />
      <span />
    </Shimmer>
  )
}

export default function MusicSheet({ song }) {
  const sheet = useRef(null)
  const isOpen = useMusicStore((now) => now.isOpen)
  const isOn = useMusicStore(({ state }) => state === 'playing' || state === 'loading')
  const count = useMusicStore(({ queue }) => queue.order.length - queue.at - 1)
  const view = useMusicStore((now) => now.view)
  const pathname = usePathname()
  const cameFrom = useRef(pathname)

  useEffect(() => {
    if (isOpen) sheet.current.open()
    else sheet.current.close()
  }, [isOpen])

  // A link in it was followed
  useEffect(() => {
    if (cameFrom.current !== pathname) shutPlayer()
    cameFrom.current = pathname
  }, [pathname])

  return (
    <DialogSheet ref={sheet} lightDismiss className={clsx(styles.sheet, lightClass)} style={lightStyle(song.id)} aria-label="Music player" onClose={shutPlayer}>
      <DialogSheet.Header title={<Morph active={isOn} off="Paused" on="Now spinning" />} lead={<SongMenu song={song} unlisted={Boolean(song.status && song.status !== 'published')} placement="bottom-start" />} onClose={() => sheet.current.close()} />
      <DialogSheet.Body className={styles.body}>
        <div className={styles.now}>
          <SongRecord song={song} priority>
            <div className={styles.about}>
              <h3 className={styles.about__title}>
                <Link href={songPath(song.id)}>{song.title}</Link>
              </h3>
              <p className={styles.about__artist}>
                <Link href={artistPath(song.artist.id)}>{song.artist.name}</Link>
              </p>
              {song.ai && (
                <p className={styles.about__made}>
                  <SparkleIcon size={13} weight="fill" aria-hidden="true" />
                  Made with AI
                </p>
              )}
            </div>
          </SongRecord>
          <PlayControls large />
          <div className={styles.extras}>
            <SongHeart song={song} counted />
            <VolumeLine />
          </div>
        </div>

        <div className={styles.side}>
          <SegmentedControl
            as="tabs"
            size="sm"
            label="Words and queue"
            options={[
              { value: 'words', label: 'Words', id: 'player-tab-words', panelId: 'player-side' },
              { value: 'next', label: count > 0 ? `Up next · ${count}` : 'Up next', id: 'player-tab-next', panelId: 'player-side' },
            ]}
            value={view}
            onChange={showInPlayer}
            className={styles.side__tabs}
          />
          <div id="player-side" role="tabpanel" aria-labelledby={`player-tab-${view}`} className={styles.side__panel} tabIndex={view === 'words' ? 0 : undefined}>
            {view === 'words' ? <Words key={song.id} song={song} /> : <UpNext />}
          </div>
        </div>
      </DialogSheet.Body>
    </DialogSheet>
  )
}
