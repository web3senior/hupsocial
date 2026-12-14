'use client'

/**
 * @file components/island/DogCard.jsx
 * @description Coco's card, opened by tapping her on the island: how fond she is of you (hearts
 * out of five), what she's up to, Pet, Throw ball and Treat, what you've done together in a plain
 * sentence, and what she knows about you. She has her own Universal Profile on LUKSO: its picture is
 * her avatar and the card links to it. Her food bowl: her chats run on AI, paid from the
 * credit in it, so the card shows how full it is and lets anyone fill it with a treat pack (the
 * treats are theirs to give her), and who fed her most this week and ever. Then the words she knows and her latest diary line.
 */

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import clsx from 'clsx'
import { ArrowUpRightIcon, HeartIcon, XIcon } from '@phosphor-icons/react'
import IslandSheet from './IslandSheet'
import { DEFAULT_PFP, useProfile } from '@/hooks/useProfile'
import { profilePath } from '@/lib/username'
import { DOG_NAME, DOG_PROFILE, DOG_TREAT_PACKS, DOG_TREATS_PER_DAY, dogFondness } from './dogWorld'
import UPlogo from '@/../public/up.png'
import PayWith from './PayWith'
import styles from './DogCard.module.scss'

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

const WORDS = ['sit', 'stay', 'come', 'follow me', 'lie down', 'roll over', 'spin', 'speak', 'beg', 'good girl']

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const count = new Intl.NumberFormat('en-US')
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' })

/** A diary day ('20261206', UTC) as a date people read ("December 6"); as it is if it isn't one. */
const diaryDay = (day) => {
  const match = /^(\d{4})(\d{2})(\d{2})$/.exec(String(day))
  return match ? dayFormat.format(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : day
}

/** "5 times", "once". */
const times = (n) => (n === 1 ? 'once' : `${count.format(n)} times`)

/** What you've done together, as one plain sentence; null before anything. */
function together(you) {
  const parts = [you.pets && `petted her ${times(you.pets)}`, you.fetches && `played fetch ${times(you.fetches)}`, you.treats && `given her ${count.format(you.treats)} ${you.treats === 1 ? 'treat' : 'treats'}`, you.talks && `chatted ${times(you.talks)}`].filter(Boolean)
  if (!parts.length) return null
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]
  return `You've ${list}.`
}

/** One feeder on a board: their profile name, or a short address. */
function Feeder({ rank, wallet, amount }) {
  const { profile } = useProfile(wallet)
  const name = profile?.username || profile?.name || `${wallet.slice(0, 6)}…${wallet.slice(-4)}`
  return (
    <li className={styles.board__row}>
      <span className={styles.board__rank}>{rank}</span>
      <span className={styles.board__name}>{name}</span>
      <span className={styles.board__amount}>{usd.format(amount)}</span>
    </li>
  )
}

/**
 * @param {{ open: boolean, act: string|null, you: object|null, diary: { day: string, entry: string }|null, bowl: { usd: number, level: number, chatsLeft: number }|null, signedIn: boolean, busy: string|null, refresh: number, onAction: (kind: 'pet'|'throw'|'treat') => void, onBuy: (pack: string) => void, onExited: () => void }} props
 * `bowl` is the live bowl from the presence server (the card's own read stands in until it comes);
 * `busy` labels a purchase in progress; a new `refresh` reads the boards again.
 */
