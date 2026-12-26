'use client'

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import clsx from 'clsx'
import { CheckIcon, CornersInIcon, CornersOutIcon, PauseIcon, PlayIcon, SpeakerHighIcon, SpeakerLowIcon, SpeakerSlashIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import NativePopover from '@/components/ui/NativePopover'
import { formatVoiceDuration as formatClock } from '@/lib/voiceMessage'
import styles from './MediaVideoPlayer.module.scss'

// How long a running video is left alone before its controls fade off the picture
const IDLE_DELAY = 2600
const SEEK_STEP = 5
const RATES = [0.5, 1, 1.25, 1.5, 2]
const rateFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })
const rateLabel = (rate) => `${rateFormat.format(rate)}x`

// iPhone Safari implements the Fullscreen API for <video> only, under its own name. The player only
// ever mounts in an opened viewer, so there is always a document to ask.
const supportsFullscreen = () => document.fullscreenEnabled === true || 'webkitEnterFullscreen' in HTMLVideoElement.prototype

const stopPropagation = (event) => event.stopPropagation()

/**
 * The media viewer's video slide: the picture as large as the slide allows, with the controls and
 * the post's actions over its foot. It fills whatever box it is given. Starting, stopping and
 * placing the playhead across slides belong to the viewer, which drives the <video> through `ref`.
 * @param {Object} props
 * @param {React.Ref<HTMLVideoElement>} props.ref The video element itself.
 * @param {string[]} props.sources Gateway URLs, in the order the browser should try them.
 * @param {string} [props.poster] Still shown until the video has loaded.
 * @param {number|null} [props.ratio] Width over height. Unknown, it is read from the video itself.
 * @param {boolean} props.muted
 * @param {number} props.volume The remembered level, 0 to 1. Muting does not move it.
 * @param {Function} props.onVolumeChange The video's own `volumechange`, whichever control caused it.
 * @param {React.ReactNode} [props.badge] A label that stays on the picture when the controls fade.
 * @param {React.ReactNode} [props.actions] A row under the control bar (the post's actions).
 */
