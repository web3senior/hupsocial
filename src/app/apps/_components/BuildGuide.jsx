'use client'

import { forwardRef, useImperativeHandle, useRef } from 'react'
import { ArrowUpRightIcon } from '@phosphor-icons/react'
import CopyButton from '@/components/ui/CopyButton'
import DialogSheet from '@/components/ui/DialogSheet'
import { useClientMounted } from '@/hooks/useClientMount'
import styles from './BuildGuide.module.scss'

const SKILL_INSTALL = 'openclaw skills install hup-miniapp-skill'

const LINKS = [
  { href: '/miniapp-skill.md', label: 'Guide' },
  { href: '/miniapp-sdk.js', label: 'SDK source' },
  { href: '/examples/miniapp-demo.html', label: 'Example app' },
  { href: 'https://docs.lukso.tech/learn/mini-apps/setting-your-grid/', label: 'LUKSO Grid' },
  { href: 'https://clawhub.ai/web3senior/skills/hup-miniapp-skill', label: 'ClawHub' },
]

/**
 * Build Guide
 * What a developer needs to get an app of their own into the directory. It waits behind a button
 * (`ref.open()`), because most visitors came to use an app, not to make one.
 */
const BuildGuide = forwardRef(function BuildGuide(_props, ref) {
  const sheetRef = useRef(null)
  // The page's own address, so a local Hup hands out a guide that exists there
  const mounted = useClientMounted()
  const origin = mounted ? window.location.origin : 'https://hup.social'

  useImperativeHandle(ref, () => ({ open: () => sheetRef.current?.open() }))

  return (
    <DialogSheet ref={sheetRef} lightDismiss className={styles.sheet} aria-label="Build your own app">
      <DialogSheet.Header title="Build your own app" onClose={() => sheetRef.current?.close()} />
      <DialogSheet.Body className={styles.guide}>
        <p className={styles.guide__intro}>One web page and the Hup SDK are enough. Apps made for Farcaster or the LUKSO Grid run as they are.</p>

        <ol className={styles.guide__steps}>
          <li>
            <strong>Build</strong>
            <p>Give this line to any AI agent, or read the guide and write it yourself.</p>
            <Command value={`Read ${origin}/miniapp-skill.md and build a Hup mini app`} title="Copy the instruction" />
            <Command value={SKILL_INSTALL} title="Copy the OpenClaw command" />
          </li>
          <li>
            <strong>Try</strong>
            <p>Open your page on its own. The SDK works outside a post too, and the example app shows every wallet call.</p>
          </li>
          <li>
            <strong>List</strong>
            <p>Listing is free. Your app shows up right away, and once a reviewer has looked at it, it can run inside posts.</p>
          </li>
        </ol>

        <ul className={styles.guide__links}>
          {LINKS.map(({ href, label }) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noopener noreferrer">
                {label}
                <ArrowUpRightIcon size={12} weight="bold" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default BuildGuide

function Command({ value, title }) {
  return (
    <span className={styles.guide__command}>
      <code>{value}</code>
      <CopyButton value={value} title={title} size={16} />
    </span>
  )
}
