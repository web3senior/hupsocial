'use client'

/**
 * @file components/island/MyPets.jsx
 * @description My pets, from the HUD's dock: each of your dogs, where it is and what it's up to,
 * whether it comes out with you (a few at a time) and a tap through to its card. With none yet, or
 * for another, a walk to Penny's pet shop.
 */

import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { CaretRightIcon, PawPrintIcon, XIcon } from '@phosphor-icons/react'
import { PETS_OUT_MAX, findBreed } from '@/config/islandPets'
import IslandSheet from './IslandSheet'
import { PET_SHOP_KEEPER } from './PetShop'
import styles from './MyPets.module.scss'

/** Where one of your dogs is, in a few words. */
const whereIs = (pet) => {
  if (pet.here && pet.mode === 'follow') return 'With you'
  if (pet.here && pet.mode === 'stay') return 'Staying where you left it'
  if (pet.here && pet.mode === 'home') return `At home on Island #${pet.home}`
  return pet.out ? 'Waiting for you to come to the island' : 'Resting off the island'
}

/**
 * @param {{ open: boolean, list: object[], signedIn: boolean, onOpenPet: (id: number) => void, onOut: (id: number, out: boolean) => void, onShop: () => void, onExited: () => void }} props
 * `list` is the presence server's mypets list.
 */
export default function MyPets({ open, list, signedIn, onOpenPet, onOut, onShop, onExited }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    if (open) dialogRef.current?.open()
  }, [open])

  const close = () => dialogRef.current?.close()
  const outCount = list.filter((pet) => pet.out).length

  return (
    <IslandSheet ref={dialogRef} lightDismiss className={styles.pets} aria-label="My pets" onExited={onExited}>
      {open && (
        <>
          <header className={styles.pets__head}>
            <strong className={styles.pets__title}>My pets</strong>
            <button type="button" className={styles.pets__close} onClick={close} aria-label="Close">
              <XIcon size={16} weight="bold" />
            </button>
          </header>

          {list.length ? (
            <>
              <ul className={styles.pets__list}>
                {list.map((pet) => {
                  const breed = findBreed(pet.b)
                  return (
                    <li key={pet.id} className={styles.pet}>
                      <button
                        type="button"
                        className={styles.pet__open}
                        onClick={() => {
                          close()
                          onOpenPet(pet.id)
                        }}
                      >
                        <span className={styles.pet__swatch} style={breed ? { background: `linear-gradient(135deg, ${breed.look.coat} 55%, ${breed.look.light} 55%)` } : undefined} aria-hidden="true" />
                        <span className={styles.pet__text}>
                          <strong>{pet.n}</strong>
                          <span>
                            {breed?.name ?? 'Dog'} · {whereIs(pet)}
                          </span>
                        </span>
                        <CaretRightIcon size={14} weight="bold" aria-hidden="true" />
                      </button>
                      <label className={clsx(styles.pet__out, pet.out && styles['pet__out--on'])} title="Comes out with you">
                        <input type="checkbox" checked={Boolean(pet.out)} onChange={(event) => onOut(pet.id, event.target.checked)} disabled={!pet.out && outCount >= PETS_OUT_MAX} />
                        Out
                      </label>
                    </li>
                  )
                })}
              </ul>
              <p className={styles.pets__hint}>
                Up to {PETS_OUT_MAX} pets come out with you at once. The rest play on their home island, if you give them one on their card.
              </p>
            </>
          ) : (
            <p className={styles.pets__hint}>{signedIn ? `No pets yet. ${PET_SHOP_KEEPER}’s pet shop is up the beach from the pier: every dog, and the seal, is smart, learns your name and remembers you.` : 'Sign in on the island to adopt a pet of your own.'}</p>
          )}

          <button
            type="button"
            className={styles.pets__shop}
            onClick={() => {
              close()
              onShop()
            }}
          >
            <PawPrintIcon size={18} weight="fill" aria-hidden="true" />
            Go to {PET_SHOP_KEEPER}’s pet shop
          </button>
        </>
      )}
    </IslandSheet>
  )
}