export default function DogCard({ open, act, you, diary, bowl, signedIn, busy, refresh, onAction, onBuy, onExited }) {
  const dialogRef = useRef(null)
  const [shop, setShop] = useState(null)
  const [board, setBoard] = useState('week')
  const { profile: own } = useProfile(DOG_PROFILE)
  // Her profile picture once it has one; her emoji until then
  const picture = own?.profileImage && own.profileImage !== DEFAULT_PFP ? own.profileImage : null

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  // Her bowl and boards, read when the card opens and after each feeding
  useEffect(() => {
    if (!open) return
    let live = true
    fetch('/api/v1/islands/dog', { cache: 'no-store' })
      .then((response) => response.json())
      .then((result) => live && result?.success && setShop(result.data))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [open, refresh])

  const close = () => dialogRef.current?.close()
  const run = (kind) => {
    onAction(kind)
    close()
  }
  const affection = you?.affection ?? 0
  const hearts = you?.hearts ?? 0
  const treatsLeft = signedIn ? (you?.treatsLeft ?? DOG_TREATS_PER_DAY) : 0
  const food = bowl ?? shop?.bowl ?? null
  const empty = food ? food.chatsLeft <= 0 : false
  const rows = (board === 'week' ? shop?.week : shop?.ever) ?? []
  const sentence = you ? together(you) : null

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.dog} aria-label={DOG_NAME} onExited={onExited}>
      {open && (
        <>
          <header className={styles.dog__head}>
            <span className={styles.dog__avatar} aria-hidden="true">
              {picture ? (
                // Her profile picture comes from IPFS gateways the image optimizer isn't set up for
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.dog__picture} src={picture} alt="" />
              ) : (
                '🐕'
              )}
            </span>
            <div className={styles.dog__who}>
              <span className={styles['dog__title-row']}>
                <strong className={styles.dog__name}>{DOG_NAME}</strong>
                {/* The Universal Profile mark beside her name, as people's profiles carry it */}
                <a className={styles.dog__up} href={`https://universaleverything.io/${DOG_PROFILE}`} target="_blank" rel="noopener noreferrer" title="Universal Profile" aria-label={`${DOG_NAME} on Universal Everything`}>
                  <Image alt="" src={UPlogo} width={14} height={14} />
                </a>
              </span>
              <span className={styles.dog__doing}>{DOING[act] ?? 'Around the island'}</span>
              <Link className={styles.dog__profile} href={profilePath(DOG_PROFILE, own?.username)} title={`${DOG_NAME}'s Universal Profile on LUKSO`} target="_blank" rel="noopener noreferrer">
                Universal Profile
                <ArrowUpRightIcon size={11} weight="bold" aria-hidden="true" />
              </Link>
            </div>
            <button type="button" className={styles.dog__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>

          <div className={styles.dog__bond}>
            <span className={styles.dog__hearts} role="img" aria-label={`${hearts} of 5 hearts`}>
              {[0, 1, 2, 3, 4].map((i) => (
                <HeartIcon key={i} size={18} weight={i < hearts ? 'fill' : 'regular'} className={clsx(styles.dog__heart, i < hearts && styles['dog__heart--on'])} aria-hidden="true" />
              ))}
            </span>
            <span className={styles.dog__fondness}>{dogFondness(affection)}</span>
          </div>
          {(you?.name || sentence) && (
            <p className={styles.dog__note}>
              {sentence}
              {you?.name && ` She calls you ${you.name}.`}
            </p>
          )}

          <div className={styles.dog__actions}>
            <button type="button" className={clsx(styles.dog__btn, styles['dog__btn--primary'])} onClick={() => run('pet')}>
              <span aria-hidden="true">🤚</span>
              Pet
            </button>
            <button type="button" className={styles.dog__btn} onClick={() => run('throw')}>
              <span aria-hidden="true">🎾</span>
              Throw ball
            </button>
            <button type="button" className={styles.dog__btn} onClick={() => run('treat')} disabled={!signedIn || treatsLeft <= 0} title={signedIn ? `${treatsLeft} left` : 'Sign in on the island to give treats'}>
              <span aria-hidden="true">🦴</span>
              Treat{signedIn && <span className={styles.dog__count}>{treatsLeft}</span>}
            </button>
          </div>
          {signedIn ? (
            <p className={styles.dog__hint}>
              {DOG_TREATS_PER_DAY} free treats a day{you?.bought ? `, plus ${count.format(you.bought)} you bought` : ''}.
            </p>
          ) : (
            <p className={styles.dog__hint}>Sign in on the island to give her treats, talk to her and be remembered.</p>
          )}

          {you?.notes?.length > 0 && (
            <section className={styles.dog__section}>
              <h3 className={styles.dog__title}>What she knows about you</h3>
              <p className={styles.dog__hint}>Things you&apos;ve told her about yourself while chatting. She brings them up next time.</p>
              <ul className={styles.dog__notes}>
                {you.notes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            </section>
          )}

          <section className={styles.dog__section}>
            <h3 className={styles.dog__title}>Her food bowl</h3>
            <div className={styles.bowl} role="meter" aria-label="Food bowl" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((food?.level ?? 0) * 100)}>
              <span className={clsx(styles.bowl__fill, empty && styles['bowl__fill--empty'])} style={{ width: `${Math.max(empty ? 0 : 4, (food?.level ?? 0) * 100)}%` }} />
            </div>
            <p className={styles.dog__hint}>
              {food ? (empty ? 'Empty! She can only bark until someone fills it.' : `Enough for about ${count.format(food.chatsLeft)} chats.`) : 'Checking her bowl…'} Her chats run on AI, which costs a little each time. Buying her treats fills it.
            </p>
            <PayWith className={styles.dog__coin} />
            <div className={styles.dog__packs}>
              {Object.values(DOG_TREAT_PACKS).map((pack) => (
                <button key={pack.id} type="button" className={styles.dog__btn} disabled={!signedIn || Boolean(busy)} onClick={() => onBuy(pack.id)}>
                  <span aria-hidden="true">🦴</span>
                  {pack.treats} treats · {usd.format(pack.priceUsd)}
                </button>
              ))}
            </div>
            {busy && <p className={clsx(styles.dog__hint, styles['dog__hint--busy'])}>{busy}</p>}
          </section>

          <section className={styles.dog__section}>
            <div className={styles.board__head}>
              <h3 className={styles.dog__title}>Fed by</h3>
              <div className={styles.board__tabs} role="group" aria-label="When">
                <button type="button" className={clsx(styles.board__tab, board === 'week' && styles['board__tab--on'])} aria-pressed={board === 'week'} onClick={() => setBoard('week')}>
                  This week
                </button>
                <button type="button" className={clsx(styles.board__tab, board === 'ever' && styles['board__tab--on'])} aria-pressed={board === 'ever'} onClick={() => setBoard('ever')}>
                  All time
                </button>
              </div>
            </div>
            {rows.length ? (
              <ol className={styles.board}>
                {rows.map((row, i) => (
                  <Feeder key={row.wallet} rank={i + 1} wallet={row.wallet} amount={row.usd} />
                ))}
              </ol>
            ) : (
              <p className={styles.dog__hint}>{board === 'week' ? 'Nobody yet this week. Be the first!' : 'Nobody yet. Be the first!'}</p>
            )}
          </section>

          <section className={styles.dog__section}>
            <h3 className={styles.dog__title}>Talk to her</h3>
            <p className={styles.dog__hint}>Stand close and say something, or call &ldquo;{DOG_NAME}&rdquo; from further off. She knows:</p>
            <ul className={styles.dog__words}>
              {WORDS.map((word) => (
                <li key={word}>{word}</li>
              ))}
            </ul>
          </section>

          {diary?.entry && (
            <section className={styles.dog__section}>
              <h3 className={styles.dog__title}>Her diary{diary.day ? `, ${diaryDay(diary.day)}` : ''}</h3>
              <p className={styles.dog__diary}>{diary.entry}</p>
            </section>
          )}
        </>
      )}
    </IslandSheet>
  )
}
