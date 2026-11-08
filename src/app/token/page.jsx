import Link from 'next/link'
import Image from 'next/image'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import {
  ArrowRightIcon,
  CoinsIcon,
  FireIcon,
  LockKeyIcon,
  RocketLaunchIcon,
  SparkleIcon,
  StackIcon,
  UsersThreeIcon,
  VaultIcon,
} from '@phosphor-icons/react/dist/ssr'
import PageTitle from '@/components/PageTitle'
import { HUP_ALLOCATION, HUP_LAUNCH_TARGETS, HUP_TOKEN } from '@/config/token'
import { ACHIEVEMENT_BONUSES, ACHIEVEMENT_GRANTED_CAP, achievementBonusLabel } from '@/config/points'
import { readAchievementCatalog } from '@/lib/achievementCatalog'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import TokenNavigation from './_components/TokenNavigation'
import styles from './page.module.scss'

export const metadata = {
  title: '$HUP',
  description: 'Earn $HUP by using Hup: fixed supply, no VC round, bought back with launchpad revenue.',
}

// The one thing this page asks a visitor to do
const EARN_HREF = '/leaderboard?period=season'

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const supply = compact.format(HUP_TOKEN.totalSupply)
const communityShare = HUP_ALLOCATION.filter((item) => item.community).reduce((sum, item) => sum + item.share, 0)
const airdropShare = HUP_ALLOCATION.find((item) => item.bucket === 'Airdrops')?.share ?? 0
const buybackPercent = `${HUP_TOKEN.buybackShare * 100}%`

const EARN_STEPS = [
  { title: 'Be active on Hup', text: 'Post, get likes and tips, follow people and launch coins. Trading earns no points.' },
  { title: 'Collect season points', text: 'Points count once your profile is 7 days old, and achievements boost them.' },
  {
    title: 'Get $HUP at launch',
    text: `${airdropShare}% of the supply goes to airdrops. Season 1 is paid at launch, with more seasons after.`,
  },
]

const PRINCIPLES = [
  { icon: CoinsIcon, title: `${supply} fixed supply`, text: 'Minted once at launch. Nobody can mint more, ever.' },
  {
    icon: UsersThreeIcon,
    title: 'No VC round',
    text: 'No investors get in before the community. Most of the supply goes to the people who use Hup.',
  },
  {
    icon: FireIcon,
    title: 'Real buybacks',
    text: `${buybackPercent} of the launchpad's protocol fees buy $HUP back and burn it, enforced by contract.`,
  },
  { icon: StackIcon, title: 'Built to be used', text: 'Stake it for community rewards, and pair new launchpad coins against it.' },
]

const FLOW = [
  { icon: RocketLaunchIcon, title: 'Coins trade', text: 'Every trade on the Hup launchpad pays a fee.' },
  {
    icon: VaultIcon,
    title: 'The splitter takes the protocol share',
    text: 'Half goes to the treasury, half is locked for buybacks. Nobody, the team included, can withdraw it.',
  },
  { icon: LockKeyIcon, title: 'Locked until $HUP exists', text: 'The buyback half waits onchain, where anyone can watch it grow.' },
  {
    icon: FireIcon,
    title: 'Bought and burned',
    text: 'After launch, a buyback vault spends it on $HUP and burns what it buys. Anyone can trigger a run.',
  },
]

const FAQ = [
  {
    q: 'Can I buy $HUP now?',
    a: 'No. $HUP does not exist yet and there is no sale. Any $HUP trading today is not ours: the official contract address will be published on this page only.',
  },
  {
    q: 'When does $HUP launch?',
    a: 'When the targets above are met, not on a fixed date. Season 1 runs until then, and its snapshot date is announced 2 weeks ahead.',
  },
  {
    q: 'Which chain will $HUP be on?',
    a: 'One or two chains at launch, chosen by where Hup’s users and demand are, with more added later. The supply stays the same 1B however many chains it moves across.',
  },
  {
    q: 'Will there be a token sale?',
    a: 'Not before launch. There is no private round, whitelist or discounted allocation. If a public sale happens, everyone pays the same price and the terms are announced here first.',
  },
  {
    q: 'How are team tokens and funds kept safe?',
    a: 'Team and advisor tokens are locked behind cliffs in vesting contracts anyone can inspect. The treasury sits in a multisig, and the buyback half of every fee can only reach a buyback vault.',
  },
  {
    q: 'How firm are these numbers?',
    a: 'This is the plan as it stands. Allocations and vesting can still change until launch; anything final is announced on Hup first.',
  },
]

