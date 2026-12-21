'use client'

/**
 * @file components/island/PlotPanels.jsx
 * @description The page-side panels for plots on Hup Island:
 *   PlotPanel        the plot you're standing on: for sale (price, buy) or owned (name, owner, and
 *                    Decorate and Sell when it's yours; its market price, or Make offer, when not)
 *   PlotEditorPanel  decorating your island: the starter kit to add from, NFTs you hold to stand in
 *                    frames, turn, size or remove the selected one, its name and sound, save
 *                    (signed) or cancel
 */

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { formatEther } from 'viem'
import { ArrowClockwiseIcon, ArrowCounterClockwiseIcon, CaretDownIcon, CaretUpIcon, CrosshairIcon, MinusIcon, MusicNotesIcon, PaintBrushIcon, PlusIcon, StorefrontIcon, TelevisionSimpleIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { ISLAND_SOUND_MAX_MB, PLOT_NAME_MAX, PLOT_TIERS, findPlot } from '@/config/islandPlots'
import { MAX_ISLAND_LEVEL, islandLevel, levelStars, nextIslandLevel } from '@/config/islandLevels'
import { STARTER_KIT, findStarter } from '@/config/islandDecor'
import { ISLAND_DECOR_PRESETS } from '@/config/islandDecorPresets'
import { findTreasure } from '@/config/islandDig'
import { SHOWCASE_CHAIN_ID, SHOWCASE_FRAME, isShowcase, showcaseImageUrl, showcaseKey } from '@/config/islandShowcase'
import { useWalletNfts } from '@/hooks/useWalletNfts'
import { Spinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import { toast } from '@/components/NextToast'
import { handleBrokenImage } from '@/lib/utils'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { normalizeIpfsUri } from '@/lib/storageHelper'
import { shortStep } from '@/lib/islandClient'
import { keepOnPlot } from '@/lib/islandLayout'
import PayWith from './PayWith'
import styles from './PlotPanels.module.scss'

const usd = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat('en', { style: 'percent', maximumFractionDigits: 0 })

/**
 * @param {number} props.plotId
 * @param {{ owner: string, name: string, forSale: string|null } | undefined} props.held `forSale` is
 *   its island market price (LYX in wei) when its owner has listed it
 * @param {boolean} props.mine
 * @param {string|undefined} props.wallet
 * @param {string|null} props.busy what's in progress, shown on the button
 * @param {() => void} [props.onOwner] opens the owner's card; the owner stays a link to their profile
 *   for a middle-click or a new tab
 * @param {() => void} [props.onTv] opens the island's TV (watch it, or for its owner, the remote or
 *   a TV to buy)
 */
export function PlotPanel({ plotId, held, mine, wallet, busy, onBuy, onConnect, onDecorate, onMarket, onOwner, onTv }) {
  const plot = findPlot(plotId)
  const tier = PLOT_TIERS[plot.tier]
  const level = held ? islandLevel(held.level).level : 0
  // A small card: the island's name, number, level and owner on top, its buttons under them
  return (
    <section className={styles.panel} aria-label={`Island ${plotId}`} title={held ? tier.name : `${tier.name}: ${tier.blurb}`}>
      <div className={styles.panel__info}>
        <span className={styles.panel__title}>
          <span className={styles.panel__name}>{held?.name || `Island #${plotId}`}</span>
          <span className={styles.panel__sub}>{held?.name ? `Island #${plotId} · ${tier.name}` : held ? `${tier.name} · Owned` : `${tier.name} · For sale`}</span>
        </span>
        {held && (
          <span className={styles.panel__level} title={`Level ${level} of ${MAX_ISLAND_LEVEL}`} aria-label={`Level ${level} of ${MAX_ISLAND_LEVEL}`}>
            <span className={styles.panel__stars} aria-hidden="true">
              {Array.from({ length: MAX_ISLAND_LEVEL }, (_, i) => (
                <span key={i} className={clsx(styles.panel__star, i < level && styles['panel__star--lit'])}>★</span>
              ))}
            </span>
            Lv {level}
          </span>
        )}
      </div>
      <div className={styles.panel__actions}>
        {held && !mine && (
          <Profile
            creator={held.owner}
            variant="compact"
            size={14}
            fingerprint={false}
            minimal
            badgeSize="xs"
            linkBox={Boolean(onOwner)}
            onNavigate={(event) => {
              // A plain tap opens the card; a modified click still opens the profile in a new tab
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
              event.preventDefault()
              onOwner()
            }}
          />
        )}
        {mine && (
          <button type="button" className={styles.panel__action} onClick={onDecorate}>
            <PaintBrushIcon size={12} weight="bold" aria-hidden="true" />
            Decorate
          </button>
        )}
        {held && onTv && (held.tv || mine) && (
          <button type="button" className={styles.panel__action} onClick={onTv} title={held.tv ? 'Watch this island’s TV' : 'Put a TV on your island'}>
            <TelevisionSimpleIcon size={12} weight="bold" aria-hidden="true" />
            {held.tv ? 'TV' : 'Add TV'}
          </button>
        )}
        {held && onMarket && (
          <button type="button" className={styles.panel__action} onClick={onMarket} title={mine ? 'Sell this island' : held.forSale ? 'Buy this island' : 'Offer to buy this island'}>
            <StorefrontIcon size={12} weight="bold" aria-hidden="true" />
            {mine ? (held.forSale ? `For sale · ${lyxFormat.format(Number(formatEther(BigInt(held.forSale))))} LYX` : 'Sell') : held.forSale ? `${lyxFormat.format(Number(formatEther(BigInt(held.forSale))))} LYX` : 'Make offer'}
          </button>
        )}
        {!held && <PayWith compact className={styles.panel__coin} />}
        {!held &&
          (wallet ? (
            <button type="button" className={styles.panel__action} onClick={onBuy} disabled={Boolean(busy)}>
              {busy ? <><Spinner size={12} label={busy} /> {shortStep(busy)}</> : `Buy ${usd.format(tier.priceUsd)}`}
            </button>
          ) : (
            <button type="button" className={styles.panel__action} onClick={onConnect}>
              Buy {usd.format(tier.priceUsd)}
            </button>
          ))}
      </div>
    </section>
  )
}

/**
 * The island's level and the next one to buy: what it adds and what it costs. Paid like any island
 * purchase; the level stays with the island if it's ever sold or given away.
 */
function LevelCard({ level, upgrading, disabled, onUpgrade }) {
  const next = nextIslandLevel(level)
  return (
    <div className={styles.level}>
      <div className={styles.level__head}>
        <span className={styles.editor__label}>Island level</span>
        <span className={styles.level__stars} aria-label={`Level ${level}`}>
          {levelStars(level)}
          <span className={styles.level__dim}>{'★'.repeat(Math.max(0, MAX_ISLAND_LEVEL - level))}</span>
        </span>
      </div>
      {next ? (
        <>
          <p className={styles.level__next}>
            <strong>
              Level {next.level}: {next.name}.
            </strong>{' '}
            {next.blurb} Room for {next.objects} objects and {next.frames} NFTs.
          </p>
          <div className={styles.level__buy}>
            <PayWith compact className={styles.panel__coin} />
            <button type="button" className={styles.editor__primary} onClick={onUpgrade} disabled={disabled || Boolean(upgrading)}>
              {upgrading ? (
                <>
                  <Spinner size={14} label={upgrading} /> {shortStep(upgrading)}
                </>
              ) : (
                `Upgrade ${usd.format(next.priceUsd)}`
              )}
            </button>
          </div>
          <small className={styles.level__note}>The level stays with the island if you ever sell it.</small>
        </>
      ) : (
        <p className={styles.level__next}>Top level: everything is unlocked.</p>
      )}
    </div>
  )
}

// The biggest sound an owner may upload (the upload route allows it for island owners' audio)
const SOUND_MAX_BYTES = ISLAND_SOUND_MAX_MB * 1024 * 1024

/**
 * The island's own sound: an audio file the owner uploads (to IPFS), looped for visitors while they
 * stand on the island. Saved with the layout, under the same signature.
 */
function IslandSoundField({ sound, wallet, onChange }) {
  const [uploading, setUploading] = useState(false)
  // How much of a big upload has gone, 0 to 1
  const [progress, setProgress] = useState(0)
  const pick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('audio/')) return toast('Pick an audio file (mp3, ogg, wav or m4a)', 'error')
    if (file.size > SOUND_MAX_BYTES) return toast(`Keep the sound under ${ISLAND_SOUND_MAX_MB} MB`, 'error')
    setUploading(true)
    setProgress(0)
    try {
      const uploaded = await uploadFileToIPFS(file, { address: wallet, purpose: 'island-sound', onProgress: setProgress })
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
          {uploading ? (
            <>
              <Spinner size={12} label="Uploading" /> {percent.format(progress)}
            </>
          ) : sound ? (
            'Change'
          ) : (
            'Upload'
          )}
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
 * The NFTs your wallet holds on LUKSO, each a tap away from standing in a frame on this island: one
 * frame per NFT, as many frames as the island's level allows (`frames`). Saving checks you hold them.
 */
function ShowcaseShelf({ wallet, objects, full, frames, onAdd }) {
  const { nfts, isLoading } = useWalletNfts(wallet)
  const held = nfts.filter((nft) => nft.chainId === SHOWCASE_CHAIN_ID)
  const framed = new Set(objects.filter(isShowcase).map((object) => showcaseKey(object.nft)))
  const capped = framed.size >= frames
  return (
    <div className={styles.editor__shelf}>
      <span className={styles.editor__label}>
        Your NFTs · {framed.size}/{frames} on show
      </span>
      {isLoading ? (
        <p className={styles.editor__hint}>
          <Spinner size={12} label="Looking for your NFTs" /> Looking for your NFTs…
        </p>
      ) : held.length === 0 ? (
        <p className={styles.editor__hint}>NFTs your wallet holds on LUKSO show up here, ready to stand in a frame on your island.</p>
      ) : (
        <ul className={styles.editor__items}>
          {held.map((nft) => {
            const ref = { collection: nft.address.toLowerCase(), tokenId: nft.tokenId.toLowerCase() }
            const onShow = framed.has(showcaseKey(ref))
            return (
              <li key={nft.id}>
                <button
                  type="button"
                  className={styles.editor__item}
                  onClick={() => onAdd(SHOWCASE_FRAME.id, { nft: ref })}
                  disabled={full || capped || onShow}
                  title={onShow ? `${nft.name} is on show` : `Show ${nft.name} in a frame`}
                >
                  <img className={styles.editor__art} src={showcaseImageUrl(ref, 160)} alt="" loading="lazy" decoding="async" onError={handleBrokenImage} />
                  <span className={styles.editor__name}>{nft.name}</span>
                  {onShow && (
                    <span className={styles.editor__count} aria-label="On show">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/**
 * @param {{ plot: number, objects: object[], selected: number|null, name: string, sound: string }} props.draft
 * @param {Array<{ id: string, name: string, emoji: string, left: number }>} props.treasures legendary finds you hold, with copies free to place
 * @param {string|undefined} props.wallet the owner's wallet, whose NFTs can stand in frames
 * @param {(item: string, extra?: object) => void} props.onAdd adds an object (`extra` carries a frame's `nft`)
 * @param {number} [props.level] the island's level (config/islandLevels.js), which sets how much it holds
 * @param {string|null} [props.upgrading] the step of an upgrade being paid for, or null
 * @param {() => void} [props.onUpgrade] buys the island's next level
 * @param {(pixels: number) => void} [props.onCover] hears how many pixels of the canvas's bottom the
 *   panel covers (on phones, where it spans the width), so the camera can lift the island above it
 */
export function PlotEditorPanel({ draft, treasures = [], wallet, busy, level = 1, upgrading = null, onUpgrade, onAdd, onChange, onSave, onCancel, onCover = null }) {
  const [collapsed, setCollapsed] = useState(false)
  const [presetName, setPresetName] = useState('')
  const panel = useRef(null)
  const preset = ISLAND_DECOR_PRESETS.find((entry) => entry.name === presetName)
  const selected = draft.selected !== null ? draft.objects[draft.selected] : null
  const limits = islandLevel(level)
  const full = draft.objects.length >= limits.objects
  const update = (patch) =>
    onChange((current) => {
      const objects = current.objects.slice()
      // Growing something near the rim pulls it in, so all of it stays on the grass
      objects[current.selected] = keepOnPlot({ ...objects[current.selected], ...patch(objects[current.selected]) })
      return { ...current, objects }
    })
  const select = (index) => onChange((current) => ({ ...current, selected: current.selected === index ? null : index }))

  // How much of the world the panel hides: only when it lies across the bottom (phones); down the
  // left on wider screens it leaves the middle clear
  useEffect(() => {
    const node = panel.current
    if (!node || !onCover) return
    const measure = () => {
      const rect = node.getBoundingClientRect()
      const across = rect.width > window.innerWidth * 0.7
      onCover(across ? Math.max(0, window.innerHeight - rect.top) : 0)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      onCover(0)
    }
  }, [onCover])

  return (
    <section ref={panel} className={clsx(styles.editor, collapsed && styles['editor--collapsed'])} aria-label={`Decorate island ${draft.plot}`}>
      <div className={styles.editor__head}>
        <h2 className={styles.editor__title}>Decorate island #{draft.plot}</h2>
        <div className={styles['editor__head-actions']}>
          <button
            type="button"
            className={styles.editor__close}
            onClick={() => setCollapsed((value) => !value)}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Show the decorating panel' : 'Shrink the panel to see your island'}
            title={collapsed ? 'Show panel' : 'Shrink panel'}
          >
            {collapsed ? <CaretUpIcon size={16} weight="bold" aria-hidden="true" /> : <CaretDownIcon size={16} weight="bold" aria-hidden="true" />}
          </button>
          <button type="button" className={styles.editor__close} onClick={onCancel} aria-label="Stop decorating" disabled={Boolean(busy)}>
            <XIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>

      {!collapsed && (
      <>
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

      <IslandSoundField sound={draft.sound} wallet={wallet} onChange={(sound) => onChange((current) => ({ ...current, sound }))} />

      <LevelCard level={limits.level} upgrading={upgrading} disabled={Boolean(busy)} onUpgrade={onUpgrade} />
      <div className={styles.editor__field}>
        <label className={styles.editor__field}>
          <span className={styles.editor__label}>Decoration presets</span>
          <select
            className={styles.editor__input}
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
            disabled={Boolean(busy)}
          >
            <option value="">Choose a layout</option>
            {ISLAND_DECOR_PRESETS.map(({ name }) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <button
          type="button"
          className={styles.editor__preset}
          disabled={!preset || Boolean(busy)}
          onClick={() => onChange((current) => ({
            ...current,
            objects: preset.objects.map((object) => ({ ...object })),
            selected: null,
          }))}
        >
          {draft.objects.length ? 'Replace draft decorations' : 'Apply preset'}
        </button>
      </div>
      </>
      )}

      {draft.objects.length > 0 && (
        <div className={styles.editor__shelf}>
          <span className={styles.editor__label}>On your island · tap to pick</span>
          <ul className={styles.editor__placed}>
            {draft.objects.map((object, index) => {
              const kind = isShowcase(object) ? SHOWCASE_FRAME : (findStarter(object.item) ?? findTreasure(object.item))
              return (
                <li key={index}>
                  <button
                    type="button"
                    className={clsx(styles.editor__chip, draft.selected === index && styles['editor__chip--selected'])}
                    onClick={() => select(index)}
                    aria-pressed={draft.selected === index}
                    title={kind?.name ?? object.item}
                  >
                    <span aria-hidden="true">{kind?.emoji ?? '❔'}</span>
                    <span className={styles['editor__chip-name']}>{kind?.name ?? object.item}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}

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
          <button type="button" onClick={() => update(() => ({ x: 0, z: 0 }))} aria-label="Bring to the middle" title="Bring to the middle">
            <CrosshairIcon size={16} weight="bold" aria-hidden="true" />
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
        <p className={styles.editor__hint}>
          Add something, then drag it into place. Tap a placed object, or pick it from the list, to turn, size or remove it. Drag the view to turn it, use two fingers (or right-click) to move around, and shrink this panel to see more.
        </p>
      )}

      {!collapsed && treasures.length > 0 && (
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

      {!collapsed && wallet && <ShowcaseShelf wallet={wallet} objects={draft.objects} full={full} frames={limits.frames} onAdd={onAdd} />}

      {!collapsed && (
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
      )}

      <div className={styles.editor__actions}>
        <span className={clsx(styles.editor__meta, full && styles['editor__meta--full'])}>{draft.objects.length}/{limits.objects} objects</span>
        <button type="button" className={styles.editor__secondary} onClick={onCancel} disabled={Boolean(busy)}>Cancel</button>
        <button type="button" className={styles.editor__primary} onClick={onSave} disabled={Boolean(busy)}>
          {busy ? <><Spinner size={14} label={busy} /> {busy}</> : 'Save'}
        </button>
      </div>
    </section>
  )
}
