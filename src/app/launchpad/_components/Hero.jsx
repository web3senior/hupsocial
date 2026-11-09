import Link from 'next/link'
import clsx from 'clsx'
import { ArrowsLeftRightIcon, ArrowUpRightIcon, CoinsIcon, FingerprintIcon, LockKeyIcon, RocketLaunchIcon, SealCheckIcon, ShieldCheckIcon, WarningIcon } from '@phosphor-icons/react/dist/ssr'
import InfoHint from '@/components/ui/InfoHint'
import { DESCRIPTION as OFFICIAL_TOKEN_NOTICE } from '@/components/launchpad/OfficialTokenNotice'
import SameAddress from './SameAddress'
import styles from './Hero.module.scss'
import { CREATOR_SHARE_LABEL, FEE_LABEL, OPENING_CAP_LABEL, PROTOCOL_SHARE_LABEL } from '@/lib/launchpad/protocol'

// The hero's first line, linked to the docs of the two protocols every launch stands on
const PROTOCOLS = [
  { label: 'Chainlink CCIP', logo: '/launchpad/chainlink.svg', href: 'https://docs.chain.link/ccip/concepts/cross-chain-token' },
  { label: 'Uniswap v4', logo: '/launchpad/uniswap.svg', href: 'https://docs.uniswap.org/contracts/v4/overview' },
]

// Each line is a property of the contracts as written, not a policy. The hint carries the detail
// and the caveat; keep both true to src/contracts/launchpad/src before changing a word.
const TRUST = [
  {
    icon: LockKeyIcon,
    title: 'Liquidity locked forever',
    hint: 'Each chain’s Uniswap v4 position is held by the launch locker, which has no function that removes liquidity. It touches the pool only to collect earned fees, and to sell a payee’s coin fees for ETH when they ask.',
  },
  {
    icon: SealCheckIcon,
    title: `${FEE_LABEL} fee, ${CREATOR_SHARE_LABEL} to the creator`,
    hint: `Every buy and sell pays ${FEE_LABEL}: ${CREATOR_SHARE_LABEL} to the creator, ${PROTOCOL_SHARE_LABEL} to Hup, fixed in the factory. The only roles left are the creator repointing where their own fees go, and the protocol recipient passing on its claim. The CCIP pool’s owner is the launch’s own cell, which can act only inside the launch transaction.`,
  },
  {
    icon: CoinsIcon,
    title: 'Supply set at launch',
    hint: 'One billion coins in all, divided among the chains by the creator, most of it on one main chain by default. Each chain mints only its market’s part, onto the curve. After that only the coin’s own CCIP pool can mint or burn: CCIP burns coins on one chain and mints the same amount on the other, so each chain’s supply moves while the worldwide total holds. That total relies on CCIP delivering only what was burned; the pool’s rate limits cap what any chain can mint in an hour.',
  },
  {
    icon: ShieldCheckIcon,
    title: `Creator buy capped at ${OPENING_CAP_LABEL}`,
    hint: `The creator’s opening buy is bundled into the launch, so no block exists where the market is live and the creator has not bought, and it can take at most ${OPENING_CAP_LABEL} of each chain’s market. There is no buy or sell tax: every trade is untaxed from the first block. The pool’s only hook is the launch factory, and it does one thing: nobody else can open the pool before the launch.`,
  },
  {
    icon: FingerprintIcon,
    title: 'Chainlink’s own pool code',
    hint: 'The CCIP pool is Chainlink’s published BurnMintTokenPool 2.0.0 bytecode. The factory refuses to deploy unless its code hash matches.',
  },
  {
    icon: ArrowsLeftRightIcon,
    title: 'No buy or sell tax',
    hint: `The token charges no buy or sell tax from the first block. Trades still pay the ${FEE_LABEL} trading fee.`,
  },
]

// The promise, what one launch transaction does (the CCT flow), the actions, the same-address picture, then the guarantees.
export default function Hero() {
  return (
    <section className={clsx('__container', styles.hero)} data-width="large" aria-labelledby="hero-title">
      <p className={styles.hero__eyebrow}>
        Built on
        {PROTOCOLS.map((protocol, i) => (
          <span key={protocol.label}>
            {i > 0 && 'and'}
            <a href={protocol.href} target="_blank" rel="noopener noreferrer">
              <img src={protocol.logo} alt="" width={14} height={14} />
              {protocol.label}
            </a>
          </span>
        ))}
      </p>
      <h1 id="hero-title" className={styles.hero__title}>
        One coin. One address. <span>Every chain.</span>
      </h1>
      <p className={styles.hero__lede}>
        One transaction deploys a Cross-Chain Token (CCT) at the same contract address on every chain you pick, registers
        it with Chainlink CCIP and links its pools, so holders can bridge it from block one. No wrapped copies, no second
        address to check.{' '}
        <a
          href="https://docs.chain.link/ccip/concepts/cross-chain-token"
          target="_blank"
          rel="noopener noreferrer"
          className={styles.hero__docs}
        >
          About CCT
          <ArrowUpRightIcon size={13} aria-hidden="true" />
        </a>
      </p>

      <div className={styles.hero__actions}>
        <Link href="/launchpad/launch" className={styles.hero__launch}>
          <RocketLaunchIcon size={18} weight="fill" aria-hidden="true" />
          Launch a coin
        </Link>
        <Link href="/launchpad/bridge" className={styles.hero__secondary}>Bridge</Link>
        <Link href="/launchpad/vaults" className={styles.hero__secondary}>Vaults</Link>
        <a href="https://ccip.chain.link/" target="_blank" rel="noopener noreferrer" className={styles.hero__secondary}>
          CCIP Explorer
          <ArrowUpRightIcon size={16} aria-hidden="true" />
        </a>
      </div>

      {/* A div, not a p: the hint renders a block tooltip, which a paragraph cannot hold */}
      <div className={styles.hero__caution}>
        <WarningIcon size={14} weight="fill" aria-hidden="true" />
        <span>No official $HUP token yet. Listings are not endorsements.</span>
        <InfoHint label="Official token">{OFFICIAL_TOKEN_NOTICE}</InfoHint>
      </div>

      <SameAddress />

      <div className={styles.hero__marquee}>
        <div className={styles.hero__track}>
          {[0, 1].map((copy) => (
            <ul key={copy} className={styles.hero__trust} aria-label={copy === 0 ? 'Guarantees' : undefined} aria-hidden={copy === 1 ? true : undefined} inert={copy === 1 ? true : undefined}>
              {TRUST.map(({ icon: Icon, title, hint }) => (
                <li key={title}>
                  <Icon size={16} weight="duotone" aria-hidden="true" />
                  <span>{title}</span>
                  <InfoHint label={title}>{hint}</InfoHint>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
    </section>
  )
}
