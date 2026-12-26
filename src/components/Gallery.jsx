'use client'

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useId } from 'react'
import { createPortal } from 'react-dom'
import dynamic from 'next/dynamic'
import clsx from 'clsx'
import useEmblaCarousel from 'embla-carousel-react'
import { ArrowLeftIcon, ArrowRightIcon, CaretLeftIcon, CaretRightIcon, CornersOutIcon, PauseIcon, PlayIcon, SparkleIcon, SpeakerHighIcon, SpeakerSlashIcon, XIcon } from '@phosphor-icons/react'
import styles from './Gallery.module.scss'
import NativeDialog from '@/components/ui/NativeDialog'
import MediaLikes from './MediaLikes'
import MediaVideoPlayer from './MediaVideoPlayer'
import { ContentSpinner } from '@/components/Loading'
import useMediaZoom from '@/hooks/useMediaZoom'
import useMediaQuery from '@/hooks/useMediaQuery'
import useStoredChoice from '@/hooks/useStoredChoice'
import { primaryGateway } from '@/lib/ipfsGateways'
import { resolveIPFSUrl, resolveIPFSImageUrl, resolveStorageStreamUrls } from '@/lib/storageHelper'
import { DEFAULT_SOUND_PREFS, loadSoundPrefs, saveSoundPrefs } from '@/lib/soundPrefs'
import { useAutoplayPreference } from '@/hooks/useAutoplayPreference'

// Reserve the media's natural ratio so the whole image is always visible
// (X-style, no cropping); max-height in CSS keeps very tall assets in check.
const getAspectRatio = (item) => {
  if (item?.width && item?.height) {
    return item.width / item.height
  }
  // Unknown dimensions: let the media size itself naturally after load
  return null
}

// GIFs are pinned like any other image, so the mime type is the only marker.
// Items stored before mimeType was recorded simply keep animating.
const isGif = (item) => item?.mimeType === 'image/gif'

// Only assets that go through a compression proxy can be served as a still first
// frame — a GIF hotlinked from an external URL has no paused rendition to show.
const supportsStill = (item) => Boolean(item?.cid) && !item.cid.startsWith('http')

// Long enough that a pointer passing over the feed on its way elsewhere opens nothing
const HOVER_PREVIEW_DELAY = 450
// Gap between the feed column and the preview, and the margin kept from the viewport edge
const HOVER_PREVIEW_GAP = 16
// Below this much room beside the feed the preview gives up on the side and centers instead
const HOVER_PREVIEW_MIN_ROOM = 240

/* Threads' media viewer: on a screen wide enough for both, the post and its replies sit in a
   column beside the media. Narrower screens keep the media alone, full screen. */
const SIDE_PANEL_QUERY = '(min-width: 1024px)'
const SIDE_PANEL_CHOICES = ['shown', 'hidden']

/* Loaded with the first viewer that shows it: it carries the post, its replies and the reply
   composer, none of which a feed card needs before then. Post renders this gallery, so a static
   import of a panel that renders Post would also tie the two modules into a cycle. */
const MediaPostPanel = dynamic(() => import('./MediaPostPanel'), { loading: () => <ContentSpinner /> })
// The post's actions over a video, loaded the same way and for the same reasons
const MediaPostActions = dynamic(() => import('./MediaPostActions'))

const AiBadge = ({ className }) => (
  <span className={clsx(styles.aiBadge, className)}>
    <SparkleIcon size={12} weight="fill" />
    Made with AI
  </span>
)

/**
 * @param {Object} props
 * @param {Array} props.data The post's media items.
 * @param {boolean} [props.priority] Feed hint for how the inline media loads. `true` (a card at
 *   the top of a feed) fetches the first item eagerly at high priority, as the LCP candidate.
 *   `false` (any card further down) lazy-loads everything, so offscreen cards stop competing with
 *   the top of the page. Left unset, the browser's default heuristics decide.
 * @param {Object|null} [props.post] The post these media belong to (the original behind a
 *   repost). Given, the lightbox shows the post and its replies beside the media on wide screens.
 */
