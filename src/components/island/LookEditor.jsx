'use client'

/**
 * @file components/island/LookEditor.jsx
 * @description How your islander looks, in one scroll: the free basics first (body, skin, hair
 * and its colour, a plain top, bottoms and an outfit colour), laid over the look your id picks by
 * itself, then the Closet (Wardrobe.jsx), where everything else is bought: hats, aloha shirts, swim
 * prints, sneakers, jewellery… tried on here only, worn for everyone once bought. Each choice shows
 * on your figure at once and everyone else sees it a moment later. Reset hands the basics back to
 * your id, keeping on what you bought. Basics and Closet at the top jump between the two.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { ArrowCounterClockwiseIcon, XIcon } from '@phosphor-icons/react'
import IslandSheet from './IslandSheet'
import SegmentedControl from '@/components/ui/SegmentedControl'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { WARDROBE_SLOTS } from '@/config/islandWardrobe'
import { LOOK_CHOICES, onePiece, parseStyle, styleText, toplessOn, wornOnly } from './islanderFigure'
import LookPreview from './LookPreview'
import Wardrobe from './Wardrobe'
import styles from './LookEditor.module.scss'

// Jumps to the panel's two parts; the one in view shows chosen
const PARTS = [
  { value: 'look', label: 'Basics' },
  { value: 'wardrobe', label: 'Closet' },
]

// The two body shapes, drawn as silhouettes: Body 1 broad in the shoulders, Body 2 an hourglass.
// A body is a shape, not who you are: every style is open to both
const Body1Icon = ({ size = 16, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" {...rest}>
    <circle cx="8" cy="2.6" r="2.1" />
    <path d="M3.2 6.1c0-.8.6-1.3 1.4-1.3h6.8c.8 0 1.4.5 1.4 1.3l-.6 3.4c-.1.5-.5.8-1 .8h-.6l-.4 5.2H5.8l-.4-5.2h-.6c-.5 0-.9-.3-1-.8z" />
  </svg>
)
const Body2Icon = ({ size = 16, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" {...rest}>
    <circle cx="8" cy="2.6" r="2.1" />
    <path d="M5.6 4.8h4.8c.7 0 1.2.5 1.2 1.2 0 1-.9 1.6-1.2 2.6.9.9 1.7 2.1 1.7 3.4 0 .5-.4.8-.9.8h-.9l-.3 2.8H6l-.3-2.8h-.9c-.5 0-.9-.3-.9-.8 0-1.3.8-2.5 1.7-3.4-.3-1-1.2-1.6-1.2-2.6 0-.7.5-1.2 1.2-1.2z" />
  </svg>
)

// The stored values stay 'boy' and 'girl' (they travel with every position); players only see Body 1 and 2
const FIGURES = [
  { value: 'boy', label: 'Body 1', icon: Body1Icon },
  { value: 'girl', label: 'Body 2', icon: Body2Icon },
]

const NAMES = {
  waves: 'Waves', ponytail: 'Ponytail', sidePony: 'Side ponytail', bob: 'Bob', bun: 'Bun', quiff: 'Quiff', buzz: 'Buzz', curls: 'Curls', tied: 'Tied back',
  crop: 'Crop top', tee: 'Tee', swimsuit: 'Swimsuit', cutout: 'Cut-out suit', bikini: 'Bikini', tank: 'Tank', shirtless: 'Shirtless',
  denim: 'Denim', shorts: 'Shorts', board: 'Boardshorts', chino: 'Chinos', nude: 'Nude',
}
// The V-cut swim bottom, and a bare top, go by a different name on each body
const nameOf = (option, gender) => {
  if (option === 'tie') return gender === 'girl' ? 'Bikini bottoms' : 'Swim briefs'
  if (option === 'shirtless' && gender === 'girl') return 'Topless'
  return NAMES[option] ?? option
}

/** A row of colour swatches; the chosen one ringed. */
function Swatches({ label, colors, value, onPick }) {
  return (
    <fieldset className={styles.look__group}>
      <legend className={styles.look__legend}>{label}</legend>
      <div className={styles.look__swatches}>
        {colors.map((color, i) => (
          <button
            key={color}
            type="button"
            className={clsx(styles.look__swatch, value === i && styles['look__swatch--on'])}
            style={{ '--swatch': color }}
            aria-label={`${label} ${i + 1}`}
            aria-pressed={value === i}
            onClick={() => onPick(value === i ? undefined : i)}
          />
        ))}
      </div>
    </fieldset>
  )
}

