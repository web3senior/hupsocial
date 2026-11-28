'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeftIcon, ArrowRightIcon } from '@phosphor-icons/react'
import DropForm from '@/components/DropForm'
import DropsHero from '@/components/DropsHero'
import { useActiveChain } from '@/hooks/useActiveChain'
import { TOKENIZE_TEMPLATES, templatePreset, tokenizeTemplate } from '@/config/tokenize'
import MyTokens from './MyTokens'
import styles from './TokenizeWizard.module.scss'

/**
 * What a template does, as short chips: who it reaches, its one tool, and the transfer terms worth
 * knowing before picking it. Read from the template itself, so a config change updates the card.
 */
const templateTraits = (template) =>
  [
    template.airdropOnly ? 'You send them' : 'People buy them',
    template.actions.includes('checkin') && 'QR check-in',
    template.actions.includes('redeem') && 'Redeem to claim',
    !template.terms.transferable && 'Soulbound',
    template.terms.revocable && 'Revocable',
  ].filter(Boolean)

/**
 * /tokenize: pick what to tokenize, then launch it in one form. The drop form does everything —
 * the template (config/tokenize.js) only says which parts of it apply and adds its own details
 * fields, so a ticket asks for a date and venue and never shows mint phases, splits or referral.
 *
 * The chosen template lives in the URL (?template=certificate), so a refresh reopens it, and the
 * drop form's own draft brings back everything typed for that template.
 */
export default function TokenizeWizard() {
  const { chainId } = useActiveChain()
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const templateId = searchParams.get('template')
  // replace, not push: picking and leaving a template are moves within one page, not history
  const setTemplateId = (id) => router.replace(id ? `${pathname}?template=${encodeURIComponent(id)}` : pathname, { scroll: false })
  // The drop the form just created, so the creator can go straight to its Tokenize page
  const [created, setCreated] = useState(null)

  const template = tokenizeTemplate(templateId)
  const preset = useMemo(() => (template ? templatePreset(template) : null), [template])

  if (!template) {
    return (
      <div className={styles.wizard}>
        {/* The same hero band as Predict and Drops, so Tokenize opens like its sibling pages */}
        <DropsHero title="Turn real things into tokens." action={<Link href="/drops">Browse drops</Link>}>
          Tickets, passes, products, items, certificates and points. No company needed.
        </DropsHero>
        <MyTokens />
        <h2 className={styles.head__section}>What do you want to tokenize?</h2>
        <ul className={styles.templates}>
          {TOKENIZE_TEMPLATES.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={styles.template}
                onClick={() => {
                  setCreated(null)
                  setTemplateId(item.id)
                }}
              >
                <span className={styles.template__head}>
                  <span className={styles.template__emoji} aria-hidden="true">
                    {item.emoji}
                  </span>
                  <ArrowRightIcon size={16} className={styles.template__arrow} aria-hidden="true" />
                </span>
                <strong className={styles.template__title}>{item.label}</strong>
                <span className={styles.template__pitch}>{item.pitch}</span>
                <span className={styles.template__traits}>
                  {templateTraits(item).map((trait) => (
                    <span key={trait} className={styles.template__trait}>
                      {trait}
                    </span>
                  ))}
                </span>
                <span className={styles.template__example}>e.g. {item.example}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className={styles.wizard__fine}>
          Company shares, a slice of revenue or rent, loans and investments are securities and need licences, so they can&rsquo;t be made here.{' '}
          <Link href="/stocks">Tokenized stocks</Link> from licensed issuers are on the stock market.
        </p>
      </div>
    )
  }

  return (
    <div className={styles.wizard}>
      <button type="button" className={styles.wizard__back} onClick={() => setTemplateId(null)}>
        <ArrowLeftIcon size={14} aria-hidden="true" /> All templates
      </button>

      <header className={styles.head}>
        <h1 className={styles.head__title}>
          <span aria-hidden="true">{template.emoji}</span> {template.label}
        </h1>
        <p className={styles.head__lead}>{template.pitch}</p>
        {template.airdropOnly && (
          <p className={styles.wizard__fine}>
            Nobody can mint these themselves. After launch, open it in Tokenize and use <strong>Send to wallets</strong> to issue them.
          </p>
        )}
      </header>

      {created && (
        <Link href={`/tokenize/${created.chainId}/${created.dropId}`} className={styles.created}>
          <span>
            <strong>
              {template.emoji} Your {template.label.toLowerCase()} is live.
            </strong>{' '}
            {template.airdropOnly ? 'Open it to send it to people.' : 'Open it to send, check in and manage it.'}
          </span>
          <span className={styles.created__cta}>Open in Tokenize →</span>
        </Link>
      )}

      <DropForm key={template.id} chainId={chainId} template={template} preset={preset} onCreated={(drop) => drop && setCreated(drop)} />
    </div>
  )
}
