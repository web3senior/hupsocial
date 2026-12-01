'use client'

/**
 * @file components/island/PlotPanels.jsx
 * @description The page-side panels for plots on Hup Island:
 *   PlotPanel        the plot you're standing on: for sale (price, buy) or owned (name, owner, and
 *                    Decorate when it's yours)
 *   PlotEditorPanel  decorating your island: the starter kit to add from, turn, size or remove the
 *                    selected one, its name and sound, save (signed) or cancel
 */

import { useState } from 'react'
import clsx from 'clsx'
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, MinusIcon, MusicNotesIcon, PaintBrushIcon, PlusIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { PLOT_NAME_MAX, PLOT_TIERS, MAX_PLOT_OBJECTS, findPlot } from '@/config/islandPlots'
import { STARTER_KIT } from '@/config/islandDecor'
import { Spinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import { toast } from '@/components/NextToast'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { normalizeIpfsUri } from '@/lib/storageHelper'
import styles from './PlotPanels.module.scss'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

/**
 * @param {number} props.plotId
 * @param {{ owner: string, name: string } | undefined} props.held
 * @param {boolean} props.mine
 * @param {string|undefined} props.wallet
 * @param {string|null} props.busy what's in progress, shown on the button
 */
export function PlotPanel({ plotId, held, mine, wallet, busy, onBuy, onConnect, onDecorate }) {
  const plot = findPlot(plotId)
  const tier = PLOT_TIERS[plot.tier]
  return (
    <section className={styles.panel} aria-label={`Island ${plotId}`}>
      <div className={styles.panel__head}>
        <span className={styles.panel__tier}>{tier.name}</span>
        <h2 className={styles.panel__title}>{held?.name || `Island #${plotId}`}</h2>
        {held?.name && <span className={styles.panel__meta}>#{plotId}</span>}
      </div>
      {held ? (
        <>
          <div className={styles.panel__owner}>
            <span className={styles.panel__label}>{mine ? 'Yours' : 'Owned by'}</span>
            {!mine && <Profile creator={held.owner} variant="compact" size={18} fingerprint={false} minimal badgeSize="xs" />}
          </div>
          {mine && (
            <button type="button" className={styles.panel__primary} onClick={onDecorate}>
              <PaintBrushIcon size={16} weight="bold" aria-hidden="true" />
              Decorate
            </button>
          )}
        </>
      ) : (
        <>
          <p className={styles.panel__text}>{tier.blurb} Yours to decorate, for {usd.format(tier.priceUsd)}.</p>
          {wallet ? (
            <button type="button" className={styles.panel__primary} onClick={onBuy} disabled={Boolean(busy)}>
              {busy ? <><Spinner size={16} label={busy} /> {busy}</> : `Buy for ${usd.format(tier.priceUsd)}`}
            </button>
          ) : (
            <button type="button" className={styles.panel__primary} onClick={onConnect}>Connect wallet to buy</button>
          )}
        </>
      )}
    </section>
  )
}

// The biggest sound an owner may upload: a short loop, not an album
const SOUND_MAX_BYTES = 4 * 1024 * 1024

/**
 * The island's own sound: an audio file the owner uploads (to IPFS), looped for visitors while they
 * stand on the island. Saved with the layout, under the same signature.
 */
function IslandSoundField({ sound, onChange }) {
  const [uploading, setUploading] = useState(false)
  const pick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('audio/')) return toast('Pick an audio file (mp3, ogg, wav or m4a)', 'error')
    if (file.size > SOUND_MAX_BYTES) return toast('Keep the sound under 4 MB', 'error')
    setUploading(true)
    try {
      const uploaded = await uploadFileToIPFS(file)
      if (!uploaded) throw new Error('The upload failed')
      onChange(normalizeIpfsUri(uploaded))
      toast(`${file.name} ready. Save to keep it`, 'success')
    } catch (error) {
      toast(error.message || 'The upload failed', 'error')
    } finally {
      setUploading(false)
    }
  }
  return (
    <div className={styles.editor__field}>
      <span className={styles.editor__label}>Island sound</span>
      <div className={styles.editor__sound}>
        <MusicNotesIcon size={16} weight="bold" aria-hidden="true" />
        <span className={styles['editor__sound-name']}>{sound ? 'Your sound plays for visitors here' : 'No sound yet'}</span>
        <label className={styles['editor__sound-button']}>
          {uploading ? <Spinner size={12} label="Uploading" /> : sound ? 'Change' : 'Upload'}
          <input type="file" accept="audio/*" onChange={pick} disabled={uploading} hidden />
        </label>
        {sound && !uploading && (
          <button type="button" className={styles['editor__sound-button']} onClick={() => onChange('')}>
            Remove
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * @param {{ plot: number, objects: object[], selected: number|null, name: string, sound: string }} props.draft
 * @param {Array<{ id: string, name: string, emoji: string, left: number }>} props.treasures legendary finds you hold, with copies free to place
 */
export function PlotEditorPanel({ draft, treasures = [], busy, onAdd, onChange, onSave, onCancel }) {
  const selected = draft.selected !== null ? draft.objects[draft.selected] : null
  const full = draft.objects.length >= MAX_PLOT_OBJECTS
  const update = (patch) =>
    onChange((current) => {
      const objects = current.objects.slice()
      objects[current.selected] = { ...objects[current.selected], ...patch(objects[current.selected]) }
      return { ...current, objects }
    })
  return (
    <section className={styles.editor} aria-label={`Decorate island ${draft.plot}`}>
      <div className={styles.editor__head}>
        <h2 className={styles.editor__title}>Decorate island #{draft.plot}</h2>
        <button type="button" className={styles.editor__close} onClick={onCancel} aria-label="Stop decorating" disabled={Boolean(busy)}>
          <XIcon size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>

      <label className={styles.editor__field}>
        <span className={styles.editor__label}>Name</span>
        <input
          className={styles.editor__input}
          value={draft.name}
          maxLength={PLOT_NAME_MAX}
          placeholder="Sunny corner"
          onChange={(event) => onChange((current) => ({ ...current, name: event.target.value }))}
        />
      </label>

      <IslandSoundField sound={draft.sound} onChange={(sound) => onChange((current) => ({ ...current, sound }))} />

      {selected ? (
        <div className={styles.editor__tools} role="group" aria-label="Selected object">
          <button type="button" onClick={() => update((o) => ({ rotation: (o.rotation ?? 0) - Math.PI / 8 }))} aria-label="Turn left" title="Turn left">
            <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => update((o) => ({ rotation: (o.rotation ?? 0) + Math.PI / 8 }))} aria-label="Turn right" title="Turn right">
            <ArrowClockwiseIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => update((o) => ({ scale: Math.max(0.5, (o.scale ?? 1) - 0.1) }))} aria-label="Smaller" title="Smaller">
            <MinusIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => update((o) => ({ scale: Math.min(2, (o.scale ?? 1) + 0.1) }))} aria-label="Bigger" title="Bigger">
            <PlusIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles['editor__tool--danger']}
            onClick={() => onChange((current) => ({ ...current, objects: current.objects.filter((_, i) => i !== current.selected), selected: null }))}
            aria-label="Remove"
            title="Remove"
          >
            <TrashIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <p className={styles.editor__hint}>Tap something below to add it, then drag it into place. Tap a placed object to turn, size or remove it.</p>
      )}

      {treasures.length > 0 && (
        <div className={styles.editor__shelf}>
          <span className={styles.editor__label}>Your treasures · found by digging</span>
          <ul className={styles.editor__items}>
            {treasures.map((item) => (
              <li key={item.id}>
                <button type="button" className={styles.editor__item} onClick={() => onAdd(item.id)} disabled={full || item.left < 1} title={item.name}>
                  <span className={styles.editor__emoji} aria-hidden="true">{item.emoji}</span>
                  <span className={styles.editor__name}>{item.name}</span>
                  <span className={styles.editor__left}>{item.left} left</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={styles.editor__shelf}>
        <span className={styles.editor__label}>Starter kit · free</span>
        <ul className={styles.editor__items}>
          {STARTER_KIT.map((item) => (
            <li key={item.id}>
              <button type="button" className={styles.editor__item} onClick={() => onAdd(item.id)} disabled={full} title={item.name}>
                <span className={styles.editor__emoji} aria-hidden="true">{item.emoji}</span>
                <span className={styles.editor__name}>{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>


      <div className={styles.editor__actions}>
        <span className={clsx(styles.editor__meta, full && styles['editor__meta--full'])}>{draft.objects.length}/{MAX_PLOT_OBJECTS} objects</span>
        <button type="button" className={styles.editor__secondary} onClick={onCancel} disabled={Boolean(busy)}>Cancel</button>
        <button type="button" className={styles.editor__primary} onClick={onSave} disabled={Boolean(busy)}>
          {busy ? <><Spinner size={14} label={busy} /> {busy}</> : 'Save'}
        </button>
      </div>
    </section>
  )
}
