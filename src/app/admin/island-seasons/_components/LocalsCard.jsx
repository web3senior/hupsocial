'use client'

/**
 * @file app/admin/island-seasons/_components/LocalsCard.jsx
 * @description What Hup Island's regulars (Mara the fisher, Kai the surfer, Juno the gardener)
 * know, for the admin (lib/islandLocalsAdmin.js): one text every regular knows and one each, added
 * to their AI prompt like Coco's knowledge. The presence server picks a change up within half a
 * minute.
 */

import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { LOCAL_KNOWLEDGE_ALL } from '@/components/island/localsWorld'
import { ADMIN_PASS_HEADER, encodeAdminPass } from '@/lib/adminPass'
import styles from '../page.module.scss'

const LOCALS_KEY = '/api/v1/admin/island-locals'

/** One text to edit: the admin's typing, else what's saved, with its length and a Save button. */
function KnowledgeBox({ title, lead, label, placeholder, saved, max, busy, onSave }) {
  const [draft, setDraft] = useState(null)
  const text = draft ?? saved
  const changed = text.trim() !== saved.trim()
  const long = text.trim().length > max

  return (
    <>
      <h3 className={styles.admin__subheading}>{title}</h3>
      <p className={styles.admin__lead}>{lead}</p>
      <textarea
        className={clsx(styles.admin__input, styles.admin__textarea)}
        value={text}
        onChange={(event) => setDraft(event.target.value)}
        rows={4}
        placeholder={placeholder}
        aria-label={label}
      />
      <div className={styles.admin__actions} style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <span className={clsx(styles.admin__muted, long && styles.admin__error)}>
          {text.trim().length} / {max}
        </span>
        <button
          type="button"
          className={styles.admin__primary}
          disabled={Boolean(busy) || !changed || long}
          onClick={async () => {
            if (await onSave(text)) setDraft(null)
          }}
        >
          {busy === 'self' ? <><Spinner size={14} label="Saving" /> Saving…</> : 'Save'}
        </button>
      </div>
    </>
  )
}

export default function LocalsCard({ adminPass }) {
  const { data, error, mutate } = useSWR(LOCALS_KEY, adminPass.adminFetch)
  const [busy, setBusy] = useState(null)

  const save = async (key, text, who) => {
    setBusy(key)
    try {
      const response = await fetch(LOCALS_KEY, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [ADMIN_PASS_HEADER]: encodeAdminPass(adminPass.pass) },
        body: JSON.stringify({ action: 'knowledge', key, text }),
      })
      const result = await response.json()
      if (!result.success) throw new Error(result.error || 'Could not save')
      await mutate(result.data, { revalidate: false })
      toast(`Saved. ${who} within half a minute`, 'success')
      return true
    } catch (failure) {
      toast(failure.message, 'error')
      return false
    } finally {
      setBusy(null)
    }
  }
  // What a box shows on its button: its own save running, or another's (all wait for it)
  const busyFor = (key) => (busy === key ? 'self' : busy)

  return (
    <section className={styles.admin__card}>
      <h2 className={styles.admin__heading}>Island locals</h2>
      {error ? (
        <p className={styles.admin__error}>{error.message}</p>
      ) : !data ? (
        <ContentSpinner />
      ) : (
        <>
          <p className={styles.admin__lead}>
            Facts the regulars can talk about, one per line. They&apos;re added to their AI prompt and they say them in their own words when they come up. They already know who they are, each
            other, Coco and the island&apos;s places.
          </p>
          <KnowledgeBox
            title="What everyone knows"
            lead="Every regular knows these: news on the island, Hup, LUKSO, events."
            label="What every local knows"
            placeholder={'Hup is a social app on LUKSO where people post, chat and play.\nThis weekend there is a treasure hunt on the island.'}
            saved={data.everyone}
            max={data.knowledgeMax}
            busy={busyFor(LOCAL_KNOWLEDGE_ALL)}
            onSave={(text) => save(LOCAL_KNOWLEDGE_ALL, text, 'Mara, Kai and Juno know it')}
          />
          {data.locals.map((local) => (
            <KnowledgeBox
              key={local.key}
              title={`${local.emoji} What ${local.name} knows`}
              lead={`Only ${local.name} the ${local.role.toLowerCase()} knows these.`}
              label={`What ${local.name} knows`}
              placeholder={`Things only ${local.name} would know…`}
              saved={local.knowledge}
              max={data.knowledgeMax}
              busy={busyFor(local.key)}
              onSave={(text) => save(local.key, text, `${local.name} knows it`)}
            />
          ))}
        </>
      )}
    </section>
  )
}
