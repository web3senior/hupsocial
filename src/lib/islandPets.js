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
import { LYX_CHAIN_ID, PET_FOOD_PACKS, PET_SEXES, PET_STARTER_USD, SEAL_SUPPLY_DEFAULT, cleanPetName, findBreed, isSeal } from '@/config/islandPets'

const MICRO = 1_000_000
const SEAL_SUPPLY_SETTING = 'pet_supply_seal'
const now = () => Math.floor(Date.now() / 1000)

// --- The seal's supply: only so many, the admin's number ---

/** How many seals there may ever be: the admin's setting, or SEAL_SUPPLY_DEFAULT until one is saved. */
export async function readSealSupply(db) {
  const [[row]] = await db.execute('SELECT value FROM island_settings WHERE name = ?', [SEAL_SUPPLY_SETTING])
  const supply = Number(row?.value)
  return row && Number.isInteger(supply) && supply >= 0 ? supply : SEAL_SUPPLY_DEFAULT
}

/** Sets how many seals there may ever be (a whole number, 0 to 1000). Seals already owned stay owned. */
export async function setSealSupply(db, value) {
  const supply = Number(value)
  if (!Number.isInteger(supply) || supply < 0 || supply > 1000) throw new LayoutError('The seal supply must be a whole number from 0 to 1000')
  await db.execute('INSERT INTO island_settings (name, value, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)', [SEAL_SUPPLY_SETTING, String(supply), now()])
  return supply
}

/**
 * The seals: how many there may be, how many are owned, how many open quotes hold one (leaving out
 * `buyer`'s own, so asking again never blocks them), and how many are left.
 */
export async function sealStock(db, buyer = '') {
  const supply = await readSealSupply(db)
  const [[owned]] = await db.execute("SELECT COUNT(*) AS n FROM island_pets WHERE breed = 'seal'")
  const [[held]] = await db.execute("SELECT COUNT(*) AS n FROM island_orders WHERE kind = 'pet' AND items LIKE 'seal,%' AND tx_hash IS NULL AND expires_at > ? AND buyer_address <> ?", [now(), buyer])
  const taken = Number(owned.n) + Number(held.n)
  return { supply, owned: Number(owned.n), held: Number(held.n), left: Math.max(0, supply - taken) }
}

/** A database without the pets' tables reads as "not set up yet", with the migration named. */
export const petTablesMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE' && error?.code !== 'ER_BAD_FIELD_ERROR' && !/Data truncated for column 'kind'/.test(error?.message ?? '')) return null
  console.warn('[ISLAND_PETS_MISSING]: apply deploy/migrations/20261216-island-pets.sql')
  return new LayoutError('The pet shop is not set up on this deployment yet', 503)
}

/**
 * Prices a pet: `items` is `[breed, sex]`, `name` what it'll be called (a breed's own name when
 * left empty).
 * The seal is paid in LYX on LUKSO at its fixed `priceLyx`, while there's one left: open quotes for it
 * by other buyers count against the supply, as the diamond shovel's do.
 * @returns {Promise<{ priceUsd: number, priceLyx: number|null, items: string[], label: string }>}
 */
export async function quotePet(db, buyer, items, name, chain) {
  const [breedId, sex] = Array.isArray(items) ? items.map(String) : []
  const breed = findBreed(breedId)
  if (!breed) throw new LayoutError('Choose a pet to adopt')
  if (!PET_SEXES.includes(sex)) throw new LayoutError('Choose a girl or a boy')
  const label = cleanPetName(name) || breed.names[0]
  if (breed.priceLyx) {
    if (chain?.id !== LYX_CHAIN_ID) throw new LayoutError(`The ${breed.name} is sold for LYX: choose LYX on LUKSO to pay`)
    if (breed.limited) {
      const stock = await sealStock(db, buyer)
      if (stock.left <= 0) throw new LayoutError(`All ${stock.supply} ${breed.name}s are taken`, 409)
    }
  }
  return { priceUsd: breed.priceUsd, priceLyx: breed.priceLyx ?? null, items: [breed.id, sex], label }
}

/**
 * Grants a paid 'pet' order: a new pet for its buyer, or for the one it's a gift for, with a
 * starter bowl so it talks from day one. Inside the confirm's transaction, which marks the order
 * paid first, so it runs once (the order's id is unique on island_pets besides).
 */
export async function grantPet(connection, order, paidAt) {
  const [breedId, sex] = String(order.items).split(',')
  const breed = findBreed(breedId)
  if (!breed) throw new LayoutError('That pet is no longer in the shop. Contact Hup support for a refund.', 409)
  const gift = isEvmAddress(order.gift_to || '')
  const owner = gift ? order.gift_to : order.buyer_address
  const name = cleanPetName(order.label) || breed.names[0]
  await connection.execute(
    `INSERT INTO island_pets (owner_address, species, breed, name, sex, credit_micro, order_id, gifted_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [owner, isSeal(breed) ? 'seal' : 'dog', breed.id, name, PET_SEXES.includes(sex) ? sex : 'boy', Math.round(PET_STARTER_USD * MICRO), order.id, gift ? order.buyer_address : null, paidAt],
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