export default function MediaVideoPlayer({ ref, sources, poster, ratio = null, muted, volume, onVolumeChange, badge, actions }) {
  const rootRef = useRef(null)
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const scrubberRef = useRef(null)

  // 'idle' is a video nothing has started yet, which is not the same as one the viewer paused
  const [status, setStatus] = useState('idle')
  const [isWaiting, setIsWaiting] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const [duration, setDuration] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [rate, setRate] = useState(1)
  const [measuredRatio, setMeasuredRatio] = useState(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [isAwake, setIsAwake] = useState(true)

  const idleTimerRef = useRef(null)
  const isScrubbingRef = useRef(false)
  // Where the playhead was last asked to go while an earlier seek was still loading
  const pendingSeekRef = useRef(null)
  const didTapWakeRef = useRef(false)

  const isPlaying = status === 'playing'
  const isIdle = isPlaying && !isAwake
  const mediaRatio = ratio ?? measuredRatio

  useImperativeHandle(ref, () => videoRef.current)

  // --- Controls visibility ---
  const wake = useCallback(() => {
    // Controls somebody is using stay: a finger on the scrubber, an open menu, keyboard focus, or
    // a mouse resting on them (touch leaves :hover behind on the last thing tapped)
    const isInUse = () => {
      const controls = controlsRef.current
      if (isScrubbingRef.current) return true
      if (controls?.querySelector(':popover-open, :focus-visible')) return true
      return Boolean(controls?.matches(':hover')) && window.matchMedia('(hover: hover)').matches
    }
    const settle = () => {
      if (isInUse()) idleTimerRef.current = setTimeout(settle, IDLE_DELAY)
      else setIsAwake(false)
    }
    setIsAwake(true)
    clearTimeout(idleTimerRef.current)
    idleTimerRef.current = setTimeout(settle, IDLE_DELAY)
  }, [])

  useEffect(() => () => clearTimeout(idleTimerRef.current), [])

  // --- Playhead ---
  /* Written straight to the element: `timeupdate` fires about four times a second, which steps
     visibly on a short video, and a render per frame would be wasted on one moving bar */
  const paintProgress = useCallback(() => {
    const video = videoRef.current
    const scrubber = scrubberRef.current
    if (!video || !scrubber || !(video.duration > 0)) return
    const time = pendingSeekRef.current ?? video.currentTime
    scrubber.value = time
    scrubber.style.setProperty('--played', time / video.duration)
  }, [])

  useEffect(() => {
    if (!isPlaying || isIdle) return
    let frame = requestAnimationFrame(function tick() {
      paintProgress()
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [isPlaying, isIdle, paintProgress])

  const handleTimeUpdate = () => {
    paintProgress()
    setElapsed(Math.floor(pendingSeekRef.current ?? videoRef.current.currentTime))
  }

  const paintBuffered = () => {
    const { buffered, currentTime, duration: length } = videoRef.current
    if (!(length > 0)) return
    let end = 0
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= currentTime) end = buffered.end(i)
    }
    scrubberRef.current?.style.setProperty('--buffered', end / length)
  }

  /* One seek at a time: a drag asks for a new position on every pixel, and each is a fresh range
     request to a gateway. The latest wish waits for the seek in flight and goes out after it. */
  const seekTo = (time) => {
    const video = videoRef.current
    if (!(video?.duration > 0)) return
    const target = Math.min(video.duration, Math.max(0, time))
    if (video.seeking) pendingSeekRef.current = target
    else video.currentTime = target
    handleTimeUpdate()
  }

  const handleSeeked = () => {
    const pending = pendingSeekRef.current
    pendingSeekRef.current = null
    if (pending !== null) videoRef.current.currentTime = pending
    handleTimeUpdate()
  }

  const seekBy = (seconds) => seekTo((pendingSeekRef.current ?? videoRef.current?.currentTime ?? 0) + seconds)

  // --- Playback ---
  const play = () => {
    const video = videoRef.current
    video?.play().catch(() => setStatus(video.paused ? 'paused' : 'playing'))
  }

  const togglePlayback = () => {
    if (videoRef.current?.paused) play()
    else videoRef.current?.pause()
  }

  // Held still while its playhead is dragged, then carried on from where it was dropped
  const startScrub = () => {
    const video = videoRef.current
    if (!video) return
    const shouldResume = !video.paused
    isScrubbingRef.current = true
    video.pause()

    const finish = () => {
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      isScrubbingRef.current = false
      // The viewer may have closed under the drag, and a detached video still makes sound
      if (shouldResume && video.isConnected) play()
    }
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }

  const handlePlay = () => {
    setStatus('playing')
    wake()
  }

  const handlePause = () => {
    if (isScrubbingRef.current) return
    setStatus('paused')
    setIsWaiting(false)
  }

  const retry = () => {
    setHasFailed(false)
    // The button that was pressed goes with the message; the shortcuts need the focus kept here
    rootRef.current?.focus({ preventScroll: true })
    videoRef.current?.load()
    play()
  }

  const chooseRate = (next) => {
    const video = videoRef.current
    if (!video) return
    // Loading resets the rate to the default one, so a choice made before then has to be both
    video.defaultPlaybackRate = next
    video.playbackRate = next
  }

  /* On a touch screen the controls are hidden until asked for, so the first tap only brings them
     back. A mouse has already shown them by moving here. */
  const handleVideoPointerDown = (event) => {
    didTapWakeRef.current = event.pointerType === 'touch' && isIdle
  }

  const handleVideoClick = () => {
    if (!didTapWakeRef.current) togglePlayback()
    didTapWakeRef.current = false
  }

  // --- Sound ---
  // The sound state lives in the viewer; these move the element, and its volumechange reports back
  const toggleMute = () => {
    const video = videoRef.current
    if (video) video.muted = !video.muted
  }

  // Dragging to the bottom mutes and keeps the last level, so unmuting returns to it
  const handleVolumeInput = (event) => {
    const video = videoRef.current
    const level = Number(event.target.value)
    if (!video) return
    if (level > 0) video.volume = level
    video.muted = level === 0
  }

  // --- Fullscreen ---
  // Read from the document, not the click: Esc and the browser's own controls exit without telling us
  useEffect(() => {
    const sync = () => setIsFullscreen(document.fullscreenElement === rootRef.current)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const toggleFullscreen = () => {
    const root = rootRef.current
    if (document.fullscreenElement === root) document.exitFullscreen()
    else if (root?.requestFullscreen) root.requestFullscreen().catch(() => {})
    else videoRef.current?.webkitEnterFullscreen?.()
  }

  // --- Keyboard ---
  const handleKeyDown = (event) => {
    const { key, target } = event
    if (event.ctrlKey || event.metaKey || event.altKey || target.closest('[popover]')) return

    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      // The volume slider answers to its own arrows
      if (target.type === 'range' && target !== scrubberRef.current) return
      event.preventDefault()
      wake()
      seekBy(key === 'ArrowLeft' ? -SEEK_STEP : SEEK_STEP)
      return
    }

    // A focused button takes Space as its own press
    if (key === ' ' && target.closest('button')) return
    const shortcut = { ' ': togglePlayback, k: togglePlayback, m: toggleMute, f: toggleFullscreen }[key.toLowerCase()]
    if (!shortcut) return
    event.preventDefault()
    if (event.repeat) return
    wake()
    shortcut()
  }

  const level = muted ? 0 : volume
  const VolumeIcon = level === 0 ? SpeakerSlashIcon : level < 0.5 ? SpeakerLowIcon : SpeakerHighIcon

  return (
    <div
      ref={rootRef}
      className={clsx(styles.player, isIdle && styles['player--idle'])}
      style={mediaRatio ? { '--media-ratio': mediaRatio } : undefined}
      role="group"
      aria-label="Video player"
      // Focusable but not a tab stop: the viewer opens on it and a click lands on it, so the
      // shortcuts work without a control in focus
      tabIndex={-1}
      data-video-player=""
      onPointerMove={wake}
      onPointerDown={wake}
      onFocus={wake}
      onKeyDown={handleKeyDown}
    >
      <video
        ref={videoRef}
        className={styles.player__video}
        poster={poster}
        // The viewer starts the slide in view, which loads it; the others wait their turn
        preload="none"
        loop
        playsInline
        muted={muted}
        onPointerDown={handleVideoPointerDown}
        onClick={handleVideoClick}
        onPlay={handlePlay}
        onPause={handlePause}
        onWaiting={() => setIsWaiting(true)}
        onPlaying={() => setIsWaiting(false)}
        onCanPlay={() => setIsWaiting(false)}
        onTimeUpdate={handleTimeUpdate}
        onSeeked={handleSeeked}
        onProgress={paintBuffered}
        onDurationChange={(event) => setDuration(event.currentTarget.duration)}
        onLoadedMetadata={(event) => {
          const { videoWidth, videoHeight } = event.currentTarget
          if (videoWidth && videoHeight) setMeasuredRatio(videoWidth / videoHeight)
        }}
        onRateChange={(event) => setRate(event.currentTarget.playbackRate)}
        onVolumeChange={onVolumeChange}
        // React bubbles a <source>'s error up to here; only the last one of those is final
        onError={(event) => {
          if (event.target === event.currentTarget) setHasFailed(true)
        }}
      >
        {/* The browser moves on to the next <source> when one fails to load */}
        {sources.map((source, index) => (
          <source key={source} src={source} onError={index === sources.length - 1 ? () => setHasFailed(true) : undefined} />
        ))}
      </video>

      {hasFailed ? (
        <div className={styles.player__failed} onClick={stopPropagation}>
          <p>This video could not be loaded.</p>
          <button type="button" className={styles.player__retry} onClick={retry}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {isWaiting && (
            <span className={clsx(styles.player__status, styles['player__status--waiting'])}>
              <Spinner size={32} label="Loading video" />
            </span>
          )}
          {/* A mark, not a button: the tap goes through to the picture, which plays */}
          {status === 'paused' && (
            <span className={clsx(styles.player__status, styles['player__status--paused'])} aria-hidden="true">
              <PlayIcon size={30} weight="fill" />
            </span>
          )}
        </>
      )}

      {/* The strip behind closes the viewer on a click and slides on a drag; neither may start here */}
      <div className={styles.player__foot} data-no-drag="" onClick={stopPropagation}>
        {badge && <div className={styles.player__badge}>{badge}</div>}

        <div ref={controlsRef} className={styles.player__controls}>
          <div className={styles.player__bar}>
            <button type="button" className={styles.player__button} onClick={togglePlayback} aria-label={isPlaying ? 'Pause' : 'Play'}>
              {isPlaying ? <PauseIcon size={22} weight="fill" /> : <PlayIcon size={22} weight="fill" />}
            </button>

            <input
              ref={scrubberRef}
              type="range"
              className={styles.player__scrubber}
              min={0}
              max={Number.isFinite(duration) ? duration : 0}
              step="any"
              defaultValue={0}
              disabled={!(duration > 0) || !Number.isFinite(duration)}
              onPointerDown={startScrub}
              onInput={(event) => seekTo(Number(event.currentTarget.value))}
              aria-label="Seek"
              aria-valuetext={`${formatClock(elapsed)} of ${formatClock(duration)}`}
            />

            {/* Its place is kept while the length is unknown, so the bar does not shift under a press */}
            <span className={styles.player__time} aria-hidden="true">
              {duration > 0 && formatClock(elapsed)}
              {duration > 0 && <span className={styles.player__duration}> / {formatClock(duration)}</span>}
            </span>

            <div className={styles.player__volume}>
              <div className={styles.player__volumePanel}>
                <input
                  type="range"
                  className={styles.player__volumeSlider}
                  min={0}
                  max={1}
                  step={0.05}
                  value={level}
                  onChange={handleVolumeInput}
                  aria-label="Volume"
                  style={{ '--volume-fill': `${level * 100}%` }}
                />
              </div>
              <button type="button" className={styles.player__button} onClick={toggleMute} aria-label={level === 0 ? 'Unmute' : 'Mute'}>
                <VolumeIcon size={22} weight="fill" />
              </button>
            </div>

            <NativePopover
              placement="top-end"
              className={styles.player__rates}
              trigger={
                <button type="button" className={clsx(styles.player__button, styles['player__button--rate'])} aria-label={`Playback speed, ${rateLabel(rate)}`}>
                  {rateLabel(rate)}
                </button>
              }
            >
              {({ close }) =>
                RATES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={styles.player__rate}
                    aria-pressed={option === rate}
                    onClick={() => {
                      chooseRate(option)
                      close()
                    }}
                  >
                    {rateLabel(option)}
                    {option === rate && <CheckIcon size={16} aria-hidden="true" />}
                  </button>
                ))
              }
            </NativePopover>

            {supportsFullscreen() && (
              <button type="button" className={styles.player__button} onClick={toggleFullscreen} aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}>
                {isFullscreen ? <CornersInIcon size={22} /> : <CornersOutIcon size={22} />}
              </button>
            )}
          </div>

          {/* What these open (a composer, a menu) is still inside this player to React, and typing
              an "m" there must not mute the video */}
          {actions && (
            <div className={styles.player__actions} onKeyDown={stopPropagation}>
              {actions}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
