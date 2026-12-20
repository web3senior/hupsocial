'use client'

/**
 * @file components/island/PetShopPanel.jsx
 * @description Penny's pet shop: every breed she sells, by tier, the chosen one turning on a little
 * stage of its own (a PetBody, posed as on the island), girl or boy, a name (or one of the breed's,
 * rolled), and Adopt. A dog can be a gift: pick who it's for and add a line, as the Closet's gifts
 * do. Paid like the rest of the island (lib/islandClient's buyIsland, kind 'pet'), in the coin
 * PayWith picks; once it's paid `onAdopted` tells the presence server, and the dog comes out.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import clsx from 'clsx'
import useSWR from 'swr'
import { useConfig, useConnection } from 'wagmi'
import { DiceFiveIcon, GiftIcon, PauseIcon, PlayIcon, XIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import RecipientField from '@/components/ui/RecipientField'
import useMediaQuery from '@/hooks/useMediaQuery'
import { openConnect } from '@/lib/connectDialog'
import { buyIsland, declined, islandError, shortStep } from '@/lib/islandClient'
import { EMPTY_RECIPIENT, rememberRecipient } from '@/lib/recipientSearch'
import { sameAddress } from '@/lib/address'
import { LYX_CHAIN_ID, PET_BREEDS, PET_NAME_MAX, PET_SEXES, PET_TIERS, PETS_OUT_MAX, cleanPetName, findBreed } from '@/config/islandPets'
import IslandSheet from './IslandSheet'
import PayWith from './PayWith'
import { PetBody } from './Pets'
import { petParts } from './petFigure'
import { frameShopCamera, PET_PREVIEW_CAMERA, petPreviewFrame, poseShopPet } from './petPose'
import useCoinPrice from './useCoinPrice'
import usePayChain from './usePayChain'
import { PET_SHOP_KEEPER } from './PetShop'
import styles from './PetShopPanel.module.scss'

// The gift's note, as the server keeps it (lib/islandWardrobe's GIFT_NOTE_MAX)
const NOTE_MAX = 140
const SEX_LABELS = { girl: 'Girl', boy: 'Boy' }

/** Frame each breed around its own centre. A new selection always starts facing the visitor. */
function StagePet({ breed, playing }) {
  const turn = useRef(null)
  const rig = useRef({})
  const state = useRef({})
  const { dims } = petParts(breed)
  const { scale, center, depth } = petPreviewFrame(dims)
  useFrame(({ camera }, delta) => {
    poseShopPet(rig.current, dims, turn.current, state.current, delta, playing)
    frameShopCamera(camera, dims, scale, state.current)
  })
  return (
    <group ref={turn} scale={scale} position-z={depth}>
      <group position-z={-center}>
        <PetBody breed={breed} rig={rig} />
      </group>
      <mesh position-y={0.005} rotation-x={-Math.PI / 2} scale={[0.3, dims.seal ? 0.73 : center + 0.23, 1]}>
        <circleGeometry args={[1, 40]} />
        <meshBasicMaterial color="#325747" transparent opacity={0.2} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** The little stage the chosen breed stands on: a round of grass in soft light. */
function Stage({ breed }) {
  const allowMotion = useMediaQuery('(prefers-reduced-motion: no-preference)')
  const [play, setPlay] = useState(null)
  const playing = play ?? allowMotion
  const label = playing ? 'Pause pet preview' : 'Play pet preview'
  return (
    <div className={styles.shop__stage}>
      <Canvas aria-hidden="true" frameloop={playing ? 'always' : 'demand'} dpr={[1, 2]} camera={PET_PREVIEW_CAMERA} gl={{ alpha: true, antialias: true }} onCreated={({ camera }) => camera.lookAt(0, 0.47, 0)}>
        <hemisphereLight args={['#fffaff', '#ffdad3', 1.52]} />
        <directionalLight position={[-2, 4, 3]} intensity={2.2} />
        <directionalLight position={[3, 2.5, -2]} intensity={1.35} color="#ffebce" />
        <mesh position-y={-0.058}>
          <cylinderGeometry args={[1.08, 1.03, 0.11, 64]} />
          <meshLambertMaterial color="#61ad89" />
        </mesh>
        <mesh position-y={-0.02}>
          <cylinderGeometry args={[1.06, 1.09, 0.04, 64]} />
          <meshLambertMaterial color="#a6e29e" />
        </mesh>
        <StagePet key={breed.id} breed={breed} playing={playing} />
      </Canvas>
      <button type="button" className={styles.shop__motion} aria-label={label} title={label} onClick={() => setPlay(!playing)}>
        {playing ? <PauseIcon weight="fill" /> : <PlayIcon weight="fill" />}
      </button>
    </div>
  )
}

/** One of the breed's own names, other than `not` when it has more. */
const rollName = (breed, not = '') => {
  const others = breed.names.filter((name) => name !== not)
  const pool = others.length ? others : breed.names
  return pool[Math.floor(Math.random() * pool.length)]
}

const lyxFormat = new Intl.NumberFormat('en')

/**
 * @param {{ open: boolean, breedId?: string|null, owned: number, onAdopted: (name: string) => void, onExited: () => void }} props
 * `breedId` opens it on that breed (a puppy tapped in the pen); `owned` is how many dogs you have.
 */
export default function PetShopPanel({ open, breedId = null, owned = 0, onAdopted, onExited }) {
  const dialogRef = useRef(null)
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  const { format: price } = useCoinPrice()
  const [breed, setBreed] = useState(() => findBreed(breedId) ?? PET_BREEDS[0])
  const [sex, setSex] = useState('girl')
  const [name, setName] = useState('')
  const [suggestion, setSuggestion] = useState(() => rollName(findBreed(breedId) ?? PET_BREEDS[0]))
  const [giving, setGiving] = useState(false)
  const [recipient, setRecipient] = useState(EMPTY_RECIPIENT)
  const [note, setNote] = useState('')
  // The purchase's step while it runs, or null
  const [step, setStep] = useState(null)
  // How many Super Legendary seals are left (the quote refuses one when none are)
  const { data: stock, mutate: refreshStock } = useSWR(open ? '/api/v1/islands/pet-stock' : null, (url) => fetch(url).then((response) => response.json()).then((result) => result.data))
  const left = breed.limited ? stock?.seal?.left : null
  const soldOut = breed.limited && left === 0
  // A LYX price is fixed: paid on LUKSO whatever coin the shop is set to
  const priceOf = (one) => (one.priceLyx ? `${lyxFormat.format(one.priceLyx)} LYX` : price(one.priceUsd))

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const tiers = useMemo(() => Object.entries(PET_TIERS).map(([id, tier]) => ({ id, ...tier, breeds: PET_BREEDS.filter((one) => one.tier === id) })), [])
  const choose = (next, event) => {
    setBreed(next)
    setSuggestion(rollName(next))
    // Reveal the chosen pet after a tap. Keyboard navigation keeps the focused breed in view.
    if (event.detail > 0) event.currentTarget.form.scrollTop = 0
  }
  const finalName = cleanPetName(name) || suggestion
  const isSelf = giving && Boolean(recipient.address) && sameAddress(address, recipient.address)
  const ready = !step && !soldOut && (!giving || (Boolean(recipient.address) && !isSelf))
  const close = () => !step && dialogRef.current?.close()

  const adopt = async (event) => {
    event.preventDefault()
    if (!address) return openConnect()
    if (!ready) return
    setStep('Pricing…')
    try {
      const result = await buyIsland({
        config,
        address,
        walletChainId: chain?.id,
        chainId: breed.priceLyx ? LYX_CHAIN_ID : payChain.id,
        kind: 'pet',
        items: [breed.id, sex],
        name: finalName,
        gift: giving ? { to: recipient.address, note: note.trim() } : null,
        onStep: setStep,
      })
      if (giving) {
        rememberRecipient(address, recipient)
        toast(result ? `${finalName} the ${breed.name} is on the way to ${recipient.input}. Lovely!` : 'Payment sent. Your gift will arrive shortly.', result ? 'success' : 'info')
      } else {
        toast(result ? `Meet ${finalName}! ${sex === 'girl' ? 'She' : 'He'}’s yours, and right beside you.` : `Payment sent. ${finalName} will join you shortly.`, result ? 'success' : 'info')
        onAdopted(finalName)
      }
      setStep(null)
      setName('')
      dialogRef.current?.close()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
      setStep(null)
    }
    if (breed.limited) refreshStock()
  }

  return (
    <IslandSheet
      ref={dialogRef}
      lightDismiss={!step}
      className={styles.shop}
      aria-label={`${PET_SHOP_KEEPER}’s pet shop`}
      onCancel={(event) => {
        if (step) event.preventDefault()
      }}
      onExited={onExited}
    >
      {open && (
        <form className={styles.shop__body} onSubmit={adopt}>
          <header className={styles.shop__head}>
            <span className={styles.shop__mark} aria-hidden="true">
              🐾
            </span>
            <div className={styles.shop__who}>
              <strong className={styles.shop__name}>{PET_SHOP_KEEPER}’s Pets</strong>
              <span className={styles.shop__sub}>A pet of your own. Smart, playful, and it remembers you.</span>
            </div>
            <button type="button" className={styles.shop__close} onClick={close} aria-label="Close" disabled={Boolean(step)}>
              <XIcon size={16} weight="bold" />
            </button>
          </header>

          <Stage breed={breed} />

          <div className={styles.shop__chosen}>
            <span className={styles.shop__chosenName}>
              <strong>{breed.name}</strong>
              <span className={clsx(styles.shop__tier, styles[`shop__tier--${breed.tier}`])}>{PET_TIERS[breed.tier].name}</span>
            </span>
            <span className={styles.shop__price}>{priceOf(breed)}</span>
          </div>
          {breed.limited && left !== null && left !== undefined && (
            <p className={clsx(styles.shop__stock, soldOut && styles['shop__stock--out'])}>
              {soldOut ? `All ${stock.seal.supply} are taken` : `Only ${stock.seal.supply} on the island · ${left} left`}
            </p>
          )}
          <p className={styles.shop__blurb}>{breed.blurb}</p>

          {tiers.map((tier) => (
            <section key={tier.id} className={styles.shop__group} aria-label={`${tier.name} pets`}>
              <h3 className={styles.shop__title}>
                {tier.name} · {tier.priceLyx ? `${lyxFormat.format(tier.priceLyx)} LYX` : price(tier.priceUsd)}
              </h3>
              <div className={styles.shop__breeds}>
                {tier.breeds.map((one) => (
                  <button key={one.id} type="button" className={clsx(styles.breed, one.id === breed.id && styles['breed--on'])} aria-pressed={one.id === breed.id} onClick={(event) => choose(one, event)} disabled={Boolean(step)}>
                    <span className={styles.breed__swatch} style={{ background: `linear-gradient(135deg, ${one.look.coat} 55%, ${one.look.light} 55%)` }} aria-hidden="true" />
                    <span className={styles.breed__name}>{one.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}

          <div className={styles.shop__row}>
            <div className={styles.shop__sexes} role="group" aria-label="Girl or boy">
              {PET_SEXES.map((one) => (
                <button key={one} type="button" className={clsx(styles.shop__sex, sex === one && styles['shop__sex--on'])} aria-pressed={sex === one} onClick={() => setSex(one)} disabled={Boolean(step)}>
                  {SEX_LABELS[one]}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.shop__field}>
            <label htmlFor="petShopName">{sex === 'girl' ? 'Her' : 'His'} name</label>
            <div className={styles.shop__nameRow}>
              <input id="petShopName" type="text" value={name} maxLength={PET_NAME_MAX} placeholder={suggestion} autoComplete="off" spellCheck={false} onChange={(event) => setName(event.target.value)} disabled={Boolean(step)} />
              <button type="button" className={styles.shop__roll} onClick={() => setName(rollName(breed, finalName))} aria-label="Suggest a name" title="Suggest a name" disabled={Boolean(step)}>
                <DiceFiveIcon size={18} weight="bold" aria-hidden="true" />
              </button>
            </div>
          </div>

          <label className={styles.shop__toggle}>
            <input type="checkbox" checked={giving} onChange={(event) => setGiving(event.target.checked)} disabled={Boolean(step)} />
            <GiftIcon size={16} weight="bold" aria-hidden="true" />
            It’s a gift for someone
          </label>
          {giving && (
            <>
              <RecipientField id="petGiftRecipient" label="Who it's for" value={recipient} onChange={setRecipient} viewer={address} exclude={address ? [address] : undefined} disabled={Boolean(step)} required />
              <div className={styles.shop__field}>
                <label htmlFor="petGiftNote">A note (optional)</label>
                <textarea id="petGiftNote" rows={2} maxLength={NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} placeholder="A friend for your island!" disabled={Boolean(step)} />
              </div>
              {isSelf && <p className={styles.shop__hint}>This is you. Untick the gift to adopt one yourself.</p>}
            </>
          )}

          {breed.priceLyx ? <p className={styles.shop__hint}>Paid in LYX on LUKSO.</p> : <PayWith className={styles.shop__coin} />}
          <button type="submit" className={styles.shop__adopt} disabled={address ? !ready : false}>
            {!address ? (
              'Connect wallet'
            ) : step ? (
              <>
                <Spinner size={14} label={step} />
                <span>{shortStep(step)}</span>
              </>
            ) : (
              soldOut ? 'Sold out' : `${giving ? 'Send' : 'Adopt'} ${finalName} · ${priceOf(breed)}`
            )}
          </button>
          <p className={styles.shop__hint}>
            {giving ? 'They’ll own the pet from the moment it’s paid, and hear it’s from you. ' : 'Yours to keep. '}
            Every pet comes with a starter bowl of food. Their chats run on AI paid from it, and anyone can top it up from the pet’s card. Up to {PETS_OUT_MAX} pets can follow you at once; give the others a home on one of your islands.
            {owned > 0 && ` You have ${owned} already.`}
          </p>
        </form>
      )}
    </IslandSheet>
  )
}
