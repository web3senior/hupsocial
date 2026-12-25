'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import clsx from 'clsx'
import { useRise } from 'cube-motion/react'
import { CaretLeftIcon, CaretRightIcon, XIcon } from '@phosphor-icons/react'
import { profileFallbackFromRow, useProfile } from '@/hooks/useProfile'
import { useChatDockStore } from '@/stores/useChatDockStore'
import Avatar from '@/components/ui/Avatar'
import DialogSheet from '@/components/ui/DialogSheet'
import IntentLink from '@/components/ui/IntentLink'
import PremiumBadge from '@/components/ui/PremiumBadge'
import { describeStatus } from '@/components/status/StatusEditorSheet'
import { badgeStyle, displayName, remainingShare } from '@/components/status/statusLook'
import styles from './StatusViewer.module.scss'

// How long the row has to hold still before the status in it counts as opened. Long enough that
// one only passed on the way to another does not
const SETTLE_MS = 120

const STEPS = { ArrowLeft: -1, ArrowRight: 1 }

/** One person's status, shown the way their profile page shows it: the bubble over the top of the
    picture. The profile is the read the strip's own avatar already made. */
function Slide({ status, at, count, now, near, entrance }) {
  const { profile } = useProfile(status.wallet_address, profileFallbackFromRow(status))
  // Only the status the sheet opens on rises into place, picture first, then the bubble; the
  // others arrive by being swiped in
  const stageRef = useRise({ targets: 'children' })
  const bubbleRef = useRise({ delay: 260 })

  return (
    <div
      ref={entrance ? stageRef : null}
      className={styles.viewer__slide}
      style={{ gridColumn: at + 1, ...badgeStyle(profile) }}
      role="group"
      aria-roledescription="slide"
      aria-label={`${at + 1} of ${count}`}
    >
      <div className={styles.viewer__figure}>
        <p ref={entrance ? bubbleRef : null} className={styles.viewer__bubble}>
          <span className={styles.viewer__text}>{status.content}</span>
        </p>
        <span className={styles.viewer__ring} style={{ '--status-left': remainingShare(status, now) }}>
          {/* The people either side are fetched ahead, so a swipe lands on a face and not a grey disc */}
          <Avatar className={styles.viewer__avatar} src={profile?.profileImage ?? status.profile_image} size={150} loading={near ? 'eager' : 'lazy'} />
        </span>
      </div>
      <div className={styles.viewer__caption}>
        {/* The mark itself, so the colour around the picture is never left unexplained */}
        <strong className={styles.viewer__name}>
          <span className={styles.viewer__nameText}>{displayName(status)}</span>
          <PremiumBadge roles={profile?.roles} premium={profile?.premium} />
        </strong>
        <span className={styles.viewer__meta}>{describeStatus(status)}</span>
      </div>
    </div>
  )
}

/**
 * The sheet a tapped status opens in. A swipe, the arrows or the ← → keys go on to the next
 * person's, and Reply answers the one in view with a private message that quotes it.
 *
 * The statuses are one full-width slide each in a plain snapping scroller, so a swipe follows the
 * finger and the browser owns the physics. The scroller is also the only record of where the
 * reader is: `index` is read back from it and never steers it, so the two cannot disagree.
 *
 * `ref.open({ list, start, now })` takes the list as it stands at that moment. The strip under the
 * sheet keeps refreshing, and a new order would swap the status under the reader's finger.
 * @param {object} props
 * @param {(status: object) => void} props.onSeen Called with each status the reader comes to rest on.
 */
