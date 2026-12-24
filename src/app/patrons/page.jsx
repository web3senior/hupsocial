import Image from 'next/image'
import Link from 'next/link'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import Profile from '@/components/Profile'
import { ROLE_IDS, ROLES } from '@/lib/roles'
import { listRoleHolders } from '@/lib/rolesServer'
import { fundingReady, readFunding, readUpdates } from '@/lib/patronsServer'
import { patronDollars } from '@/lib/patrons'
import { txExplorerUrl } from '@/lib/explorer'
import { resolveChain } from '@/lib/chains'
import { formatRelativeTime } from '@/lib/collectionAuditFormat'
import Visibility from './Visibility'
import Support from './Support'
import ElixirMachine from './ElixirMachine'
import ElixirTube from './ElixirTube'
import MotionToggle from './MotionToggle'
import styles from './page.module.scss'

export const metadata = {
  title: 'HUP Patrons',
  description: 'Meet the people and partners who support HUP and learn what each checkmark means.',
  alternates: { canonical: '/patrons' },
}
export const dynamic = 'force-dynamic'

const patronRoles = ROLE_IDS.filter((id) => ROLES[id].color === 'gold')
const guide = [
  ['gold', 'HUP Patrons', 'Funding members, contributors and official partners recognized by HUP.'],
  ['purple', 'HUP Team', 'The people who build and run HUP.'],
  ['green', 'Hupsters', 'Community ambassadors who introduce people to HUP and help them get started.'],
  ['blue', 'HUP Premium', 'Members with an active Premium subscription.'],
]

async function getPatrons() {
  const groups = await Promise.all(patronRoles.map(listRoleHolders))
  const members = new Map()
  groups.forEach(({ holders }, index) => {
    for (const { wallet_address: wallet } of holders) {
      if (!members.has(wallet)) members.set(wallet, [])
      members.get(wallet).push(patronRoles[index])
    }
  })
  return members
}

const percent = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
const list = new Intl.ListFormat('en-US')
const count = (n, role) => `${n.toLocaleString('en-US')}\u00a0${role}${n === 1 ? '' : 's'}`

function FundingSummary({ funding, members }) {
  const { raised, goal, supporters, purpose } = funding
  const roles = [...members.values()]
  const contributors = roles.filter((list) => list.includes('contributor')).length
  const partners = roles.filter((list) => list.includes('partner')).length

  return (
    <div className={styles.patrons__summary}>
      <div>
        <strong>{patronDollars(raised)}</strong>
        <span>raised{goal > 0 && ` of ${patronDollars(goal)}`}</span>
        {goal > 0 && <b>{percent.format(raised / goal)}</b>}
      </div>
      {goal > 0 && (
        <progress
          aria-label="Funding goal"
          aria-valuetext={`${patronDollars(raised)} raised toward ${patronDollars(goal)}`}
          value={Math.min(raised, goal)}
          max={goal}
        />
      )}
      {goal > 0 && purpose && <p>{purpose}</p>}
      <p>{count(supporters, 'supporter')} · {count(contributors, 'contributor')} · {count(partners, 'partner')}</p>
    </div>
  )
}

/** One row of a directory. Only a gift its giver chose to show has an amount and a vial. */
function Member({ wallet, roles, gift }) {
  const networks = gift?.networks.map(({ id }) => resolveChain(id)?.name ?? `Network ${id}`)
  return (
    <li className={styles.patrons__member}>
      <Profile className={styles.patrons__person} creator={wallet} directoryRoles={roles} variant="fullWithoutTime" minimal />
      <div className={styles.patrons__recognition}>
        {roles?.map((role) => ROLES[role].label).join(' · ')}
        {gift && <strong>{patronDollars(gift.cents)} <span>on {list.format(networks)}</span></strong>}
      </div>
      {gift && <ElixirTube networks={gift.networks} />}
    </li>
  )
}

// Public contributors the team has not given a gold role, so nobody who shares is left out.
function Supporters({ supporters }) {
  return (
    <section aria-labelledby="supporters">
      <h2 id="supporters" className={styles.patrons__heading}>
        Supporters <span>{supporters.length.toLocaleString('en-US')}</span>
      </h2>
      <ul className={styles.patrons__members}>
        {supporters.map(([wallet, gift]) => <Member key={wallet} wallet={wallet} gift={gift} />)}
      </ul>
    </section>
  )
}

