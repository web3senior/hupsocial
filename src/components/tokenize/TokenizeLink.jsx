import Link from 'next/link'
import { CaretRightIcon, CubeIcon } from '@phosphor-icons/react'
import { isV2Standard } from '@/lib/drops'
import styles from './TokenizeTools.module.scss'

/**
 * The drop page's pointer to Tokenize. A drop page is about the collection and its mint; using
 * the token — tickets, sending, taking back, redeeming — lives on its own Tokenize page, so this
 * stays one line rather than a second app inside the drop page. Shown for V2 drops only.
 */
export default function TokenizeLink({ chainId, dropId, drop }) {
  if (!drop || !isV2Standard(drop.standardId)) return null
  return (
    <Link href={`/tokenize/${chainId}/${dropId}`} className={styles.link}>
      <CubeIcon size={18} aria-hidden="true" />
      <span>
        <strong>Use this token in Tokenize</strong>
        <span>Show your ticket, redeem it, or, if you made it, send and manage it.</span>
      </span>
      <CaretRightIcon size={14} aria-hidden="true" />
    </Link>
  )
}