const StatusViewer = forwardRef(function StatusViewer({ onSeen }, ref) {
  const openDm = useChatDockStore((state) => state.openDm)
  const sheetRef = useRef(null)
  const trackRef = useRef(null)
  const settleTimerRef = useRef(0)
  // The status last come to rest on, and the one an arrow or key is still scrolling to
  const restingRef = useRef(0)
  const headingRef = useRef(null)
  const [deck, setDeck] = useState(null)
  const [index, setIndex] = useState(0)
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => () => clearTimeout(settleTimerRef.current), [])

  const close = () => sheetRef.current?.close()

  const scrollToSlide = (at, count, behavior) => {
    const track = trackRef.current
    track?.scrollTo({ left: (at / count) * track.scrollWidth, behavior })
  }

  useImperativeHandle(ref, () => ({
    open: ({ list, start, now }) => {
      clearTimeout(settleTimerRef.current)
      restingRef.current = start
      headingRef.current = null
      // Drawn before the sheet shows: showModal() needs a button to focus, and the row a slide to
      // start on. `opening` keys the row, so the entrance plays every time
      flushSync(() => {
        setDeck((current) => ({ list, start, now, opening: (current?.opening ?? 0) + 1 }))
        setIndex(start)
        setAnnouncement('')
      })
      sheetRef.current?.open()
      scrollToSlide(start, list.length, 'instant')
      onSeen(list[start])
    },
  }))

  /* Which slide fills most of the row, or null once the sheet is closed and has no width */
  const slideInView = () => {
    const track = trackRef.current
    if (!track?.scrollWidth) return null
    const at = Math.round((track.scrollLeft / track.scrollWidth) * deck.list.length)
    // iOS rubber-bands past both ends
    return Math.min(deck.list.length - 1, Math.max(0, at))
  }

  const settle = () => {
    const at = slideInView()
    if (at === null) return
    // Still on the way: a busy page can pause between two scroll events. Asked for again, in case
    // the browser gave the scroll up
    if (headingRef.current !== null && headingRef.current !== at) {
      scrollToSlide(headingRef.current, deck.list.length)
      settleTimerRef.current = setTimeout(settle, SETTLE_MS)
      return
    }
    headingRef.current = null
    if (at === restingRef.current) return
    restingRef.current = at
    const status = deck.list[at]
    onSeen(status)
    setAnnouncement(`${at + 1} of ${deck.list.length}. ${displayName(status)}: ${status.content}`)
  }

  const handleScroll = () => {
    const at = slideInView()
    if (at === null) return
    setIndex(at)
    clearTimeout(settleTimerRef.current)
    settleTimerRef.current = setTimeout(settle, SETTLE_MS)
  }

  /* A finger or wheel on the row takes over from wherever an arrow was taking it */
  const letGo = () => {
    headingRef.current = null
  }

  const go = (step) => {
    // Quick presses add up: each counts from where the last is heading, not from what is passing by
    const from = headingRef.current ?? slideInView() ?? 0
    const to = Math.min(deck.list.length - 1, Math.max(0, from + step))
    if (to === from) return
    headingRef.current = to
    scrollToSlide(to, deck.list.length)
  }

  const handleKeyDown = (event) => {
    // With a modifier the arrows are the browser's: Alt+← goes back
    if (!STEPS[event.key] || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    go(STEPS[event.key])
  }

  const current = deck?.list[index]
  const isFirst = index === 0
  const isLast = index === deck?.list.length - 1

  const reply = () => {
    const sender = current.wallet_address.toLowerCase()
    // Closed first: an open sheet makes the rest of the page inert, the chat included
    close()
    openDm(sender, { status: true, sender, body: current.content })
  }

  return (
    <DialogSheet
      ref={sheetRef}
      aria-label="Status"
      lightDismiss
      onKeyDown={handleKeyDown}
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => event.stopPropagation()}
    >
      {current && (
        <div className={styles.viewer}>
          <button type="button" className={styles.viewer__close} aria-label="Close" onClick={close}>
            <XIcon size={18} weight="bold" />
          </button>

          {/* Not a tab stop of its own, which browsers give a scroller: the arrows and keys cover it */}
          <div
            key={deck.opening}
            ref={trackRef}
            className={clsx(styles.viewer__track, isFirst && styles['viewer__track--first'], isLast && styles['viewer__track--last'])}
            style={{ '--count': deck.list.length }}
            tabIndex={-1}
            role="group"
            aria-roledescription="carousel"
            aria-label="Statuses"
            onScroll={handleScroll}
            onTouchMove={letGo}
            onWheel={letGo}
          >
            {/* Inside the row and held still by the stylesheet, not laid over it: a swipe that
                starts on an arrow then moves the row like any other. aria-disabled, because a
                disabled button drops the focus of whoever just pressed it to reach the end */}
            {deck.list.length > 1 && (
              <div className={styles.viewer__arrows}>
                <button
                  type="button"
                  className={clsx(styles.viewer__arrow, styles['viewer__arrow--previous'])}
                  aria-label="Previous status"
                  aria-disabled={isFirst}
                  onClick={() => go(-1)}
                >
                  <CaretLeftIcon size={18} weight="bold" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={clsx(styles.viewer__arrow, styles['viewer__arrow--next'])}
                  aria-label="Next status"
                  aria-disabled={isLast}
                  onClick={() => go(1)}
                >
                  <CaretRightIcon size={18} weight="bold" aria-hidden="true" />
                </button>
              </div>
            )}

            {deck.list.map((status, at) => (
              <Slide
                key={status.wallet_address}
                status={status}
                at={at}
                count={deck.list.length}
                now={deck.now}
                near={Math.abs(at - index) <= 1}
                entrance={at === deck.start}
              />
            ))}
          </div>

          {/* Outside the row, so the two stay under the thumb while the people change */}
          <div className={styles.viewer__actions}>
            <IntentLink href={current.username ? `/@${current.username}` : `/${current.wallet_address}`} className={styles.viewer__button} onClick={close}>
              View profile
            </IntentLink>
            <button type="button" className={clsx(styles.viewer__button, styles['viewer__button--primary'])} onClick={reply}>
              Reply
            </button>
          </div>

          <span className={styles.viewer__announcer} role="status">
            {announcement}
          </span>
        </div>
      )}
    </DialogSheet>
  )
})

export default StatusViewer