function FundingUpdates({ updates }) {
  return (
    <section aria-labelledby="updates">
      <h2 id="updates" className={styles.patrons__heading}>What your support funded</h2>
      <ul className={styles.patrons__members}>
        {updates.map(({ id, body, createdAt }) => {
          const date = new Date(createdAt * 1000)
          return (
            <li key={id} className={styles.patrons__update}>
              <p>{body}</p>
              <time dateTime={date.toISOString()}>{formatRelativeTime(date)}</time>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function RecentContributions({ payments, members }) {
  return (
    <section aria-labelledby="recent">
      <h2 id="recent" className={styles.patrons__heading}>Recent contributions</h2>
      <div className={styles.patrons__activity}>
        {payments.length ? (
          <ul>
            {payments.map((row) => {
              const chain = resolveChain(row.network_id)
              const explorer = txExplorerUrl({ ...row, explorer_url: chain?.blockExplorers?.default?.url })
              const date = new Date(Number(row.paid_at) * 1000)
              return (
                <li key={`${row.network_id}:${row.tx_hash}`} className={styles.patrons__member}>
                  <Profile className={styles.patrons__person} creator={row.wallet} directoryRoles={members.get(row.wallet)} variant="fullWithoutTime" minimal />
                  <div className={styles.patrons__receipt}>
                    <strong>{patronDollars(Number(row.usd_cents))}</strong>
                    <time dateTime={date.toISOString()}>{formatRelativeTime(date)}</time>
                    {explorer && (
                      <a href={explorer} target="_blank" rel="noopener noreferrer">
                        View on {chain.name} <span aria-hidden="true">↗</span>
                      </a>
                    )}
                  </div>
                  <ElixirTube networks={[{ id: Number(row.network_id), cents: Number(row.usd_cents) }]} />
                </li>
              )
            })}
          </ul>
        ) : <p>No public contributions yet. Supporters choose whether to share their amounts and transaction links.</p>}
        <Visibility />
      </div>
    </section>
  )
}

export default async function PatronsPage() {
  const [members, funding] = await Promise.all([
    getPatrons(),
    fundingReady().then(async (ready) => {
      if (!ready) return null
      const [totals, story] = await Promise.all([readFunding(), readUpdates()])
      return { ...totals, ...story }
    }),
  ])
  const supporters = funding ? [...funding.gifts].filter(([wallet]) => !members.has(wallet)) : []

  return (
    <>
      <PageTitle name="HUP Patrons" containerWidth="large" />
      <div className={clsx('__container', styles.patrons)} data-width="large">
        <section className={styles.patrons__hero}>
          <div className={styles.patrons__art}>
            <ElixirMachine raised={funding?.raised} goal={funding?.goal} />
          </div>
          <MotionToggle />
          <h1>HUP <span>Patrons</span></h1>
          <p>Help build HUP. Your contributions fund new features, keep servers running and support community projects.</p>
          {funding && <FundingSummary funding={funding} members={members} />}
          <Support />
        </section>

        <section aria-labelledby="directory">
          <h2 id="directory" className={styles.patrons__heading}>
            Our patrons <span>{members.size.toLocaleString('en-US')}</span>
          </h2>
          <p className={styles.patrons__note}>
            The HUP team awards gold checkmarks to funding members, people who contribute work and official partners. Contributing money does not add one automatically.
          </p>
          {members.size ? (
            <ul className={styles.patrons__members}>
              {Array.from(members, ([wallet, roles]) => (
                <Member key={wallet} wallet={wallet} roles={roles} gift={funding?.gifts.get(wallet)} />
              ))}
            </ul>
          ) : <p>Funding members, contributors and official partners will appear here as HUP recognizes them.</p>}
        </section>

        {supporters.length > 0 && <Supporters supporters={supporters} />}

        {funding?.updates.length > 0 && <FundingUpdates updates={funding.updates} />}

        {funding && <RecentContributions payments={funding.recent} members={members} />}

        <section id="checkmarks" aria-labelledby="guide">
          <h2 id="guide" className={styles.patrons__heading}>What the checkmarks mean</h2>
          <div className={styles.patrons__guide}>
            {guide.map(([color, title, text]) => (
              <article className={styles.patrons__entry} key={color}>
                <Image src={`/icons/${color}-checkmark.svg`} alt={`${color} checkmark`} width={38} height={38} unoptimized />
                <div>
                  <h3>{title}</h3>
                  <p>
                    {text}
                    {color === 'blue' && <> <Link href="/premium">Get Premium <span aria-hidden="true">→</span></Link></>}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