export default function MediaGallery({ data = [], priority, post = null }) {
  // State for gallery behavior
  const autoplay = useAutoplayPreference()
  /* Keyed by index and fed by the elements' own play/pause events, so the play button reflects
     what each video is actually doing rather than what we last asked it to do. */
  const [playingVideos, setPlayingVideos] = useState({})
  /* Which inline players have rendered real frames — the still stays over the box until then.
     Keyed by index like playingVideos, and never unset: a paused player shows its own frame. */
  const [startedVideos, setStartedVideos] = useState({})
  /* Which stills have arrived (or failed), so the loading sweep stops with the download */
  const [loadedStills, setLoadedStills] = useState({})
  const [isMuted, setIsMuted] = useState(true)
  // The ref feeds elements as they mount; the state drives the slider
  const [volume, setVolume] = useState(DEFAULT_SOUND_PREFS.volume)
  const volumeRef = useRef(DEFAULT_SOUND_PREFS.volume)
  const [revealedItems, setRevealedItems] = useState({})
  // GIFs open paused on their first frame; these track which ones the reader started
  const [playingGifs, setPlayingGifs] = useState({})
  const [loadingGifs, setLoadingGifs] = useState({})

  // State for Lightbox (Maximize)
  const [selectedIndex, setSelectedIndex] = useState(null)

  /* The lightbox's side column. The reader's hide/show choice is a habit, not a per-post thing,
     so it is remembered across posts and visits. */
  const isWideViewer = useMediaQuery(SIDE_PANEL_QUERY)
  const [panelChoice, setPanelChoice] = useStoredChoice('media-viewer-panel', SIDE_PANEL_CHOICES)
  const hasSidePanel = Boolean(post) && isWideViewer
  const isPanelShown = hasSidePanel && panelChoice === 'shown'
  const panelId = useId()
  /* The lightbox mounts with its first open and then stays, so the exit fade still plays on
     close. A card that is never opened (most of a feed) carries no dialog at all, and the portal
     to <body> only ever runs in the browser. */
  const [hasLightbox, setHasLightbox] = useState(false)

  const videoRefs = useRef([])
  // The lightbox renders a second <video> per slide; these are kept apart from the inline
  // players so handing playback from one to the other is explicit rather than accidental.
  const lightboxVideoRefs = useRef([])
  const GATEWAY_URL = primaryGateway()

  /* Hover preview: the media enlarged beside the feed column while a mouse rests on it.
     `hoverIndex` drives the open state; `previewIndex` holds the content and is only replaced
     on the next open, so the panel keeps its media through the exit fade. */
  const [hoverIndex, setHoverIndex] = useState(null)
  const [previewIndex, setPreviewIndex] = useState(null)
  const hoverPreviewRef = useRef(null)
  const hoverPreviewVideoRef = useRef(null)
  const hoverTimerRef = useRef(null)
  const hoverAnchorRef = useRef(null)
  const hoverMediaRef = useRef(null)

  const visualData = data.filter((item) => item.type !== 'audio' && item.type !== 'file')
  const audioData = data.filter((item) => item.type === 'audio')
  const fileData = data.filter((item) => item.type === 'file')
  const isCarousel = visualData.length > 1
  const isLightboxOpen = selectedIndex !== null

  // Main inline carousel (embla)
  const [emblaRef, emblaApi] = useEmblaCarousel({
    active: isCarousel,
    align: 'start',
    containScroll: 'trimSnaps',
    dragFree: true,
    // Dragging the volume slider must not swipe the carousel along with it
    watchDrag: (_, event) => !event.target.closest?.('[data-no-drag]'),
  })

  /* Restore the persisted volume after mount (post-hydration, so SSR markup stays in sync). The
     mute flag is deliberately not restored: feed videos autoplay, and they always do so muted —
     a remembered unmute would have every card scrolling into view start talking. */
  useEffect(() => {
    const prefs = loadSoundPrefs()
    volumeRef.current = prefs.volume
    setVolume(prefs.volume)
    videoRefs.current.forEach((video) => {
      if (video) video.volume = prefs.volume
    })
  }, [])

  // Apply the remembered volume to media elements as they mount
  const applyStoredVolume = (el) => {
    if (el) el.volume = volumeRef.current
  }

  const persistSoundPrefs = (muted) => saveSoundPrefs({ volume: volumeRef.current, muted })

  const toggleMute = (e) => {
    e.stopPropagation()
    const nextMuted = !isMuted
    setIsMuted(nextMuted)
    persistSoundPrefs(nextMuted)
  }

  /* The inline volume slider. Dragging to the bottom mutes but keeps the last audible level, so
     the toggle brings the sound back where it was rather than at zero. */
  const handleVolumeSlide = (e) => {
    const level = Number(e.target.value)
    const nextMuted = level === 0
    if (!nextMuted) {
      volumeRef.current = level
      setVolume(level)
      videoRefs.current.forEach((video) => {
        if (video) video.volume = level
      })
    }
    setIsMuted(nextMuted)
    persistSoundPrefs(nextMuted)
  }

  // Fired by the lightbox video, whichever control moved it — keep every player in sync
  const handleVideoVolumeChange = (e) => {
    const video = e.currentTarget
    volumeRef.current = video.volume
    setVolume(video.volume)
    setIsMuted(video.muted)
    saveSoundPrefs({ volume: video.volume, muted: video.muted })
  }

  // Audio tracks share the volume preference but not the global video mute
  const handleAudioVolumeChange = (e) => {
    volumeRef.current = e.currentTarget.volume
    persistSoundPrefs(isMuted)
  }

  // Lightbox Carousel (native scroll-snap)
  const lightboxDialogRef = useRef(null)
  const lightboxRef = useRef(null)
  const lightboxScrollRef = useRef(null)
  const lightboxSlideRefs = useRef([])

  // Pinch / wheel / double-tap zoom on the image currently filling the lightbox.
  // Videos have controls of their own, so they are left out of the gesture layer.
  const zoom = useMediaZoom({
    containerRef: lightboxRef,
    enabled: isLightboxOpen && visualData[selectedIndex]?.type !== 'video',
    resetKey: selectedIndex,
  })

  const scrollLightboxTo = (index, behavior = 'smooth') => {
    const container = lightboxScrollRef.current
    const slide = lightboxSlideRefs.current[index]
    if (container && slide) {
      container.scrollTo({ left: slide.offsetLeft, behavior })
    }
  }

  // Mouse-drag-to-scroll for the lightbox (touch scrolls natively). Uses
  // window-level listeners while dragging so a click that follows a real
  // drag can be swallowed without disturbing normal tap-to-close/tap-to-nav.
  const attachDragScroll = (el) => {
    if (!el) return () => {}
    let isDown = false
    let dragged = false
    let startX = 0
    let startScroll = 0

    const onMove = (e) => {
      if (!isDown) return
      const dx = e.clientX - startX
      if (Math.abs(dx) > 5) dragged = true
      el.scrollLeft = startScroll - dx
    }
    const onUp = () => {
      if (!isDown) return
      isDown = false
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      if (dragged) {
        const suppressClick = (ev) => {
          ev.stopPropagation()
          ev.preventDefault()
          el.removeEventListener('click', suppressClick, true)
        }
        el.addEventListener('click', suppressClick, true)
      }
    }
    const onDown = (e) => {
      if (e.pointerType === 'touch') return // let native touch scrolling handle this
      if (e.target.closest('[data-no-drag]')) return // a drag on a video's controls is theirs
      if (zoom.zoomedRef.current) return // a zoomed image pans instead of scrolling the strip
      isDown = true
      dragged = false
      startX = e.clientX
      startScroll = el.scrollLeft
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    }

    el.addEventListener('pointerdown', onDown)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }

  /* The lightbox is a NativeDialog so it renders in the top layer — as a fixed overlay inside
     the post it was trapped by any transformed ancestor (the post column) and covered only that
     box. The dialog also owns the page-scroll lock and Escape. Declared before the effect below
     so the strip is laid out (not display: none) by the time it scrolls to the opened slide. */
  useEffect(() => {
    if (!isLightboxOpen) {
      lightboxDialogRef.current?.close()
      return
    }
    lightboxDialogRef.current?.open()
    /* A dialog focuses its first button, which here is Close, so Space would shut the viewer. An
       opened video takes the focus instead, and its shortcuts work from the start. */
    lightboxVideoRefs.current[selectedIndex]?.closest('[data-video-player]')?.focus({ preventScroll: true })
    // Only on opening: a later slide must not pull the focus off the arrow that brought it in
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLightboxOpen])

  // Jump to the opened slide instantly, then track index as the user swipes
  useEffect(() => {
    if (!isLightboxOpen) return
    scrollLightboxTo(selectedIndex, 'auto')

    const container = lightboxScrollRef.current
    if (!container) return

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setSelectedIndex(Number(entry.target.dataset.index))
          }
        })
      },
      { root: container, threshold: 0.6 }
    )
    lightboxSlideRefs.current.forEach((slide) => slide && observer.observe(slide))
    const detachDrag = attachDragScroll(container)
    return () => {
      observer.disconnect()
      detachDrag()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLightboxOpen])

  const handlePrev = (e) => {
    e.stopPropagation()
    zoom.reset(false) // release the frozen scroller before moving the strip
    scrollLightboxTo((selectedIndex - 1 + visualData.length) % visualData.length)
  }

  const handleNext = (e) => {
    e.stopPropagation()
    zoom.reset(false)
    scrollLightboxTo((selectedIndex + 1) % visualData.length)
  }

  /* The slides are as wide as the room the side column leaves, so showing or hiding it (or a
     resize across the breakpoint) changes every offset in the strip. Put the open slide back
     before paint rather than trusting each browser to re-snap. */
  useLayoutEffect(() => {
    if (selectedIndex === null) return
    zoom.reset(false)
    scrollLightboxTo(selectedIndex, 'auto')
    // Only a change of layout moves the strip; a change of slide already scrolled it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPanelShown])

  const togglePanel = (e) => {
    // The media area behind closes the viewer on click
    e.stopPropagation()
    setPanelChoice(isPanelShown ? 'hidden' : 'shown')
  }

  // Video visibility observer. Scrolling a video out of view always pauses it — a player the
  // reader can no longer see should not keep running — and scrolling one in starts it muted,
  // unless the reader turned autoplay off in Settings.
  useEffect(() => {
    const observerOptions = { threshold: 0.6 }
    const handleIntersection = (entries) => {
      entries.forEach((entry) => {
        const video = entry.target
        if (entry.isIntersecting) {
          if (!autoplay) return
          /* A card the reader unmuted earlier may come back into view without a fresh tap, and
             browsers refuse autoplay with sound then — fall back to muted rather than a still */
          video.play().catch((error) => {
            if (error?.name !== 'NotAllowedError' || video.muted) return
            setIsMuted(true)
            video.muted = true
            video.play().catch(() => {})
          })
        } else {
          video.pause()
        }
      })
    }
    const observer = new IntersectionObserver(handleIntersection, observerOptions)
    videoRefs.current.forEach((video) => {
      if (video) observer.observe(video)
    })
    return () => observer.disconnect()
  }, [data, autoplay])

  const handleReveal = (index, e) => {
    e.stopPropagation()
    setRevealedItems((prev) => ({ ...prev, [index]: true }))
  }


  /* One player at a time. Opening the lightbox silences every inline card — otherwise the
     card keeps running (audibly, once unmuted) underneath the modal — and only the slide
     in view plays, picking up from wherever its inline twin had got to. */
  useEffect(() => {
    if (!isLightboxOpen) return
    videoRefs.current.forEach((video) => video && video.pause())
    lightboxVideoRefs.current.forEach((video, i) => {
      if (!video) return
      if (i !== selectedIndex) {
        video.pause()
        return
      }
      const inline = videoRefs.current[i]
      if (inline && Number.isFinite(inline.currentTime)) video.currentTime = inline.currentTime
      video.play().catch(() => {})
    })
  }, [isLightboxOpen, selectedIndex])

  const openLightbox = (index, e) => {
    /* Fired from inside the card, whose own click would otherwise open the post */
    e.stopPropagation()
    hideHoverPreview()
    setHasLightbox(true)
    setSelectedIndex(index)
  }

  const closeLightbox = () => lightboxDialogRef.current?.close()

  // Every close path (X, backdrop, Escape) ends in the dialog's close event
  const handleLightboxClosed = () => {
    /* Carry the position (and whether it was running) back to the inline card, so closing
       the modal continues the same video rather than restarting it or leaving two running. */
    if (selectedIndex !== null) {
      const fullscreen = lightboxVideoRefs.current[selectedIndex]
      const inline = videoRefs.current[selectedIndex]
      if (fullscreen && inline) {
        inline.currentTime = fullscreen.currentTime
        if (!fullscreen.paused) inline.play().catch(() => {})
      }
      lightboxVideoRefs.current.forEach((video) => video && video.pause())
    }
    setSelectedIndex(null)
  }

  const hideHoverPreview = useCallback(() => {
    clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = null
    setHoverIndex(null)
  }, [])

  // A video the reader is already watching in the card needs no enlarged copy over it
  const isInlineVideoPlaying = (index) => {
    const video = videoRefs.current[index]
    return Boolean(video) && !video.paused
  }

  const scheduleHoverPreview = (index, e) => {
    // Touch and pen have no resting hover — a tap would flash the preview over its own action
    if (e.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return
    const item = visualData[index]
    if (isLightboxOpen || (item?.spoiler && !revealedItems[index]) || isInlineVideoPlaying(index)) return
    /* Posts span the feed column and mark themselves, so their right edge is the feed's; a
       gallery outside one hangs the preview off the media itself */
    hoverAnchorRef.current = e.currentTarget.closest('[data-media-anchor]') || e.currentTarget
    hoverMediaRef.current = e.currentTarget
    clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null
      // Autoplay may have started it during the delay
      if (isInlineVideoPlaying(index)) return
      setPreviewIndex(index)
      setHoverIndex(index)
    }, HOVER_PREVIEW_DELAY)
  }

  /* Stuck to the feed column's right edge, sized to the room between it and the viewport edge,
     with its top level with the hovered media — clamped so it never runs off the top or bottom.
     Without enough room (a narrow window) it centers over the page instead. Runs once before
     opening (width) and again once open (height is only measurable then, and again when the
     media loads, since an asset of unknown ratio only takes its size at that point). */
  const positionHoverPreview = useCallback(() => {
    const panel = hoverPreviewRef.current
    const anchor = hoverAnchorRef.current
    if (!panel || !anchor) return
    // clientWidth, not innerWidth: the latter counts the page scrollbar
    const viewportWidth = document.documentElement.clientWidth
    const edge = anchor.getBoundingClientRect().right
    const room = viewportWidth - edge - HOVER_PREVIEW_GAP * 2
    const beside = room >= HOVER_PREVIEW_MIN_ROOM
    panel.dataset.side = beside ? 'feed' : 'center'
    if (!beside) {
      panel.style.removeProperty('--preview-room')
      panel.style.left = ''
      panel.style.top = ''
      return
    }
    panel.style.setProperty('--preview-room', `${room}px`)
    panel.style.left = `${edge + HOVER_PREVIEW_GAP}px`
    const mediaTop = hoverMediaRef.current?.getBoundingClientRect().top ?? HOVER_PREVIEW_GAP
    const lowest = window.innerHeight - panel.offsetHeight - HOVER_PREVIEW_GAP
    panel.style.top = `${Math.max(HOVER_PREVIEW_GAP, Math.min(mediaTop, lowest))}px`
  }, [])

  /* The panel is inert, so the card under it keeps its hover and its clicks; a press or a
     scroll means the reader has moved on from looking, and the preview gets out of the way */
  useEffect(() => {
    const panel = hoverPreviewRef.current
    if (!panel) return
    if (hoverIndex === null) {
      if (panel.matches(':popover-open')) panel.hidePopover()
      hoverPreviewVideoRef.current?.pause()
      return
    }
    if (!panel.matches(':popover-open')) {
      positionHoverPreview()
      panel.showPopover()
      positionHoverPreview()
    }
    const video = hoverPreviewVideoRef.current
    if (video) {
      const inline = videoRefs.current[hoverIndex]
      if (inline && Number.isFinite(inline.currentTime)) video.currentTime = inline.currentTime
      video.play().catch(() => {})
    }
    window.addEventListener('scroll', hideHoverPreview, { capture: true, passive: true })
    return () => window.removeEventListener('scroll', hideHoverPreview, { capture: true })
  }, [hoverIndex, hideHoverPreview, positionHoverPreview])

  useEffect(() => () => clearTimeout(hoverTimerRef.current), [])

  const toggleInlinePlayback = (index, e) => {
    /* The post behind the gallery opens on click — starting a video should not */
    e.stopPropagation()
    const video = videoRefs.current[index]
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }

  if (!data.length) return null

  /* `still` asks the compression proxy for the first frame only — the paused
     rendition of an animated GIF, and a lighter download than the animated one */
  const resolveUrl = (item, still = false) => {
    const imageOptions = still ? { still: true } : {}
    /* Hup-hosted media is a plain URL even when the post tagged it IPFS */
    if (item?.cid?.startsWith('http')) return item.cid
    if (item?.storage === 'IPFS') {
      /* Images go through the sharp compression proxy; video/audio keep native gateway streaming */
      if (item.type === 'video' || item.type === 'audio') return resolveIPFSUrl(item.cid)
      return resolveIPFSImageUrl(item.cid, imageOptions)
    }
    if (item.cid) {
      if (item.type === 'video' || item.type === 'audio') return `${GATEWAY_URL}${item.cid}`
      return resolveIPFSImageUrl(item.cid, imageOptions)
    }
    return ''
  }

  /* Videos pinned since posters shipped carry their own still CID. Older ones have none, and
     fall back to the browser's default behaviour of showing the first decoded frame. */
  const resolvePosterUrl = (item) => {
    if (item?.type !== 'video' || !item?.poster) return undefined
    if (item.poster.startsWith('http')) return item.poster
    return resolveIPFSImageUrl(item.poster, { width: 640 })
  }

  /* Gateway URLs for a video in the order the browser should try them — the range-capable one
     first (see resolveIPFSStreamUrls), the rest as fallbacks should it fail to load */
  const resolveVideoSources = (item) => {
    const cid = item?.cid || ''
    if (!cid) return []
    if (cid.startsWith('http')) return [cid]
    return resolveStorageStreamUrls(cid.startsWith('ipfs://') ? cid : `ipfs://${cid}`)
  }

  /* The inline preview is a data URL the composer put in the post (see lib/videoPoster). Post
     content is authored by anyone, so only accept an embedded image — never a remote URL that
     would make every reader's browser call out to a host of the author's choosing. */
  const resolvePreview = (item) =>
    typeof item?.preview === 'string' && item.preview.startsWith('data:image/') && item.preview.length <= 8192
      ? item.preview
      : undefined

  const toggleGif = (index, item, e) => {
    e.stopPropagation()
    if (playingGifs[index]) {
      setPlayingGifs((prev) => ({ ...prev, [index]: false }))
      return
    }
    // Fetch the animated rendition before swapping the src, otherwise the tile
    // blanks out for as long as the (much heavier) animation takes to arrive
    setLoadingGifs((prev) => ({ ...prev, [index]: true }))
    const preload = new Image()
    const play = () => {
      setLoadingGifs((prev) => ({ ...prev, [index]: false }))
      setPlayingGifs((prev) => ({ ...prev, [index]: true }))
    }
    preload.onload = play
    preload.onerror = play // let the <img> surface the failure itself
    preload.src = resolveUrl(item)
  }

  // Helper to render visual media content (image / video only)
  const renderMedia = (item, i, isFullscreen = false) => {
    const isVideo = item.type === 'video'
    // Inline GIFs stay on their first frame until played; fullscreen always animates
    const isPaused = isGif(item) && supportsStill(item) && !isFullscreen && !playingGifs[i]
    const url = resolveUrl(item, isPaused)
    const isBlurred = item.spoiler && !revealedItems[i] && !isFullscreen
    // Only the image on the visible lightbox slide carries the zoom transform
    const isZoomTarget = isFullscreen && !isVideo && i === selectedIndex

    /* An inline card has no control bar, so without this a reader whose autoplay is off would be
       looking at a still frame with no way to start it. */
    const showPlayButton = isVideo && !isBlurred && !playingVideos[i]
    const posterUrl = isVideo ? resolvePosterUrl(item) : undefined
    const preview = isVideo ? resolvePreview(item) : undefined
    /* The still is an <img> of our own over the inline player, not just the `poster` attribute.
       A <video> paints nothing until its poster has downloaded — a separate request through the
       gateway proxy — so the card was a blank box for that long (white, in light mode), and Safari
       drops the poster the moment loading starts. Our image sits on the blurred inline preview
       while it travels, and stays until real frames render. */
    const showStill = isVideo && !startedVideos[i]
    const isAwaitingStill = showStill && Boolean(posterUrl) && !preview && !loadedStills[i]
    const blur = isBlurred ? 'blur(40px)' : 'none'
    const markStillLoaded = () => setLoadedStills((previous) => (previous[i] ? previous : { ...previous, [i]: true }))
    /* Only the first item of a top-of-feed card is an LCP candidate. High priority on every card's
       media made twenty posters fight the top of the page for bandwidth, so the rest load lazily
       and at normal priority once the reader nears them. The lightbox keeps browser defaults. */
    const isPriorityItem = priority === true && i === 0
    const inlineLoading = isFullscreen || priority === undefined ? {} : isPriorityItem ? { loading: 'eager', fetchPriority: 'high' } : { loading: 'lazy' }

    return (
      <div
        className={styles.mediaContainer}
        data-video={isVideo ? '' : undefined}
        data-fullscreen={isFullscreen ? '' : undefined}
        data-loading={isAwaitingStill ? '' : undefined}
      >
        {isVideo ? (
          <video
            ref={(el) => {
              videoRefs.current[i] = el
              applyStoredVolume(el)
            }}
            poster={posterUrl}
            /* In-feed players are started by the visibility observer, so there is nothing to
               gain from buffering ahead of that — the poster is what the card shows until then. */
            preload="none"
            loop
            muted={isMuted}
            onPlay={() => {
              setPlayingVideos((previous) => ({ ...previous, [i]: true }))
              // Started under an open preview (autoplay, keyboard) — the card takes over
              if (hoverIndex === i) hideHoverPreview()
            }}
            onPause={() => setPlayingVideos((previous) => ({ ...previous, [i]: false }))}
            /* `playing`, not `play`: the first fires once frames are actually being rendered,
               which is the moment the still can go without a blank in between */
            onPlaying={() => setStartedVideos((previous) => (previous[i] ? previous : { ...previous, [i]: true }))}
            playsInline
            className={styles.videoPlayer}
            style={{ filter: blur }}
          >
            {/* The browser moves on to the next <source> when one fails to load */}
            {resolveVideoSources(item).map((source) => (
              <source key={source} src={source} />
            ))}
          </video>
        ) : (
          <img
            ref={isZoomTarget ? zoom.targetRef : undefined}
            src={url}
            alt={item.alt || `Gallery item ${i}`}
            className={isFullscreen ? styles.fullscreenImage : styles.displayImage}
            style={{ filter: isBlurred ? 'blur(40px)' : 'none', ...(isZoomTarget ? zoom.style : null) }}
            {...inlineLoading}
            decoding="async"
            draggable={false}
          />
        )}
        {showStill && (
          <div className={styles.videoStill} aria-hidden="true" style={{ filter: blur }}>
            {preview && <img className={styles.videoStill__preview} src={preview} alt="" draggable={false} />}
            {posterUrl && (
              <img
                className={styles.videoStill__poster}
                src={posterUrl}
                alt=""
                {...(priority === undefined ? { loading: 'eager', fetchPriority: 'high' } : inlineLoading)}
                decoding="async"
                draggable={false}
                onLoad={markStillLoaded}
                onError={markStillLoaded}
              />
            )}
          </div>
        )}
        {showPlayButton && (
          <button
            type="button"
            className={styles.playOverlay}
            aria-label="Play video"
            onClick={(e) => toggleInlinePlayback(i, e)}
          >
            <span className={styles.playOverlay__icon}>
              <PlayIcon size={26} weight="fill" />
            </span>
          </button>
        )}
        {isBlurred && (
          <div className={styles.spoilerOverlay} onClick={(e) => handleReveal(i, e)}>
            <span>Spoiler</span>
          </div>
        )}
        {/* Set at upload from the file's own Content Credentials (see lib/aiProvenance) — this
            reports what the asset declared about itself, so it is never on a post that did not
            arrive carrying it, and never absent from one that did */}
        {item.aiGenerated && <AiBadge />}
      </div>
    )
  }

  // A video slide of the lightbox. Its element is driven from here (opening, swiping, closing);
  // everything the reader presses on it belongs to the player.
  const renderVideoSlide = (item, i) => (
    <MediaVideoPlayer
      ref={(el) => {
        lightboxVideoRefs.current[i] = el
        applyStoredVolume(el)
      }}
      sources={resolveVideoSources(item)}
      poster={resolvePosterUrl(item)}
      ratio={getAspectRatio(item)}
      muted={isMuted}
      volume={volume}
      onVolumeChange={handleVideoVolumeChange}
      badge={item.aiGenerated && <AiBadge className={styles['aiBadge--static']} />}
      actions={i === selectedIndex && post?.id != null && post.network_id != null && <MediaPostActions post={post} />}
    />
  )

  return (
    <div className={styles.galleryWrapper}>
      {visualData.length > 0 && (
        <div
          className={isCarousel ? styles.embla : styles.singleView}
          ref={isCarousel ? emblaRef : null}
          // Lets a host restyle the strip without reaching into this module (a post bleeds it to the card edge)
          data-carousel={isCarousel ? '' : undefined}
        >
          <div className={isCarousel ? styles.embla__container : styles.singleContainer}>
            {visualData.map((item, i) => (
              <div
                key={`${item.cid}-${i}`}
                className={isCarousel ? styles.embla__slide : styles.singleSlide}
              >
                <div
                  className={styles.mediaItem}
                  style={!isCarousel && getAspectRatio(item) ? { '--media-ratio': getAspectRatio(item) } : undefined}
                  /* Lets the stylesheet size a video's box from the ratio alone, so it is the
                     same size before and after the still arrives */
                  data-ratio={!isCarousel && getAspectRatio(item) ? '' : undefined}
                  /* An image maximises on tap. A video plays or pauses instead — the control bar's
                     maximise button is the way into the lightbox for it. */
                  onClick={(e) => (item.type === 'video' ? toggleInlinePlayback(i, e) : openLightbox(i, e))}
                  onPointerEnter={(e) => scheduleHoverPreview(i, e)}
                  onPointerLeave={hideHoverPreview}
                  onPointerDown={hideHoverPreview}
                >
                  {renderMedia(item, i)}

                  {/* One sequence per post, on the lead tile only. */}
                  {i === 0 && post?.id != null && post.network_id != null && (!item.spoiler || revealedItems[i]) && (
                    <MediaLikes
                      key={`${post.network_id}/${post.id}`}
                      post={post}
                      paused={isLightboxOpen}
                      raised={(isGif(item) && supportsStill(item)) || (item.type === 'video' && item.aiGenerated)}
                      reserveRight={item.type === 'video' || item.aiGenerated}
                      onPointerEnter={hideHoverPreview}
                    />
                  )}

                  {isGif(item) && supportsStill(item) && (
                    <button
                      className={styles.gifToggle}
                      data-loading={loadingGifs[i] ? '' : undefined}
                      onClick={(e) => toggleGif(i, item, e)}
                      aria-label={playingGifs[i] ? 'Pause GIF' : 'Play GIF'}
                      aria-pressed={Boolean(playingGifs[i])}
                    >
                      {playingGifs[i] ? <PauseIcon size={12} weight="fill" /> : <PlayIcon size={12} weight="fill" />}
                      <span>GIF</span>
                    </button>
                  )}

                  {item.type === 'video' && (
                    <div className={styles.controls}>
                      {/* A tap on the card plays or pauses it, so maximising needs a control of its own */}
                      <button
                        className={styles.iconButton}
                        onClick={(e) => openLightbox(i, e)}
                        aria-label="Maximize video"
                      >
                        <CornersOutIcon size={16} />
                      </button>
                    </div>
                  )}

                  {item.type === 'video' && (
                    /* The card behind toggles playback on click, so nothing in here may reach it */
                    <div className={styles.volume} data-no-drag="" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="range"
                        className={styles.volume__slider}
                        min="0"
                        max="1"
                        step="0.05"
                        value={isMuted ? 0 : volume}
                        onChange={handleVolumeSlide}
                        aria-label="Volume"
                        style={{ '--volume-fill': `${(isMuted ? 0 : volume) * 100}%` }}
                      />
                      <button
                        type="button"
                        className={styles.volume__toggle}
                        onClick={toggleMute}
                        aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                      >
                        {isMuted ? <SpeakerSlashIcon size={16} /> : <SpeakerHighIcon size={16} />}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {fileData.length > 0 && (
        <div className={styles.gallery__files}>
          {fileData.map((item, index) => (
            <a key={`${item.cid}-${index}`} className={styles.gallery__file} href={resolveIPFSUrl(item.cid)} target="_blank" rel="noopener noreferrer" onClick={(event) => event.stopPropagation()}>
              {item.name || 'Download file'}
            </a>
          ))}
        </div>
      )}

      {audioData.length > 0 && (
        <div className={styles.audioTrackList} onClick={(e) => e.stopPropagation()}>
          {audioData.map((item, i) => (
            <div key={`audio-${item.cid}-${i}`} className={styles.audioTrack}>
              <audio
                src={resolveUrl(item)}
                controls
                ref={applyStoredVolume}
                onVolumeChange={handleAudioVolumeChange}
              />
            </div>
          ))}
        </div>
      )}

      {/* Hover preview — inert, so it never takes the pointer from the card beneath it */}
      <div ref={hoverPreviewRef} popover="manual" className={styles.hoverPreview} aria-hidden="true">
        {previewIndex !== null && visualData[previewIndex] && (() => {
          const item = visualData[previewIndex]
          const ratio = getAspectRatio(item)
          const style = ratio ? { '--media-ratio': ratio } : undefined
          return item.type === 'video' ? (
            <video
              key={`preview-${previewIndex}`}
              ref={hoverPreviewVideoRef}
              className={styles.hoverPreview__media}
              data-ratio={ratio ? '' : undefined}
              style={style}
              poster={resolvePosterUrl(item)}
              /* Muted whatever the card is set to: the inline player may still be running under it */
              muted
              loop
              playsInline
              preload="metadata"
              onLoadedMetadata={positionHoverPreview}
            >
              {resolveVideoSources(item).map((source) => (
                <source key={source} src={source} />
              ))}
            </video>
          ) : (
            <img
              key={`preview-${previewIndex}`}
              className={styles.hoverPreview__media}
              data-ratio={ratio ? '' : undefined}
              style={style}
              /* Always the animated rendition, so a paused GIF plays in the preview */
              src={resolveUrl(item)}
              alt=""
              draggable={false}
              onLoad={positionHoverPreview}
            />
          )
        })()}
      </div>

      {/* Lightbox Overlay. On <body>, not in place: in place it is a DOM descendant of the post
          card, and every descendant rule the card's stylesheet scopes to it (the media wrapper's
          :has([data-carousel]), the card's colour and cursor) would land on the post and replies
          in the side column too — the same reason CopyPostImageDialog mounts on <body>. */}
      {hasLightbox &&
        createPortal(
          <NativeDialog
            ref={lightboxDialogRef}
            className={styles.lightbox}
            aria-label="Media viewer"
            /* React re-dispatches these up the tree, where the post card or a parent dialog would act on them */
            onClick={(e) => e.stopPropagation()}
            onCancel={(e) => e.stopPropagation()}
            onClose={(e) => {
              e.stopPropagation()
              /* A dialog opened from the side column (the reply composer, a tip, a report) closing
                 re-dispatches its close up through here as well; only the viewer's own ends it */
              if (e.target !== e.currentTarget) return
              handleLightboxClosed()
            }}
          >
            {isLightboxOpen && (
              <div className={styles.lightbox__body} ref={lightboxRef} onClick={closeLightbox}>
                <button className={styles.closeBtn} onClick={(e) => { e.stopPropagation(); closeLightbox() }} aria-label={`Close fullscreen view`}>
                  <XIcon size={20} />
                </button>

                {hasSidePanel && (
                  <button
                    type="button"
                    className={styles.lightbox__panelToggle}
                    onClick={togglePanel}
                    aria-expanded={isPanelShown}
                    aria-controls={panelId}
                    aria-label={isPanelShown ? 'Hide post and replies' : 'Show post and replies'}
                  >
                    {/* Points the way the column goes: out to the right, or back in from it */}
                    {isPanelShown ? <CaretRightIcon size={20} /> : <CaretLeftIcon size={20} />}
                  </button>
                )}

                {visualData.length > 1 && (
                  <button
                    className={`${styles.navBtn} ${styles.prev}`}
                    onClick={handlePrev}
                    aria-label={`Previous media`}
                  >
                    <ArrowLeftIcon size={24} />
                  </button>
                )}

                <div
                  className={styles.lightboxScroll}
                  ref={lightboxScrollRef}
                  data-zoomed={zoom.isZoomed ? '' : undefined}
                  onClick={(e) => {
                    e.stopPropagation()
                    // Close on backdrop clicks; the slides fill the viewport, so
                    // anything that isn't the media itself counts as backdrop.
                    const tag = e.target.tagName
                    if (tag !== 'IMG' && tag !== 'VIDEO') closeLightbox()
                  }}
                >
                  {visualData.map((item, i) => (
                    <div
                      className={styles.lightboxSlide}
                      key={`full-${i}`}
                      data-index={i}
                      data-video={item.type === 'video' ? '' : undefined}
                      ref={(el) => (lightboxSlideRefs.current[i] = el)}
                    >
                      {item.type === 'video' ? renderVideoSlide(item, i) : renderMedia(item, i, true)}
                    </div>
                  ))}
                </div>

                {visualData.length > 1 && (
                  <button
                    className={`${styles.navBtn} ${styles.next}`}
                    onClick={handleNext}
                    aria-label={`Next media`}
                  >
                    <ArrowRightIcon size={24} />
                  </button>
                )}
              </div>
            )}

            {isLightboxOpen && isPanelShown && (
              <aside id={panelId} className={styles.lightbox__panel} aria-label="Post and replies">
                <MediaPostPanel post={post} onNavigate={closeLightbox} />
              </aside>
            )}
          </NativeDialog>,
          document.body
        )}
    </div>
  )
}
