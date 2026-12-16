/**
 * @file lib/islandPets.js
 * @description Penny's pet shop on the server: pricing a pet (kind 'pet') or food for one (kind
 * 'petfood') for lib/islandShop's quote, and granting them once the transfer paying for them checks
 * out. Server-only. The catalog is config/islandPets.js; each pet's brain is the presence server's
 * (server/islandPets.mjs), which picks up a new pet or a fuller bowl when the page tells it.
 *
 * A pet can be a gift, as Closet items can (lib/islandWardrobe's giftOf): bought by one wallet,
 * owned by another, who's told who it's from. Needs deploy/migrations/20261216-island-pets.sql.
 */

import { isEvmAddress } from '@/lib/address'
import { LayoutError } from '@/lib/islandLayout'
import { PET_FOOD_PACKS, PET_SEXES, PET_STARTER_USD, cleanPetName, findBreed } from '@/config/islandPets'

const MICRO = 1_000_000

/** A database without the pets' tables reads as "not set up yet", with the migration named. */
export const petTablesMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE' && error?.code !== 'ER_BAD_FIELD_ERROR' && !/Data truncated for column 'kind'/.test(error?.message ?? '')) return null
  console.warn('[ISLAND_PETS_MISSING]: apply deploy/migrations/20261216-island-pets.sql')
  return new LayoutError('The pet shop is not set up on this deployment yet', 503)
}

/**
 * Prices a pet: `items` is `[breed, sex]`, `name` what it'll be called (a breed's own name when
 * left empty).
 * @returns {{ priceUsd: number, items: string[], label: string }}
 */
export function quotePet(items, name) {
  const [breedId, sex] = Array.isArray(items) ? items.map(String) : []
  const breed = findBreed(breedId)
  if (!breed) throw new LayoutError('Choose a dog to adopt')
  if (!PET_SEXES.includes(sex)) throw new LayoutError('Choose a girl or a boy')
  const label = cleanPetName(name) || breed.names[0]
  return { priceUsd: breed.priceUsd, items: [breed.id, sex], label }
}

/**
 * Grants a paid 'pet' order: a new pet for its buyer, or for the one it's a gift for, with a
 * starter bowl so it talks from day one. Inside the confirm's transaction, which marks the order
 * paid first, so it runs once (the order's id is unique on island_pets besides).
 */
export async function grantPet(connection, order, paidAt) {
  const [breedId, sex] = String(order.items).split(',')
  const breed = findBreed(breedId)
  if (!breed) throw new LayoutError('That dog is no longer in the shop. Contact Hup support for a refund.', 409)
  const gift = isEvmAddress(order.gift_to || '')
  const owner = gift ? order.gift_to : order.buyer_address
  const name = cleanPetName(order.label) || breed.names[0]
  await connection.execute(
    `INSERT INTO island_pets (owner_address, breed, name, sex, credit_micro, order_id, gifted_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [owner, breed.id, name, PET_SEXES.includes(sex) ? sex : 'boy', Math.round(PET_STARTER_USD * MICRO), order.id, gift ? order.buyer_address : null, paidAt],
  )
}

/**
 * Prices food for a pet: `items` is `[pet id, pack id]`. Anyone may feed any pet.
 * @returns {Promise<{ priceUsd: number, items: string[] }>}
 */
export async function quotePetFood(db, items) {
  const [petId, packId] = Array.isArray(items) ? items.map(String) : []
  const pack = PET_FOOD_PACKS[packId]
  if (!pack) throw new LayoutError('Choose some food')
  if (!/^\d{1,12}$/.test(petId ?? '')) throw new LayoutError('Choose a pet to feed')
  const [[pet]] = await db.execute('SELECT id FROM island_pets WHERE id = ?', [Number(petId)])
  if (!pet) throw new LayoutError('That pet does not exist', 404)
  return { priceUsd: pack.priceUsd, items: [String(pet.id), pack.id] }
}

/** Grants a paid 'petfood' order: all of its price goes in that pet's bowl. Inside the confirm's transaction. */
export async function grantPetFood(connection, order) {
  const [petId, packId] = String(order.items).split(',')
  if (!PET_FOOD_PACKS[packId]) throw new LayoutError('That food is no longer in the shop. Contact Hup support for a refund.', 409)
  const [filled] = await connection.execute('UPDATE island_pets SET credit_micro = credit_micro + ? WHERE id = ?', [Math.round(Number(order.price_usd) * MICRO), Number(petId)])
  if (!filled.affectedRows) throw new LayoutError('That pet no longer exists. Contact Hup support for a refund.', 409)
}

/** Tells someone they were given a pet, and by whom. Best effort: the pet is already theirs. */
export async function notifyPetGift(db, order) {
  if (!isEvmAddress(order.gift_to || '')) return
  const [breedId] = String(order.items).split(',')
  const breed = findBreed(breedId)
  if (!breed) return
  const from = order.buyer_address
  const short = `${from.slice(0, 6)}...${from.slice(-4)}`
  const name = cleanPetName(order.label) || breed.names[0]
  const note = order.gift_note ? ` "${order.gift_note}"` : ''
  try {
    await db.execute(
      `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, network_id, tx_hash, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, 'island_gift_received', 'user', ?, ?, ?, 'Gift on Hup Island', ?, '/islands', ?, 'pending', 'skipped')`,
      [order.gift_to, from, from, Number(order.network_id), order.tx_hash ?? null, `${short} gave you ${name}, a ${breed.name}, on Hup Island.${note}`, JSON.stringify({ from, pet: { breed: breed.id, name }, note: order.gift_note ?? null, offchain: true })],
    )
  } catch (error) {
    console.warn('[ISLAND_PET_GIFT_NOTIFY]:', error.message)
  }
}
