'use client'

/**
 * @file components/island/TvPanel.jsx
 * @description An island's TV, opened by tapping the TV on the island (IslandTv) or from the
 * island's pill (PlotPanel). Everyone watching sees the same video at the same second: the player
 * follows the island's clock (useIslandTv) and is put back when it drifts. The island's owner gets
 * the remote (play, pause, skip, the playlist, adding YouTube links), or the TV to buy when the
 * island hasn't one; anyone else signed in can report a video. While a gated event is on there,
 * only its guests watch.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { FlagIcon, LockSimpleIcon, PauseIcon, PlayIcon, PlusIcon, SkipBackIcon, SkipForwardIcon, TelevisionSimpleIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { TV_DRIFT_SECONDS, TV_PLAYLIST_MAX } from '@/config/islandTv'
import { declined, islandError, shortStep } from '@/lib/islandClient'
import { YT_STATE, loadYouTube } from '@/lib/youtubePlayer'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import IslandSheet from './IslandSheet'
import PayWith from './PayWith'
import useIslandTv from './useIslandTv'
import styles from './TvPanel.module.scss'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const SYNC_MS = 2000

/** "3:07" or "1:02:45". */
const clockText = (seconds) => {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/**
 * The player: a YouTube embed kept on the island's clock. Every couple of seconds it checks the
 * video and the second it should be at (`clock()`), and puts itself back when it's off by more
 * than TV_DRIFT_SECONDS, or paused while the TV plays. `onLength` hears each video's length.
 */
function Screen({ clock, onLength }) {
  const holder = useRef(null)
  const player = useRef(null)
  const loaded = useRef(null)
  const [failed, setFailed] = useState(false)
  const clockRef = useRef(clock)
  const lengthRef = useRef(onLength)
  useEffect(() => {
    clockRef.current = clock
    lengthRef.current = onLength
  })

  useEffect(() => {
    let gone = false
    let timer = null
    const target = document.createElement('div')
    holder.current?.appendChild(target)

    const sync = () => {
      const yt = player.current
      const now = clockRef.current()
      if (!yt?.getPlayerState || !now) return
      if (loaded.current !== now.video.id) {
        loaded.current = now.video.id
        yt.loadVideoById({ videoId: now.video.id, startSeconds: now.offset })
        if (!now.playing) yt.pauseVideo()
        return
      }
      const state = yt.getPlayerState()
      const at = yt.getCurrentTime?.() ?? 0
      const length = yt.getDuration?.() ?? 0
      if (length > 0) lengthRef.current?.(now, length)
      // Past the end of a video whose length the island doesn't know yet: it stays ended until the
      // owner's player tells the island, rather than starting over and being put back again
      if (now.playing && length > 0 && now.offset >= length - 1) {
        if (state !== YT_STATE.ended) yt.seekTo(length, true)
        return
      }
      if (now.playing) {
        if (Math.abs(at - now.offset) > TV_DRIFT_SECONDS) yt.seekTo(now.offset, true)
        if (state === YT_STATE.paused || state === YT_STATE.cued || state === YT_STATE.ended) yt.playVideo()
      } else {
        if (state === YT_STATE.playing || state === YT_STATE.buffering) yt.pauseVideo()
        if (Math.abs(at - now.offset) > TV_DRIFT_SECONDS) yt.seekTo(now.offset, true)
      }
    }

    loadYouTube()
      .then((YT) => {
        if (gone) return
        const now = clockRef.current()
        loaded.current = now?.video.id ?? null
        player.current = new YT.Player(target, {
          width: '100%',
          height: '100%',
          videoId: now?.video.id,
          playerVars: { autoplay: 1, start: Math.floor(now?.offset ?? 0), playsinline: 1, rel: 0, disablekb: 1, iv_load_policy: 3 },
          events: {
            onReady: () => {
              sync()
              timer = window.setInterval(sync, SYNC_MS)
            },
            onError: () => setFailed(true),
          },
        })
      })
      .catch(() => !gone && setFailed(true))

    return () => {
      gone = true
      window.clearInterval(timer)
      player.current?.destroy?.()
      player.current = null
      target.remove()
    }
  }, [])

  return (
    <div className={styles.tv__screen}>
      <div ref={holder} className={styles.tv__player} />
      {failed && <p className={styles.tv__fail}>This video won’t play here. It may be private or blocked outside YouTube.</p>}
    </div>
  )
}

/**
 * @param {{ open: boolean, plot: number, address?: string, owner: boolean, signIn: () => Promise<string>, buying: string|null, onBuy: () => Promise<boolean>, onExited: () => void }} props
 * `owner`: the connected wallet owns the island (its remote needs the island sign-in too).
 * `onBuy` pays for a TV and resolves true once it landed.
 */
export default function TvPanel({ open, plot, address, owner, signIn, buying, onBuy, onExited }) {
  const dialogRef = useRef(null)
  const { tv, error, loading, signedIn, control, report, clock, refresh } = useIslandTv(open ? plot : null, address, signIn)
  const [link, setLink] = useState('')
  const [working, setWorking] = useState(null)
  // Lengths already sent, so each is reported once
  const sent = useRef(new Set())
  // Ticks once a second, for the time under the title
  const [, setTick] = useState(0)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])
  useEffect(() => {
    const tick = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(tick)
  }, [])

  const close = () => dialogRef.current?.close()
  const now = clock()
  const mine = Boolean(tv?.mine)

  const act = async (action, fields, done) => {
    setWorking(action)
    try {
      await control(action, fields)
      done?.()
    } catch (caught) {
      if (!declined(caught)) toast(islandError(caught), 'error')
    } finally {
      setWorking(null)
    }
  }

  // A player fills in a length the island doesn't know yet, so the playlist moves on by itself; the
  // owner's also puts right one that's off. Only when signed in already: never a signature for this
  const onLength = (at, seconds) => {
    const known = Number(at.video.seconds) || 0
    if (!signedIn || (known && (!mine || Math.abs(known - seconds) <= 2))) return
    const key = `${at.index}:${at.video.id}`
    if (sent.current.has(key)) return
    sent.current.add(key)
    control('length', { index: at.index, video: at.video.id, seconds: Math.round(seconds) }).catch(() => {})
  }

  const buy = async () => {
    if (await onBuy()) refresh()
  }

  const ownerSignIn = () => signIn().then(() => refresh()).catch((caught) => !declined(caught) && toast(islandError(caught), 'error'))

  let body
  if (error && !tv) body = <p className={styles.tv__hint}>{islandError(error)}</p>
  else if (loading || !tv) {
    body = (
      <p className={styles.tv__hint}>
        <Spinner size={14} label="Tuning in" /> Tuning in…
      </p>
    )
  } else if (!tv.owned) {
    body = owner ? (
      <div className={styles.tv__buy}>
        <TelevisionSimpleIcon size={40} weight="duotone" aria-hidden="true" />
        <p>
          <strong>Put a TV on your island.</strong> Play YouTube videos for everyone who visits: they all watch the same moment together. Great for watch parties.
        </p>
        <div className={styles['tv__buy-row']}>
          <PayWith compact />
          <button type="button" className={styles.tv__primary} onClick={buy} disabled={Boolean(buying)}>
            {buying ? (
              <>
                <Spinner size={14} label={buying} /> {shortStep(buying)}
              </>
            ) : (
              `Buy a TV ${usd.format(tv.priceUsd)}`
            )}
          </button>
        </div>
        <small className={styles.tv__hint}>The TV stays with the island if you ever sell it.</small>
      </div>
    ) : (
      <p className={styles.tv__hint}>This island has no TV.</p>
    )
  } else if (tv.off && !mine) {
    body = <p className={styles.tv__hint}>This TV has been switched off by Hup.</p>
  } else if (tv.locked) {
    body = (
      <div className={styles.tv__locked}>
        <LockSimpleIcon size={32} weight="duotone" aria-hidden="true" />
        <p>
          <strong>{tv.event?.title}</strong> is on here now, and the TV is for its guests only.
          {tv.event?.access === 'token' ? ` Hold ${tv.event.gate?.name || 'the event’s token'} to watch.` : ' Ask the host for an invite.'}
          {!signedIn && ' Already a guest? Sign in on the island.'}
        </p>
      </div>
    )
  } else {
    body = (
      <>
        {tv.off && <p className={styles.tv__warn}>Hup switched this TV off after a report, so visitors can’t watch it. Your playlist is kept.</p>}
        {now && !tv.off ? (
          <Screen clock={clock} onLength={onLength} />
        ) : (
          <div className={clsx(styles.tv__screen, styles['tv__screen--empty'])}>
            <TelevisionSimpleIcon size={36} weight="duotone" aria-hidden="true" />
            <span>{mine ? 'Add a YouTube link below to start your TV.' : 'Nothing on right now.'}</span>
          </div>
        )}
        {now && (
          <div className={styles.tv__now}>
            <span className={clsx(styles.tv__live, !now.playing && styles['tv__live--paused'])}>{now.playing ? 'On air' : 'Paused'}</span>
            <strong className={styles.tv__title}>{now.video.title}</strong>
            <span className={styles.tv__time}>
              {clockText(now.offset)}
              {now.video.seconds > 0 && ` / ${clockText(now.video.seconds)}`}
            </span>
          </div>
        )}
        {tv.event && <p className={styles.tv__hint}>Showing for {tv.event.title}.</p>}

        {mine && (
          <>
            <div className={styles.tv__remote} role="group" aria-label="Remote">
              <button type="button" className={styles.tv__key} onClick={() => act('prev')} disabled={!now || Boolean(working)} aria-label="Previous video" title="Previous">
                <SkipBackIcon size={18} weight="fill" aria-hidden="true" />
              </button>
              <button type="button" className={clsx(styles.tv__key, styles['tv__key--main'])} onClick={() => act(now?.playing ? 'pause' : 'resume')} disabled={!now || Boolean(working)} aria-label={now?.playing ? 'Pause' : 'Play'}>
                {now?.playing ? <PauseIcon size={20} weight="fill" aria-hidden="true" /> : <PlayIcon size={20} weight="fill" aria-hidden="true" />}
              </button>
              <button type="button" className={styles.tv__key} onClick={() => act('next')} disabled={!now || Boolean(working)} aria-label="Next video" title="Next">
                <SkipForwardIcon size={18} weight="fill" aria-hidden="true" />
              </button>
            </div>

            <form
              className={styles.tv__add}
              onSubmit={(event) => {
                event.preventDefault()
                if (link.trim()) act('add', { url: link.trim() }, () => setLink(''))
              }}
            >
              <input
                className={styles.tv__input}
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="Paste a YouTube link"
                inputMode="url"
                aria-label="YouTube link"
                disabled={tv.playlist.length >= TV_PLAYLIST_MAX}
              />
              <button type="submit" className={styles.tv__primary} disabled={!link.trim() || Boolean(working)}>
                {working === 'add' ? <Spinner size={14} label="Adding" /> : <PlusIcon size={16} weight="bold" aria-hidden="true" />}
                Add
              </button>
            </form>

            {tv.playlist.length > 0 && (
              <ol className={styles.tv__list} aria-label="Playlist">
                {tv.playlist.map((video, index) => (
                  <li key={video.id} className={clsx(styles.tv__item, now?.index === index && styles['tv__item--on'])}>
                    <button type="button" className={styles['tv__item-play']} onClick={() => act('play', { index })} disabled={Boolean(working)} title="Play this now">
                      <span className={styles['tv__item-n']}>{now?.index === index ? '▶' : index + 1}</span>
                      <span className={styles['tv__item-title']}>{video.title}</span>
                      {video.seconds > 0 && <span className={styles['tv__item-length']}>{clockText(video.seconds)}</span>}
                    </button>
                    <button type="button" className={styles['tv__item-remove']} onClick={() => act('remove', { index })} disabled={Boolean(working)} aria-label={`Remove ${video.title}`}>
                      <TrashIcon size={14} weight="bold" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
            )}
            <small className={styles.tv__hint}>
              {tv.playlist.length}/{TV_PLAYLIST_MAX} videos. The playlist plays round and round for everyone on your island.
            </small>
          </>
        )}

        {owner && !mine && (
          <button type="button" className={styles.tv__secondary} onClick={ownerSignIn}>
            Sign in to use your remote
          </button>
        )}

        {!owner && now && signedIn && (
          <button
            type="button"
            className={styles.tv__report}
            onClick={() =>
              report(now.video.id)
                .then(() => toast('Thanks. Hup will take a look.', 'success'))
                .catch((caught) => toast(islandError(caught), 'error'))
            }
          >
            <FlagIcon size={14} weight="bold" aria-hidden="true" />
            Report this video
          </button>
        )}
      </>
    )
  }

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.tv} aria-label={`Island #${plot} TV`} onExited={onExited}>
      {open && (
        <>
          <header className={styles.tv__head}>
            <strong className={styles.tv__heading}>
              <TelevisionSimpleIcon size={18} weight="fill" aria-hidden="true" />
              Island #{plot} TV
            </strong>
            <button type="button" className={styles.tv__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>
          {body}
        </>
      )}
    </IslandSheet>
  )
}
