'use client'

import { Fragment, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { ArrowClockwiseIcon, EyeSlashIcon, GlobeSimpleIcon, NotePencilIcon, PencilSimpleIcon, StarIcon, TextAlignLeftIcon, TrashIcon } from '@phosphor-icons/react'
import { editSong, featureSong, postAbout } from '@/components/music/askAbout'
import { lightClass, lightStyle } from '@/components/music/light'
import { MenuRow } from '@/components/music/MusicMenu'
import PlaySign from '@/components/music/PlaySign'
import SongCover from '@/components/music/SongCover'
import SongMenu from '@/components/music/SongMenu'
import { toast } from '@/components/NextToast'
import { songPath } from '@/config/music'
import { SPOT } from '@/config/spots'
import { MUSIC_SPOTS, MUSIC_URL, toastError, useMusicRefresh, useMusicSession } from '@/hooks/useMusic'
import { spotDay, useSpotOffer } from '@/hooks/useSpots'
import { pressSong } from '@/lib/music/player'
import { startSongFrom } from '@/lib/music/songDraft'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import { useSongState } from '@/stores/useMusicStore'
import MusicButton from '../../_components/MusicButton'
import styles from './YourSong.module.scss'

const canPlay = ({ status }) => status === 'ready' || status === 'published'
const countFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

// Where a song stands
const STANDS = { making: 'Being made', ready: 'Ready', published: 'Published', failed: 'Not made', hidden: 'Taken down' }

/** What else a person should know about it, the most needed first: a small screen has no room for all. */
const moreOf = (song, mayMake) => {
  const { status, plays, likes, featuredUntil } = song
  const about = [clock(song.seconds), song.artist.name, song.album?.title].filter(Boolean)
  if (status === 'making') return ['This takes about a minute, and you can leave this page.']
  if (status === 'failed') return [song.problem, mayMake && 'You do not pay again'].filter(Boolean)
  if (status === 'hidden') return ['Nobody can hear it.']
  if (status === 'ready') return ['Only you can hear it', ...about]
  return [featuredUntil && `Featured until ${spotDay(featuredUntil)}`, plays > 0 && `${countFormat.format(plays)} ${plays === 1 ? 'play' : 'plays'}`, likes > 0 && `${countFormat.format(likes)} ${likes === 1 ? 'like' : 'likes'}`, ...about].filter(Boolean)
}

/**
 * One of your songs, from being made to being out.
 * @param {Object} props
 * @param {Object} props.song
 * @param {Object[]} props.songs All of them.
 * @param {boolean} props.isWanted The one this page was opened for.
 * @param {boolean} props.mayMake Whether another try can be started now, for what was paid already.
 * @param {() => void} props.onRemove
 */
export default function YourSong({ song, songs, isWanted, mayMake, onRemove }) {
  const router = useRouter()
  const rowRef = useRef(null)
  const menu = useRef(null)
  const { request } = useMusicSession()
  const refresh = useMusicRefresh()
  const state = useSongState(song.id)
  const { isShut } = useSpotOffer(MUSIC_SPOTS)
  const [isBusy, setIsBusy] = useState(false)
  const isPlaying = state === 'playing' || state === 'loading'
  const isOut = song.status === 'published'

  useEffect(() => {
    if (isWanted) rowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [isWanted])

  const act = async (work) => {
    if (isBusy) return
    setIsBusy(true)
    try {
      await work()
      await refresh()
    } catch (error) {
      toastError(error)
    } finally {
      setIsBusy(false)
    }
  }

  const putOut = (published) =>
    act(async () => {
      const answer = await request(`${MUSIC_URL}/songs/${song.id}`, { method: 'PATCH', body: { published } })
      if (!answer) return
      const spot = song.featuredUntil ? ` Its featured spot still ends on ${spotDay(song.featuredUntil)}.` : ''
      toast(published ? `${song.title} is published. Everyone can hear it now.` : `Only you can hear ${song.title} now.${spot}`, 'success')
    })

  const again = () =>
    act(async () => {
      const started = await request(`${MUSIC_URL}/songs`, { method: 'POST', body: { artistId: song.artist.id, title: song.title, language: song.language, words: song.words, model: song.model } })
      // The try that failed has nothing left to say
      if (started) await request(`${MUSIC_URL}/songs/${song.id}`, { method: 'DELETE' })
    })

  const change = () => {
    startSongFrom(song)
    router.push(`/music/create?artist=${song.artist.id}`)
  }

  return (
    <li ref={rowRef} className={clsx(styles.song, lightClass, isWanted && styles['song--wanted'])} style={lightStyle(song.id)} onContextMenu={(event) => menu.current?.openAt(event)}>
      <button
        type="button"
        className={styles.song__play}
        onClick={() => pressSong(song, songs.filter(canPlay))}
        disabled={!canPlay(song)}
        aria-label={canPlay(song) ? `${isPlaying ? 'Pause' : 'Play'} ${song.title}` : song.title}
      >
        <SongCover song={song} className={styles.song__cover} />
        {(canPlay(song) || song.status === 'making') && (
          <span className={styles.song__icon}>
            <PlaySign state={song.status === 'making' ? 'loading' : state} size={20} />
          </span>
        )}
      </button>

      <div className={styles.song__words}>
        {isOut ? <Link href={songPath(song.id)}>{song.title}</Link> : <strong>{song.title}</strong>}
        <p className={styles.song__stand} data-status={song.status} role={song.status === 'making' ? 'status' : undefined}>
          <strong>{STANDS[song.status]}</strong>
          {moreOf(song, mayMake).map((words, place) => (
            <Fragment key={place}>
              {' · '}
              <bdi>{words}</bdi>
            </Fragment>
          ))}
        </p>
      </div>

      <div className={styles.song__actions}>
        {song.status === 'ready' && (
          <MusicButton Icon={GlobeSimpleIcon} strong busy={isBusy} onClick={() => putOut(true)}>
            Publish
          </MusicButton>
        )}
        {song.status === 'failed' && (
          <>
            {mayMake && (
              <MusicButton Icon={ArrowClockwiseIcon} strong busy={isBusy} onClick={again}>
                Try again
              </MusicButton>
            )}
            <MusicButton Icon={TextAlignLeftIcon} onClick={change}>
              Change it
            </MusicButton>
          </>
        )}
      </div>
      {isOut && (
        // On a phone these are in the menu only
        <div className={styles.song__more}>
          {!isShut && (
            <MusicButton Icon={StarIcon} onClick={() => featureSong(song)}>
              {song.featuredUntil ? `Add ${SPOT.days} days` : 'Feature'}
            </MusicButton>
          )}
          <MusicButton Icon={NotePencilIcon} onClick={() => postAbout(song)}>
            Post about it
          </MusicButton>
        </div>
      )}
      {canPlay(song) && (
        <button type="button" className={styles.song__tool} onClick={() => editSong(song)} aria-label={`Edit ${song.title}`} title="Edit">
          <PencilSimpleIcon size={18} aria-hidden="true" />
        </button>
      )}
      {canPlay(song) ? (
        <SongMenu
          ref={menu}
          song={song}
          unlisted={!isOut}
          own={
            <>
              {isOut && <MenuRow Icon={EyeSlashIcon} label="Unpublish" onPress={() => putOut(false)} />}
              <MenuRow Icon={TrashIcon} label="Delete" danger onPress={onRemove} />
            </>
          }
        />
      ) : (
        song.status !== 'making' && (
          <button type="button" className={styles.song__tool} onClick={onRemove} aria-label={`Delete ${song.title}`} title="Delete">
            <TrashIcon size={18} aria-hidden="true" />
          </button>
        )
      )}
    </li>
  )
}
