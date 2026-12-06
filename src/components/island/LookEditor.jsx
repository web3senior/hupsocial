'use client'

/**
 * @file components/island/LookEditor.jsx
 * @description Choosing how your islander looks: boy or girl, skin, hair and its colour, top, bottoms, hat and an
 * outfit colour, laid over the look your id picks by itself. Each choice shows on your figure at
 * once and everyone else sees it a moment later. Walking as a boy or a girl is chosen here too.
 * Reset hands the look back to your id.
 */

import { useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import { ArrowCounterClockwiseIcon, XIcon } from '@phosphor-icons/react'
import NativeDialog from '@/components/ui/NativeDialog'
import SegmentedControl from '@/components/ui/SegmentedControl'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { LOOK_CHOICES, parseStyle, styleText } from './islanderFigure'
import LookPreview from './LookPreview'
import styles from './LookEditor.module.scss'

const FIGURES = [
  { value: 'boy', label: 'Boy' },
  { value: 'girl', label: 'Girl' },
]

const NAMES = {
  waves: 'Waves', ponytail: 'Ponytail', bob: 'Bob', bun: 'Bun', quiff: 'Quiff', buzz: 'Buzz', curls: 'Curls', tied: 'Tied back',
  crop: 'Crop top', tee: 'Tee', aloha: 'Aloha', swimsuit: 'Swimsuit', bikini: 'Bikini', tank: 'Tank', shirtless: 'Shirtless',
  denim: 'Denim', shorts: 'Shorts', board: 'Boardshorts', chino: 'Chinos', nude: 'Nude',
  none: 'None', sunhat: 'Sun hat', cap: 'Cap', capBack: 'Cap back', bucket: 'Bucket',
}
// The V-cut swim bottom goes by a different name on each figure
const nameOf = (option, gender) => (option === 'tie' ? (gender === 'girl' ? 'Bikini bottoms' : 'Swim briefs') : (NAMES[option] ?? option))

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
            {option === 'nude' && <span className={styles.look__adult}>18+</span>}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * @param {{ open: boolean, seed: string, gender: 'girl'|'boy', onGender: (gender: 'girl'|'boy') => void, style: string|null, onStyle: (text: string) => void, adult: boolean, onAdult: (on: boolean) => void, onExited: () => void }} props
 * `gender` is the figure you walk as (chosen, or your id's). `style` is your look's style text
 * (null for none); `onStyle` takes the new one ('' to reset). `adult` is whether you said you're
 * 18+: only then is Nude offered, and only then do you see anyone in it.
 */
export default function LookEditor({ open, seed, gender, onGender, style, onStyle, adult, onAdult, onExited }) {
  const dialogRef = useRef(null)
  const adultId = useId()
  // Turning 18+ on asks first; this is that question showing
  const [asking, setAsking] = useState(false)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const chosen = parseStyle(style)
  // A pick of the other figure's (a bun, say, kept from walking as a girl) doesn't show as chosen
  const mine = (key) => (LOOK_CHOICES[key][gender].includes(chosen[key]) ? chosen[key] : undefined)
  const pick = (key) => (value) => onStyle(styleText({ ...chosen, [key]: value }))
  const top = mine('top')
  const fixedBottom = top === 'swimsuit' || top === 'bikini' || top === 'nude'
  const tops = LOOK_CHOICES.top[gender].filter((option) => option !== 'nude' || adult)

  const switchAdult = (on) => {
    if (on) return setAsking(true)
    setAsking(false)
    onAdult(false)
    // Taking it back takes the nude look off too
    if (chosen.top === 'nude') onStyle(styleText({ ...chosen, top: undefined }))
  }

  return (
    <NativeDialog ref={dialogRef} lightDismiss className={styles.look} aria-label="Your look" onExited={onExited}>
      <header className={styles.look__head}>
        <span className={styles.look__title}>Your look</span>
        <button type="button" className={styles.look__reset} onClick={() => onStyle('')} disabled={!style}>
          <ArrowCounterClockwiseIcon size={14} weight="bold" aria-hidden="true" />
          Reset
        </button>
        <button type="button" className={styles.look__close} onClick={() => dialogRef.current?.close()} aria-label="Close">
          <XIcon size={16} weight="bold" />
        </button>
      </header>
      {/* Its own canvas, only while the panel shows (open stays true until it has faded out) */}
      <div className={styles.look__main}>
        {open && <LookPreview className={styles.look__preview} seed={seed} gender={gender} style={style} adult={adult} />}
        <div className={styles.look__side}>
          <div className={styles.look__body}>
            <div className={styles.look__group}>
              <span className={clsx(styles.look__legend, styles['look__legend--block'])}>Walk as</span>
              <SegmentedControl options={FIGURES} value={gender} onChange={onGender} label="Walk as" size="sm" />
            </div>
            <Swatches label="Skin" colors={LOOK_CHOICES.skin} value={chosen.skin} onPick={pick('skin')} />
            <Chips label="Hair" options={LOOK_CHOICES.hair[gender]} value={mine('hair')} onPick={pick('hair')} gender={gender} />
            <Swatches label="Hair colour" colors={LOOK_CHOICES.hairColor} value={chosen.hairColor} onPick={pick('hairColor')} />
            <Chips label="Top" options={tops} value={top === 'nude' && !adult ? undefined : top} onPick={pick('top')} gender={gender} />
            <Chips label="Bottoms" options={LOOK_CHOICES.bottom[gender]} value={fixedBottom ? undefined : mine('bottom')} onPick={pick('bottom')} disabled={fixedBottom} gender={gender} />
            <Swatches label="Outfit colour" colors={LOOK_CHOICES.outfit} value={chosen.outfit} onPick={pick('outfit')} />
            <Chips label="Hat" options={LOOK_CHOICES.hat[gender]} value={mine('hat')} onPick={pick('hat')} gender={gender} />
            {/* 18+: off by default. On, Nude joins the tops and you see others who chose it; off, you
                and anyone else in it are shown in swimwear */}
            <div className={styles.look__adultRow}>
              <label htmlFor={adultId} className={styles.look__adultLabel}>
                <span className={styles.look__adultTitle}>
                  <span className={styles.look__adult}>18+</span> Adult looks
                </span>
                <span className={styles.look__adultHint}>{adult ? 'Nude is on offer and you see others in it.' : 'Off: nobody is shown nude to you, and Nude isn’t offered.'}</span>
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
          </div>
          <p className={styles.look__hint}>Anything you leave unpicked comes from your id. Everyone on the island sees your look.</p>
        </div>
      </div>
    </NativeDialog>
  )
}