// $HUP's public story before its TGE: earning comes first, the details follow for those who want them.
export default async function TokenPage() {
  const catalog = await readAchievementCatalog()
  const achievementBoosts = Object.entries(ACHIEVEMENT_BONUSES)
    .filter(([id]) => catalog.some((item) => item.id === id && item.listed))
    .map(([id, rule]) => ({
      id,
      name: catalog.find((item) => item.id === id)?.name ?? id,
      points: rule.points,
      label: achievementBonusLabel(id),
    }))
    .sort((a, b) => b.points - a.points)

  const splitters = Object.entries(HUP_TOKEN.feeSplitters).filter(([key]) => LAUNCH_CHAINS[key])

  return (
    <>
      <PageTitle name="$HUP" />
      <div className={styles.token}>
        <div className={clsx('__container', styles.token__container)} data-width="xlarge">
          <TokenNavigation />
          <div className={styles.token__content}>
            <header id="token-overview" className={styles.hero}>
              <div className={styles.hero__copy}>
                <span className={styles.hero__eyebrow}>
                  <SparkleIcon size={16} weight="fill" aria-hidden="true" />
                  The Hup platform token
                  <span className={styles.hero__beta}>Beta</span>
                </span>
                <h1 className={styles.hero__title}>
                  Use Hup.
                  <br />
                  Earn <span>{HUP_TOKEN.symbol}.</span>
                </h1>
                <p className={styles.hero__lede}>
                  Season 1 is live. Your posts, likes, tips and coin launches earn points, and your points become your share of the
                  $HUP airdrop at launch.
                </p>
                <div className={styles.hero__actions}>
                  <Link href={EARN_HREF} className={clsx(styles.hero__button, styles['hero__button--primary'])}>
                    Start earning <ArrowRightIcon size={16} aria-hidden="true" />
                  </Link>
                </div>
                <p className={styles.hero__note}>Not launched yet, nothing to buy. Details can change before launch.</p>
              </div>
              <div className={styles.hero__visual} aria-hidden="true">
                <Image
                  src="/token/hup-chrome.png"
                  alt=""
                  width={1254}
                  height={1254}
                  sizes="(max-width: 760px) 85vw, 440px"
                  className={styles.hero__artwork}
                />
              </div>
            </header>

            <dl className={styles.metrics} aria-label="$HUP at a glance">
              <div className={styles.metrics__item}>
                <dt>For airdrops</dt>
                <dd>
                  {airdropShare}
                  <span>% of supply</span>
                </dd>
              </div>
              <div className={styles.metrics__item}>
                <dt>For the community</dt>
                <dd>
                  {communityShare}
                  <span>% of supply</span>
                </dd>
              </div>
              <div className={styles.metrics__item}>
                <dt>Total supply</dt>
                <dd>
                  {supply}
                  <span>$HUP</span>
                </dd>
              </div>
            </dl>

            <section className={styles.section} aria-labelledby="token-earn">
              <h2 id="token-earn" className={styles.section__title}>
                How to earn $HUP
              </h2>
              <ol className={styles.steps}>
                {EARN_STEPS.map((step, index) => (
                  <Rise key={step.title} as="li" className={styles.steps__item}>
                    <span className={styles.steps__number}>{index + 1}</span>
                    <h3 className={styles.steps__title}>{step.title}</h3>
                    <p className={styles.steps__text}>{step.text}</p>
                  </Rise>
                ))}
              </ol>
              {achievementBoosts.length > 0 && (
                <div className={styles.boosts}>
                  <h3 className={styles.boosts__title}>Achievements boost your points</h3>
                  <ul className={styles.boosts__list}>
                    {achievementBoosts.map((boost) => (
                      <li key={boost.id}>
                        <span>{boost.name}</span>
                        <strong>{boost.label}</strong>
                      </li>
                    ))}
                  </ul>
                  <p className={styles.boosts__note}>
                    Bonuses only top up wallets active in the season. Team-granted achievements add at most {ACHIEVEMENT_GRANTED_CAP} points
                    a season together. <Link href="/achievements">All achievements</Link>
                  </p>
                </div>
              )}
            </section>

            <section className={styles.section} aria-labelledby="token-why">
              <h2 id="token-why" className={styles.section__title}>
                Why $HUP
              </h2>
              <div className={styles.principles}>
                {PRINCIPLES.map(({ icon: Icon, title, text }) => (
                  <div key={title} className={styles.principles__item}>
                    <Icon size={24} className={styles.principles__icon} aria-hidden="true" />
                    <h3 className={styles.principles__title}>{title}</h3>
                    <p className={styles.principles__text}>{text}</p>
                  </div>
                ))}
              </div>
              <details className={styles.more}>
                <summary className={styles.more__summary}>
                  How buybacks work
                  <span aria-hidden="true">+</span>
                </summary>
                <div className={styles.more__body}>
                  <ol className={styles.flow}>
                    {FLOW.map(({ icon: Icon, title, text }, index) => (
                      <li key={title} className={styles.flow__step}>
                        <span className={styles.flow__number}>{index + 1}</span>
                        <Icon size={22} className={styles.flow__icon} aria-hidden="true" />
                        <h3 className={styles.flow__title}>{title}</h3>
                        <p className={styles.flow__text}>{text}</p>
                      </li>
                    ))}
                  </ol>
                  <div className={styles.contracts}>
                    <h3 className={styles.contracts__title}>Fee splitter contracts</h3>
                    {splitters.length ? (
                      <ul className={styles.contracts__list}>
                        {splitters.map(([key, address]) => (
                          <li key={key}>
                            <span>{LAUNCH_CHAINS[key].name}</span>
                            <a href={`${LAUNCH_CHAINS[key].explorer}/address/${address}`} target="_blank" rel="noopener noreferrer">
                              <code>{address}</code>
                            </a>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={styles.contracts__empty}>
                        Published here when the launchpad goes live on mainnet, so anyone can verify the buyback funds.
                      </p>
                    )}
                  </div>
                </div>
              </details>
            </section>

            <section className={styles.section} aria-labelledby="token-tokenomics">
              <h2 id="token-tokenomics" className={styles.section__title}>
                Tokenomics
              </h2>
              <p className={styles.section__lede}>
                {supply} $HUP, {communityShare}% of it for the community. No investor allocation. Numbers can still change until launch.
              </p>
              <div
                className={styles.allocation__bar}
                role="img"
                aria-label={HUP_ALLOCATION.map((item) => `${item.bucket} ${item.share}%`).join(', ')}
              >
                {HUP_ALLOCATION.map((item, index) => (
                  <span key={item.bucket} className={styles.allocation__segment} data-index={index} style={{ flexGrow: item.share }} />
                ))}
              </div>
              <ul className={styles.allocation}>
                {HUP_ALLOCATION.map((item, index) => (
                  <li key={item.bucket} className={styles.allocation__row}>
                    <span className={styles.allocation__swatch} data-index={index} aria-hidden="true" />
                    <span className={styles.allocation__bucket}>{item.bucket}</span>
                    <span className={styles.allocation__unlock}>{item.unlock}</span>
                    <span className={styles.allocation__share}>
                      <strong>{item.share}%</strong>
                      <small>{compact.format((HUP_TOKEN.totalSupply * item.share) / 100)}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={styles.section} aria-labelledby="token-launch">
              <h2 id="token-launch" className={styles.section__title}>
                When $HUP launches
              </h2>
              <p className={styles.section__lede}>When Hup reaches these targets, not on a date picked in advance.</p>
              <ul className={styles.targets}>
                {HUP_LAUNCH_TARGETS.map((target) => (
                  <li key={target.label} className={styles.targets__item}>
                    <strong className={styles.targets__value}>{target.value}</strong>
                    <span className={styles.targets__label}>{target.label}</span>
                    <p className={styles.targets__text}>{target.text}</p>
                  </li>
                ))}
              </ul>
            </section>

            <section className={styles.section} aria-labelledby="token-faq">
              <h2 id="token-faq" className={styles.section__title}>
                Questions
              </h2>
              <div className={styles.faq}>
                {FAQ.map(({ q, a }, index) => (
                  <details key={q} className={styles.faq__item} open={index === 0}>
                    <summary>
                      {q}
                      <span aria-hidden="true">+</span>
                    </summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </section>

            <footer className={styles.closing}>
              <span className={styles.closing__eyebrow}>Season 1 is live</span>
              <h2 className={styles.closing__title}>Your activity is your allocation.</h2>
              <p>Every post, like and tip this season counts toward the first $HUP airdrop.</p>
              <Link href={EARN_HREF} className={clsx(styles.hero__button, styles['hero__button--primary'])}>
                Start earning <ArrowRightIcon size={16} aria-hidden="true" />
              </Link>
            </footer>
          </div>
        </div>
      </div>
    </>
  )
}