/** A row of named choices; the chosen one filled. */
function Chips({ label, options, value, onPick, gender, disabled = false }) {
  return (
    <fieldset className={styles.look__group} disabled={disabled}>
      <legend className={styles.look__legend}>{label}</legend>
      <div className={styles.look__chips}>
        {options.map((option) => (
          <button
            key={option}
            type="button"
            className={clsx(styles.look__chip, value === option && styles['look__chip--on'])}
            aria-pressed={value === option}
            onClick={() => onPick(value === option ? undefined : option)}
          >
            {nameOf(option, gender)}
            {toplessOn(option, gender) && <span className={styles.look__adult}>18+</span>}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * @param {{ open: boolean, startTab?: 'look'|'wardrobe'|'boats', seed: string, gender: 'girl'|'boy', onGender: (gender: 'girl'|'boy') => void, style: string|null, onStyle: (text: string) => void, adult: boolean, onAdult: (on: boolean) => void, onExited: () => void }} props
 * `gender` is your body, 'boy' (Body 1) or 'girl' (Body 2), chosen or your id's. `style` is your look's style text
 * (null for none); `onStyle` takes the new one ('' to reset). `adult` is whether you said you're
 * 18+: only then are Nude and Topless offered, and only then do you see anyone in them.
 */
export default function LookEditor({ open, startTab = 'look', seed, gender, onGender, style, onStyle, adult, onAdult, onExited }) {
  const dialogRef = useRef(null)
  const adultId = useId()
  // Turning 18+ on asks first; this is that question showing
  const [asking, setAsking] = useState(false)
  // The part in view: 'look' (the basics) or 'wardrobe' (the Closet)
  const [part, setPart] = useState(startTab === 'boats' ? 'wardrobe' : startTab)
  // What you're trying on, by wardrobe slot (null: trying the slot bare); shown in the panel only
  const [tried, setTried] = useState({})
  const bodyRef = useRef(null)
  const closetRef = useRef(null)
  // While a jump scrolls, so its own scroll doesn't flip the choice back on the way past
  const jumping = useRef(false)

  useEffect(() => {
    if (!open) return
    dialogRef.current?.open()
    // Opened for the Closet (its dock button), the panel starts scrolled to it
    if (startTab === 'wardrobe' && bodyRef.current && closetRef.current) bodyRef.current.scrollTop = closetRef.current.offsetTop
    // Opened by Sam at the boatyard: straight to the Closet's boats
    const boats = startTab === 'boats' && bodyRef.current?.querySelector('[data-slot="boat"]')
    if (boats) bodyRef.current.scrollTop += boats.getBoundingClientRect().top - bodyRef.current.getBoundingClientRect().top
  }, [open, startTab])

  // The Closet is in view once its heading is in the top third, or the scroll can go no further
  // (offsetTop counts from the scrolling body, which is positioned)
  const watchPart = () => {
    const body = bodyRef.current
    const closet = closetRef.current
    if (!body || !closet || jumping.current) return
    const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 2
    setPart(atEnd || closet.offsetTop - body.scrollTop < body.clientHeight / 3 ? 'wardrobe' : 'look')
  }
  const jump = (next) => {
    setPart(next)
    const body = bodyRef.current
    if (!body) return
    jumping.current = true
    const done = () => {
      jumping.current = false
      body.removeEventListener('scrollend', done)
    }
    body.addEventListener('scrollend', done)
    // Already there, no scroll ends
    window.setTimeout(done, 1000)
    body.scrollTo({ top: next === 'wardrobe' ? (closetRef.current?.offsetTop ?? 0) : 0, behavior: 'smooth' })
  }

  const chosen = parseStyle(style)
  const worn = wornOnly(chosen)
  // Your figure in the panel: your look with whatever you're trying on over it
  const previewStyle = useMemo(() => {
    if (!Object.keys(tried).length) return style
    const over = Object.fromEntries(Object.entries(tried).map(([slot, id]) => [slot, id ?? undefined]))
    return styleText({ ...parseStyle(style), ...over }) || null
  }, [style, tried])
  const tryOn = (slot, id) =>
    setTried((current) => {
      const next = { ...current }
      if (id === undefined) delete next[slot]
      else next[slot] = id
      return next
    })
  // Puts items on (an id) or takes a slot's off (undefined), several slots in one change
  const wear = (items) => {
    const slots = Object.fromEntries(Object.entries(items).filter(([slot]) => slot in WARDROBE_SLOTS))
    if (Object.keys(slots).length) onStyle(styleText({ ...chosen, ...slots }))
  }
  // Every style is on both bodies' lists; this only drops a value neither knows
  const mine = (key) => (LOOK_CHOICES[key][gender].includes(chosen[key]) ? chosen[key] : undefined)
  const pick = (key) => (value) => onStyle(styleText({ ...chosen, [key]: value }))
  const top = mine('top')
  const fixedBottom = onePiece(top) || top === 'bikini' || top === 'nude'
  const tops = LOOK_CHOICES.top[gender].filter((option) => !toplessOn(option, gender) || adult)

  const switchAdult = (on) => {
    if (on) return setAsking(true)
    setAsking(false)
    onAdult(false)
    // Taking it back takes a nude or topless look off too
    if (toplessOn(chosen.top, gender)) onStyle(styleText({ ...chosen, top: undefined }))
  }

  return (
    <IslandSheet
      ref={dialogRef}
      lightDismiss
      className={styles.look}
      aria-label="Your look"
      onExited={() => {
        setTried({})
        onExited()
      }}
    >
      <header className={styles.look__head}>
        <span className={styles.look__title}>Your look</span>
        <button type="button" className={styles.look__reset} onClick={() => onStyle(styleText(worn))} disabled={!style || style === styleText(worn)}>
          <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden="true" />
          Reset
        </button>
        <button type="button" className={styles.look__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
          <XIcon size={16} weight="bold" />
        </button>
      </header>
      {/* Its own canvas, only while the panel shows (open stays true until it has faded out) */}
      <div className={styles.look__main}>
        {open && <LookPreview className={styles.look__preview} seed={seed} gender={gender} style={previewStyle} adult={adult} />}
        <div className={styles.look__side}>
          <div className={styles.look__tabs}>
            <SegmentedControl options={PARTS} value={part} onChange={jump} label="Basics or closet" size="sm" />
          </div>
          <div ref={bodyRef} className={styles.look__body} onScroll={watchPart}>
            <section className={styles.look__part} aria-label="Basics">
              <div className={styles.look__partHead}>
                <h3 className={styles.look__partTitle}>Basics</h3>
                <span className={styles.look__free}>Free</span>
              </div>
              <div className={styles.look__group}>
                <span className={clsx(styles.look__legend, styles['look__legend--block'])}>Body</span>
                <SegmentedControl options={FIGURES} value={gender} onChange={onGender} label="Body" size="sm" />
              </div>
              <Swatches label="Skin" colors={LOOK_CHOICES.skin} value={chosen.skin} onPick={pick('skin')} />
              <Chips label="Hair" options={LOOK_CHOICES.hair[gender]} value={mine('hair')} onPick={pick('hair')} gender={gender} />
              <Swatches label="Hair colour" colors={LOOK_CHOICES.hairColor} value={chosen.hairColor} onPick={pick('hairColor')} />
              <Chips label="Top" options={tops} value={toplessOn(top, gender) && !adult ? undefined : top} onPick={pick('top')} gender={gender} />
              <Chips label="Bottoms" options={LOOK_CHOICES.bottom[gender]} value={fixedBottom ? undefined : mine('bottom')} onPick={pick('bottom')} disabled={fixedBottom} gender={gender} />
              <Swatches label="Outfit colour" colors={LOOK_CHOICES.outfit} value={chosen.outfit} onPick={pick('outfit')} />
              {/* 18+: off by default. On, Nude joins the tops and you see others who chose it; off, you
                  and anyone else in it are shown in swimwear */}
              <div className={styles.look__adultRow}>
                <label htmlFor={adultId} className={styles.look__adultLabel}>
                  <span className={styles.look__adultTitle}>
                    <span className={styles.look__adult}>18+</span> Adult looks
                  </span>
                  <span className={styles.look__adultHint}>{adult ? 'Nude and Topless are on offer, and you see others in them.' : 'Off: nobody is shown nude or topless to you, and neither is offered.'}</span>
                </label>
                <ToggleSwitch id={adultId} checked={adult || asking} onChange={(event) => switchAdult(event.target.checked)} />
              </div>
              {asking && !adult && (
                <div className={styles.look__ask} role="alertdialog" aria-label="Adults only" ref={(node) => node?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>
                  <p>
                    <strong>Adults only.</strong> Nude looks are for people 18 or older. Only islanders who&rsquo;ve also said they&rsquo;re 18+ see them; everyone else sees swimwear.
                  </p>
                  <div className={styles.look__askActions}>
                    <button type="button" className={styles.look__askNo} onClick={() => setAsking(false)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      className={styles.look__askYes}
                      onClick={() => {
                        setAsking(false)
                        onAdult(true)
                      }}
                    >
                      I&rsquo;m 18 or older
                    </button>
                  </div>
                </div>
              )}
            </section>
            <section ref={closetRef} className={clsx(styles.look__part, styles['look__part--closet'])} aria-label="Closet">
              <div className={styles.look__partHead}>
                <h3 className={styles.look__partTitle}>Closet</h3>
                <span className={styles.look__partNote}>Hats, shirts, prints and more. Tap anything to try it on.</span>
              </div>
              <Wardrobe gender={gender} worn={worn} tried={tried} onTry={tryOn} onClearTried={() => setTried({})} onWear={wear} tattooAt={chosen.tattooAt} onTattooAt={pick('tattooAt')} />
            </section>
          </div>
        </div>
      </div>
    </IslandSheet>
  )
}
