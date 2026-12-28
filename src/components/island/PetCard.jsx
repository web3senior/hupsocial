'use client'

/**
 * @file components/island/PetCard.jsx
 * @description A pet's card, opened by tapping it on the island or from My pets: its breed, who it
 * belongs to, its own wallet or Universal Profile (its avatar and a link, once its owner sets one),
 * how fond it is of you, and Pet, Throw ball and Treat. Its owner also gets its commands (follow,
 * stay, go home and its tricks), its settings (name, address, home island, whether it comes out with
 * them and chats with everyone) and what it remembers about them. Its food bowl: its chats run on AI,
 * paid from the credit in it, so anyone signed in can fill it with a food pack.
 */

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import clsx from 'clsx'
import { useConfig, useConnection } from 'wagmi'
import { ArrowUpRightIcon, HeartIcon, XIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { useProfile } from '@/hooks/useProfile'
import { isDefaultPfp } from '@/lib/pfp'
import { profilePath } from '@/lib/username'
import { buyIsland, declined, islandError, shortStep } from '@/lib/islandClient'
import { PET_FOOD_PACKS, PET_NAME_MAX, PET_VISITOR_TREATS, findBreed, isSeal, petFondness } from '@/config/islandPets'
import UPlogo from '@/../public/up.png'
import IslandSheet from './IslandSheet'
import PayWith from './PayWith'
import useCoinPrice from './useCoinPrice'
import usePayChain from './usePayChain'
import styles from './PetCard.module.scss'

const DOING = {
  stand: 'Looking about',
  walk: 'Out for a stroll',
  trot: 'Trotting about',
  run: 'Running!',
  sit: 'Sitting nicely',
  lie: 'Lying in the sun',
  sleep: 'Fast asleep',
  sniff: 'Sniffing something',
  dig: 'Digging a hole',
  beg: 'Begging for a treat',
  eat: 'Eating',
  roll: 'Rolling over',
  spin: 'Spinning round',
  bark: 'Woof!',
  listen: 'Listening',
}

const MODES = { follow: 'Following', stay: 'Staying put', home: 'At home' }

// Its owner's commands, then its tricks: what each button says, and the command it sends
const ORDERS = [
  { c: 'follow', label: 'Follow me', emoji: '🐾' },
  { c: 'stay', label: 'Stay', emoji: '✋' },
  { c: 'home', label: 'Go home', emoji: '🏠' },
]
const TRICKS = [
  { c: 'come', label: 'Come', emoji: '👋' },
  { c: 'sit', label: 'Sit', emoji: '🪑' },
  { c: 'lie', label: 'Lie down', emoji: '🛏️' },
  { c: 'roll', label: 'Roll over', emoji: '🌀' },
  { c: 'spin', label: 'Spin', emoji: '💫' },
  { c: 'bark', label: 'Speak', emoji: '🗣️' },
  { c: 'beg', label: 'Beg', emoji: '🥺' },
]

const WORDS = ['sit', 'stay', 'come', 'follow me', 'go home', 'lie down', 'roll over', 'spin', 'speak', 'beg', 'good dog']

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const count = new Intl.NumberFormat('en-US')
const ADDRESS = /^0x[0-9a-fA-F]{40}$/

/** "5 times", "once". */
const times = (n) => (n === 1 ? 'once' : `${count.format(n)} times`)

/** What you've done together, as one plain sentence; null before anything. */
function together(you, pronoun) {
  const parts = [you.pets && `petted ${pronoun} ${times(you.pets)}`, you.fetches && `played fetch ${times(you.fetches)}`, you.treats && `given ${pronoun} ${count.format(you.treats)} ${you.treats === 1 ? 'treat' : 'treats'}`, you.talks && `chatted ${times(you.talks)}`].filter(Boolean)
  if (!parts.length) return null
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  return `You've ${list}.`
}

/** A short address: 0x1234…abcd. */
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`

/** Its owner's settings: name, its own address, its home island, and two switches. */
function Settings({ info, mine, plots, onSetting }) {
  const [name, setName] = useState(info.n)
  const [profile, setProfile] = useState(info.p ?? '')
  const pronoun = info.s === 'girl' ? 'her' : 'him'
  const profileOk = profile.trim() === '' || ADDRESS.test(profile.trim())
  const saveName = (event) => {
    event.preventDefault()
    const next = name.trim()
    if (next && next !== info.n) onSetting({ name: next })
  }
  const saveProfile = (event) => {
    event.preventDefault()
    if (profileOk && profile.trim().toLowerCase() !== (info.p ?? '')) onSetting({ profile: profile.trim() })
  }
  const home = mine?.home ?? null
  return (
    <section className={styles.pet__section}>
      <h3 className={styles.pet__title}>Settings</h3>
      <form className={styles.pet__field} onSubmit={saveName}>
        <label htmlFor={`petName${info.id}`}>Name</label>
        <div className={styles.pet__inline}>
          <input id={`petName${info.id}`} type="text" value={name} maxLength={PET_NAME_MAX} autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} />
          <button type="submit" className={styles.pet__btn} disabled={!name.trim() || name.trim() === info.n}>
            Save
          </button>
        </div>
      </form>
      <form className={styles.pet__field} onSubmit={saveProfile}>
        <label htmlFor={`petProfile${info.id}`}>{info.s === 'girl' ? 'Her' : 'His'} wallet or Universal Profile</label>
        <div className={styles.pet__inline}>
          <input id={`petProfile${info.id}`} type="text" value={profile} placeholder="0x…" autoComplete="off" spellCheck={false} onChange={(event) => setProfile(event.target.value)} aria-invalid={!profileOk} />
          <button type="submit" className={styles.pet__btn} disabled={!profileOk || profile.trim().toLowerCase() === (info.p ?? '')}>
            Save
          </button>
        </div>
        <span className={styles.pet__hint}>{profileOk ? `Its picture becomes ${pronoun} avatar, and ${pronoun} card links to it.` : 'That isn’t an address (0x and 40 characters).'}</span>
      </form>
      <div className={styles.pet__field}>
        <label htmlFor={`petHome${info.id}`}>Home island</label>
        <select id={`petHome${info.id}`} value={home ?? ''} onChange={(event) => onSetting({ home: event.target.value === '' ? null : Number(event.target.value) })}>
          <option value="">No home</option>
          {plots.map((plot) => (
            <option key={plot} value={plot}>
              Island #{plot}
            </option>
          ))}
          {home !== null && !plots.includes(home) && <option value={home}>Island #{home} (not yours now)</option>}
        </select>
        <span className={styles.pet__hint}>{plots.length ? `When ${pronoun === 'her' ? 'she' : 'he'} isn’t with you, ${pronoun === 'her' ? 'she' : 'he'} plays there for everyone to meet.` : 'Own an island to give your dog a home.'}</span>
      </div>
      <label className={styles.pet__switch}>
        <input type="checkbox" checked={Boolean(mine?.out)} onChange={(event) => onSetting({ out: event.target.checked })} />
        Comes out with me when I’m on the island
      </label>
      <label className={styles.pet__switch}>
        <input type="checkbox" checked={Boolean(mine?.chatAll)} onChange={(event) => onSetting({ chatAll: event.target.checked })} />
        Chats with everyone (from {pronoun} bowl), not just me
      </label>
    </section>
  )
}

/**
 * @param {{ open: boolean, info: { id: number, o: string, b: string, n: string, s: string, p?: string, h?: number }, act: string|null, you: object|null, mine: object|null, plots: number[], signedIn: boolean, onAction: (kind: 'pet'|'throw'|'treat') => void, onCommand: (c: string) => void, onSetting: (fields: object) => void, onFed: () => void, onExited: () => void }} props
 * `you` is how you stand with it (the presence server's petyou), `mine` its entry in your My pets
 * when it's yours (with `plots`, your islands), `act` what it was doing when the card opened.
 */
export default function PetCard({ open, info, act, you, mine, plots, signedIn, onAction, onCommand, onSetting, onFed, onExited }) {
  const dialogRef = useRef(null)
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  const { format: price } = useCoinPrice()
  const [step, setStep] = useState(null)
  const breed = findBreed(info.b)
  const { profile: own } = useProfile(info.p ?? null)
  const { profile: owner } = useProfile(info.o)
  // Its own profile picture once its owner gives it an address with one; its breed's emoji until then
  const picture = own?.profileImage && !isDefaultPfp(own.profileImage) ? own.profileImage : null
  const ownerName = owner?.username || owner?.name || short(info.o)
  const isOwner = Boolean(you?.owner)
  const pronoun = info.s === 'girl' ? 'her' : 'him'
  const subject = info.s === 'girl' ? 'She' : 'He'

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const close = () => !step && dialogRef.current?.close()
  const run = (kind) => {
    onAction(kind)
    close()
  }
  const order = (c) => {
    onCommand(c)
    if (c !== 'home' && c !== 'stay') close()
  }

  const feed = async (pack) => {
    if (step) return
    setStep('Pricing…')
    try {
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'petfood', items: [String(info.id), pack.id], onStep: setStep })
      toast(result ? `${info.n}’s bowl is fuller. ${subject}’s thrilled!` : `Payment sent. ${info.n}’s bowl fills shortly.`, result ? 'success' : 'info')
      onFed()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    }
    setStep(null)
  }

  const here = Boolean(you?.here ?? mine?.here)
  const affection = you?.affection ?? 0
  const hearts = you?.hearts ?? 0
  const treatsLeft = isOwner ? null : signedIn ? (you?.treatsLeft ?? PET_VISITOR_TREATS) : 0
  const bowl = you?.bowl ?? mine?.bowl ?? null
  const empty = bowl ? bowl.chatsLeft <= 0 : false
  const sentence = you ? together(you, pronoun) : null
  const mode = you?.mode ?? mine?.mode ?? null
  const doing = here ? (act === 'bark' && isSeal(breed) ? 'Arf arf!' : (DOING[act] ?? 'Around the island')) : 'Not on the island right now'

  return (
    <IslandSheet ref={dialogRef} lightDismiss={!step} className={styles.pet} aria-label={info.n} onCancel={(event) => step && event.preventDefault()} onExited={onExited}>
      {open && (
        <>
          <header className={styles.pet__head}>
            <span className={styles.pet__avatar} aria-hidden="true">
              {picture ? (
                // Profile pictures come from IPFS gateways the image optimizer isn't set up for
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.pet__picture} src={picture} alt="" />
              ) : (
                '🐕'
              )}
            </span>
            <div className={styles.pet__who}>
              <span className={styles['pet__title-row']}>
                <strong className={styles.pet__name}>{info.n}</strong>
                {info.p && (
                  <a className={styles.pet__up} href={`https://universaleverything.io/${info.p}`} target="_blank" rel="noopener noreferrer" title="Universal Profile" aria-label={`${info.n} on Universal Everything`}>
                    <Image alt="" src={UPlogo} width={14} height={14} />
                  </a>
                )}
              </span>
              <span className={styles.pet__doing}>
                {breed?.name ?? 'Dog'} · {info.s === 'girl' ? 'Girl' : 'Boy'} · {isOwner ? 'Yours' : `${ownerName}’s`}
              </span>
              <span className={styles.pet__doing}>
                {doing}
                {here && mode && MODES[mode] ? ` · ${MODES[mode]}` : ''}
              </span>
              {info.p && (
                <Link className={styles.pet__profile} href={profilePath(info.p, own?.username)} title={`${info.n}’s profile`} target="_blank" rel="noopener noreferrer">
                  {own?.username ? `@${own.username}` : short(info.p)}
                  <ArrowUpRightIcon size={11} weight="bold" aria-hidden="true" />
                </Link>
              )}
            </div>
            <button type="button" className={styles.pet__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>

          <div className={styles.pet__bond}>
            <span className={styles.pet__hearts} role="img" aria-label={`${hearts} of 5 hearts`}>
              {[0, 1, 2, 3, 4].map((i) => (
                <HeartIcon key={i} size={18} weight={i < hearts ? 'fill' : 'regular'} className={clsx(styles.pet__heart, i < hearts && styles['pet__heart--on'])} aria-hidden="true" />
              ))}
            </span>
            <span className={styles.pet__fondness}>{petFondness(affection)}</span>
          </div>
          {(sentence || (isOwner && you?.name)) && (
            <p className={styles.pet__note}>
              {sentence}
              {isOwner && you?.name && ` ${subject} calls you ${you.name}.`}
            </p>
          )}

          {here ? (
            <div className={styles.pet__actions}>
              <button type="button" className={clsx(styles.pet__btn, styles['pet__btn--primary'])} onClick={() => run('pet')}>
                <span aria-hidden="true">🤚</span>
                Pet
              </button>
              <button type="button" className={styles.pet__btn} onClick={() => run('throw')}>
                <span aria-hidden="true">🎾</span>
                Throw ball
              </button>
              <button type="button" className={styles.pet__btn} onClick={() => run('treat')} disabled={!signedIn || (treatsLeft !== null && treatsLeft <= 0)} title={!signedIn ? 'Sign in on the island to give treats' : treatsLeft === null ? 'As many as you like' : `${treatsLeft} left today`}>
                <span aria-hidden="true">🦴</span>
                Treat{treatsLeft !== null && signedIn && <span className={styles.pet__count}>{treatsLeft}</span>}
              </button>
            </div>
          ) : (
            isOwner && (
              <button type="button" className={clsx(styles.pet__btn, styles['pet__btn--primary'])} onClick={() => order('follow')}>
                <span aria-hidden="true">🐾</span>
                Bring {pronoun} out with me
              </button>
            )
          )}
          {!signedIn && <p className={styles.pet__hint}>Sign in on the island to give treats, talk to {pronoun} and be remembered.</p>}

          {isOwner && here && (
            <section className={styles.pet__section}>
              <h3 className={styles.pet__title}>Commands</h3>
              <div className={styles.pet__actions}>
                {ORDERS.map((one) => (
                  <button key={one.c} type="button" className={clsx(styles.pet__btn, mode === one.c && styles['pet__btn--on'])} aria-pressed={mode === one.c} onClick={() => order(one.c)} disabled={one.c === 'home' && !mine?.homeOk} title={one.c === 'home' && !mine?.homeOk ? 'Give it a home island in Settings first' : undefined}>
                    <span aria-hidden="true">{one.emoji}</span>
                    {one.label}
                  </button>
                ))}
              </div>
              <div className={styles.pet__tricks}>
                {TRICKS.map((one) => (
                  <button key={one.c} type="button" className={styles.pet__chip} onClick={() => order(one.c)}>
                    <span aria-hidden="true">{one.emoji}</span>
                    {one.label}
                  </button>
                ))}
              </div>
            </section>
          )}

          {isOwner && you?.notes?.length > 0 && (
            <section className={styles.pet__section}>
              <h3 className={styles.pet__title}>What {pronoun === 'her' ? 'she' : 'he'} knows about you</h3>
              <ul className={styles.pet__notes}>
                {you.notes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            </section>
          )}

          <section className={styles.pet__section}>
            <h3 className={styles.pet__title}>{subject === 'She' ? 'Her' : 'His'} food bowl</h3>
            <div className={styles.bowl} role="meter" aria-label="Food bowl" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((bowl?.level ?? 0) * 100)}>
              <span className={clsx(styles.bowl__fill, empty && styles['bowl__fill--empty'])} style={{ width: `${Math.max(empty ? 0 : 4, (bowl?.level ?? 0) * 100)}%` }} />
            </div>
            <p className={styles.pet__hint}>
              {bowl ? (empty ? `Empty! ${subject} can only bark until someone fills it.` : `Enough for about ${count.format(bowl.chatsLeft)} chats.`) : 'Checking the bowl…'} {subject === 'She' ? 'Her' : 'His'} chats run on AI, which costs a little each time. Food fills the bowl.
            </p>
            <PayWith className={styles.pet__coin} />
            <div className={styles.pet__packs}>
              {Object.values(PET_FOOD_PACKS).map((pack) => (
                <button key={pack.id} type="button" className={styles.pet__btn} disabled={!signedIn || !address || Boolean(step)} onClick={() => feed(pack)} title={`${pack.name}: ${usd.format(pack.priceUsd)}`}>
                  <span aria-hidden="true">{pack.emoji}</span>
                  {price(pack.priceUsd)}
                </button>
              ))}
            </div>
            {step && (
              <p className={clsx(styles.pet__hint, styles['pet__hint--busy'])}>
                <Spinner size={12} label={step} /> {shortStep(step)}
              </p>
            )}
          </section>

          {isOwner && <Settings key={`${info.n}:${info.p ?? ''}`} info={info} mine={mine} plots={plots} onSetting={onSetting} />}

          <section className={styles.pet__section}>
            <h3 className={styles.pet__title}>Talk to {pronoun}</h3>
            <p className={styles.pet__hint}>
              Stand close and say something, or call &ldquo;{info.n}&rdquo; from further off.
              {isOwner ? '' : you?.chatAll ? ` ${subject} chats with everyone.` : ` ${subject} chats with ${ownerName}; with you ${pronoun === 'her' ? 'she' : 'he'} barks.`} {subject} knows:
            </p>
            <ul className={styles.pet__words}>
              {WORDS.map((word) => (
                <li key={word}>{word}</li>
              ))}
            </ul>
          </section>
        </>
      )}
    </IslandSheet>
  )
}
