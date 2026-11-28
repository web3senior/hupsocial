'use client'

import { useState, useSyncExternalStore } from 'react'
import { CheckIcon, CopyIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { SKILL_CATEGORIES, SKILL_CHAINS, formatSkillPrice } from '@/config/skills'
import { getChainIconUrl } from '@/lib/chains'
import SkillBot from './SkillBot'
import styles from './SkillDetail.module.scss'

/* The snippet carries the real origin (localhost in dev) while SSR markup stays origin-neutral */
const subscribeNever = () => () => {}
const useOrigin = () =>
  useSyncExternalStore(
    subscribeNever,
    () => window.location.origin,
    () => 'https://hup.social',
  )

const EXAMPLE_TOKEN = '0x4200000000000000000000000000000000000006'

/** A filled-in query for an endpoint, so the snippet runs as pasted. */
const exampleQuery = (endpoint) => {
  const values = {
    chainId: '8453',
    token: EXAMPLE_TOKEN,
    fromToken: 'native',
    toToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    amount: '1000000000000000',
    fromAddress: '0xYourWallet',
    payWith: 'native',
  }
  return endpoint.params
    .filter((param) => param.required && values[param.name])
    .map((param) => `${param.name}=${values[param.name]}`)
    .join('&')
}

const snippetFor = (origin, endpoint) => {
  const url = `${origin}${endpoint.path}?${exampleQuery(endpoint)}`
  if (!endpoint.priceUsd) return `curl "${url}"`
  return [
    "import { x402Client, wrapFetchWithPayment } from '@x402/fetch'",
    "import { registerExactEvmScheme } from '@x402/evm/exact/client'",
    "import { privateKeyToAccount } from 'viem/accounts'",
    '',
    'const client = new x402Client()',
    'registerExactEvmScheme(client, { signer: privateKeyToAccount(process.env.PRIVATE_KEY) })',
    'const pay = wrapFetchWithPayment(fetch, client)',
    '',
    `const res = await pay('${url}')`,
    'const { data } = await res.json()',
  ].join('\n')
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* clipboard denied — the text stays selectable */
    }
  }

  return (
    <button type="button" className={styles.detail__copy} onClick={copy} aria-live="polite">
      {copied ? <CheckIcon size={14} aria-hidden="true" /> : <CopyIcon size={14} aria-hidden="true" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

/**
 * Everything about one skill: what it does, each endpoint with its parameters, a response
 * example and a snippet to call it, and the chains it covers. Shared by the dialog on
 * /agents/skills and the skill's own page.
 * @param {{skill: object, stats?: Record<string, object>, headingLevel?: 'h1'|'h2'}} props
 */
export default function SkillDetail({ skill, stats = {}, headingLevel: Heading = 'h2' }) {
  const origin = useOrigin()
  const category = SKILL_CATEGORIES[skill.category]
  const calls24h = skill.endpoints.reduce((sum, endpoint) => sum + (stats[endpoint.id]?.calls24h ?? 0), 0)

  return (
    <article className={styles.detail}>
      <header className={styles.detail__header}>
        <SkillBot category={skill.category} activity={Math.min(1, calls24h / 500)} size={88} className={styles.detail__bot} />
        <div className={styles.detail__heading}>
          <span className={styles.detail__category}>{category?.label}</span>
          <Heading className={styles.detail__name}>{skill.name}</Heading>
          <p className={styles.detail__tagline}>{skill.tagline}</p>
        </div>
      </header>

      <p className={styles.detail__description}>{skill.description}</p>

      {skill.endpoints.map((endpoint) => (
        <section key={endpoint.id} className={styles.endpoint} aria-label={`${endpoint.method} ${endpoint.path}`}>
          <div className={styles.endpoint__head}>
            <span className={styles.endpoint__method}>{endpoint.method}</span>
            <code className={styles.endpoint__path}>{endpoint.path}</code>
            <span className={clsx(styles.endpoint__price, !endpoint.priceUsd && styles['endpoint__price--free'])}>
              {formatSkillPrice(endpoint.priceUsd)}
              {endpoint.priceUsd > 0 && <small> / call</small>}
            </span>
          </div>
          <p className={styles.endpoint__summary}>{endpoint.summary}</p>

          <dl className={styles.endpoint__params}>
            {endpoint.params.map((param) => (
              <div key={param.name} className={styles.endpoint__param}>
                <dt>
                  <code>{param.name}</code>
                  {!param.required && <small>optional</small>}
                </dt>
                <dd>{param.description}</dd>
              </div>
            ))}
          </dl>

          <div className={styles.endpoint__block}>
            <span className={styles.endpoint__label}>{endpoint.priceUsd ? 'Call it with x402' : 'Call it'}</span>
            <div className={styles.endpoint__code}>
              <pre>{snippetFor(origin, endpoint)}</pre>
              <CopyButton text={snippetFor(origin, endpoint)} />
            </div>
          </div>

          <div className={styles.endpoint__block}>
            <span className={styles.endpoint__label}>Response data</span>
            <pre className={styles.endpoint__example}>{JSON.stringify(endpoint.example, null, 2)}</pre>
          </div>
        </section>
      ))}

      <section className={styles.chains} aria-label="Chains">
        <span className={styles.endpoint__label}>Chains</span>
        <ul className={styles.chains__list}>
          {skill.chains.map((chain) => {
            const icon = getChainIconUrl(chain.id)
            return (
              <li key={chain.id} className={styles.chains__item}>
                {icon && <img src={icon} alt="" width={16} height={16} loading="lazy" />}
                {SKILL_CHAINS[chain.id]}
                {chain.coverage === 'basic' && <small className={styles.chains__basic}>basic</small>}
              </li>
            )
          })}
        </ul>
      </section>
    </article>
  )
}
