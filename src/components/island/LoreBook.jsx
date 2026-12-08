'use client'

/**
 * @file components/island/LoreBook.jsx
 * @description The Book of Hup, opened from its lectern by the waterfall (HupLore): Hup Island's
 * story on parchment pages (config/islandLore.js). A cover with the ring of the eight runes, one
 * page for each chapter, a page of the eight runes (all still lost), and the blank last chapter
 * that writes itself as the island's story happens. Turned with its arrows or the arrow keys; each
 * page rises in as it turns, and the book opens where it was left.
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { CaretLeftIcon, CaretRightIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import { LORE_BLANK, LORE_CHAPTERS, LORE_RUNES, LORE_SUBTITLE, LORE_TITLE, LORE_TREASURE } from '@/config/islandLore'
import styles from './LoreBook.module.scss'

// Where the book was left, so it opens there next time
const PAGE_KEY = 'hup:lore-page'

const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })

/** The treasure behind the door, and whether the hunt for it is open yet. */
function Treasure() {
  return (
    <div className={styles.book__treasure}>
      <span className={styles['book__treasure-label']}>Behind the door</span>
      <strong className={styles['book__treasure-amount']}>{lyxFormat.format(LORE_TREASURE.lyx)} LYX</strong>
      {!LORE_TREASURE.live && (
        <>
          <span className={styles['book__treasure-state']}>Not live yet</span>
          <span className={styles['book__treasure-soon']}>{LORE_TREASURE.soon}</span>
        </>
      )}
    </div>
  )
}

const PAGES = [{ kind: 'cover' }, ...LORE_CHAPTERS.map((chapter) => ({ kind: 'chapter', chapter })), { kind: 'runes' }, { kind: 'blank' }]

const savedPage = () => {
  try {
    const page = Number(window.localStorage.getItem(PAGE_KEY))
    return Number.isInteger(page) && page >= 0 && page < PAGES.length ? page : 0
  } catch {
    return 0
  }
}

/** A rune's glyph, drawn as a line in the current colour. */
function Glyph({ glyph, className }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={glyph} />
    </svg>
  )
}

/** The eight runes in a ring, as round the door. */
function RuneRing() {
  return (
    <svg className={styles.book__ring} viewBox="0 0 200 200" aria-hidden="true">
      <circle cx="100" cy="100" r="70" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 5" />
      <circle cx="100" cy="100" r="22" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M100 90 a6 6 0 1 1 -0.01 0 M97 102 h6 l2 12 h-10 z" fill="currentColor" opacity="0.7" />
      {LORE_RUNES.map((rune, k) => {
        const angle = (k / LORE_RUNES.length) * Math.PI * 2 - Math.PI / 2
        const x = 100 + Math.cos(angle) * 70 - 13
        const y = 100 + Math.sin(angle) * 70 - 13
        return (
          <g key={rune.id} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(26 / 24).toFixed(3)})`}>
            <circle cx="12" cy="12" r="12" className={styles['book__ring-socket']} />
            <path d={rune.glyph} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" transform="translate(3 3) scale(0.75)" />
          </g>
        )
      })}
    </svg>
  )
}

/** One page of the book. */
function Page({ page }) {
  if (page.kind === 'cover') {
    return (
      <div className={styles.book__cover}>
        <h2 className={styles['book__cover-title']}>{LORE_TITLE}</h2>
        <p className={styles['book__cover-subtitle']}>{LORE_SUBTITLE}</p>
        <RuneRing />
        <Treasure />
        <p className={styles.book__hint}>Turn the page to begin</p>
      </div>
    )
  }
  if (page.kind === 'chapter') {
    const { numeral, title, text } = page.chapter
    return (
      <article className={styles.book__chapter}>
        <span className={styles.book__numeral}>{numeral}</span>
        <h2 className={styles['book__chapter-title']}>{title}</h2>
        <div className={styles.book__text}>
          {text.map((paragraph) => (
            <p key={paragraph.slice(0, 24)}>{paragraph}</p>
          ))}
        </div>
      </article>
    )
  }
  if (page.kind === 'runes') {
    return (
      <article className={styles.book__chapter}>
        <span className={styles.book__numeral}>The Seal</span>
        <h2 className={styles['book__chapter-title']}>The Eight Runes</h2>
        <p className={styles.book__intro}>
          Carved on the stones of the eight lost mates, and round the door behind the waterfall. Not one has been found.
          {!LORE_TREASURE.live && ` Not live yet: ${LORE_TREASURE.soon.charAt(0).toLowerCase()}${LORE_TREASURE.soon.slice(1)}`}
        </p>
        <ul className={styles.book__runes}>
          {LORE_RUNES.map((rune) => (
            <li key={rune.id} className={styles.book__rune}>
              <Glyph glyph={rune.glyph} className={styles['book__rune-glyph']} />
              <span className={styles['book__rune-name']}>{rune.name}</span>
              <span className={styles['book__rune-state']}>Lost</span>
            </li>
          ))}
        </ul>
      </article>
    )
  }
  return (
    <article className={clsx(styles.book__chapter, styles.book__blank)}>
      <span className={styles.book__numeral}>{LORE_BLANK.numeral}</span>
      <p className={styles['book__blank-text']}>{LORE_BLANK.text}</p>
      <div className={styles.book__lines} aria-hidden="true" />
    </article>
  )
}

/** @param {{ open: boolean, onExited: () => void }} props */
export default function LoreBook({ open, onExited }) {
  const dialogRef = useRef(null)
  const [page, setPage] = useState(savedPage)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  useEffect(() => {
    try {
      window.localStorage.setItem(PAGE_KEY, String(page))
    } catch {
      // Private mode: it just opens on the cover next time
    }
  }, [page])

  const turn = (by) => setPage((current) => Math.max(0, Math.min(PAGES.length - 1, current + by)))
  const close = () => dialogRef.current?.close()

  // The arrow keys turn the pages. Heard on the window, not the dialog: turning onto the last page
  // disables the focused Next button, which drops focus out of the dialog
  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      event.preventDefault()
      setPage((current) => Math.max(0, Math.min(PAGES.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1))))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <NativeDialog ref={dialogRef} lightDismiss className={styles.book} aria-label={LORE_TITLE} onExited={onExited}>
      {open && (
        <>
          <header className={styles.book__head}>
            <span className={styles.book__title}>{LORE_TITLE}</span>
            <button type="button" className={styles.book__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>
          <Rise key={page} className={styles.book__page}>
            <Page page={PAGES[page]} />
          </Rise>
          <footer className={styles.book__foot}>
            <button type="button" className={styles.book__turn} onClick={() => turn(-1)} disabled={page === 0} aria-label="Previous page">
              <CaretLeftIcon size={18} weight="bold" />
            </button>
            <span className={styles.book__folio} aria-live="polite">
              Page {page + 1} of {PAGES.length}
            </span>
            <button type="button" className={styles.book__turn} onClick={() => turn(1)} disabled={page === PAGES.length - 1} aria-label="Next page">
              <CaretRightIcon size={18} weight="bold" />
            </button>
          </footer>
        </>
      )}
    </NativeDialog>
  )
}
