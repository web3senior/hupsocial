import { existsSync } from 'node:fs'
import mysql from 'mysql2/promise'

// Fills /patrons with made-up contributors on a local database, to see the page with people on it.
// Run `node scripts/seed-patrons.mjs`, and add `--remove` to take them all out again.

// Match Next's development env precedence without printing credentials.
for (const file of ['.env.development.local', '.env.local', '.env.development', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file)
}

if (!['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST)) {
  throw new Error('Sample patrons may only be seeded into a local database.')
}

// No real wallet starts like this, so removing the samples can only ever touch the samples.
const PREFIX = `0x5a3e9e${'0'.repeat(28)}`
const wallet = (index) => PREFIX + String(index).padStart(6, '0')
const txHash = (index) => PREFIX + String(index).padStart(30, '0')

const HOUR = 3600
const [ETHEREUM, LUKSO, BNB, POLYGON, SONEIUM, ROBINHOOD, BASE, ARBITRUM, CELO, AVALANCHE] = [1, 42, 56, 137, 1868, 4663, 8453, 42161, 42220, 43114]

// Gifts are [network, US dollars, hours ago].
const samples = [
  { name: 'Sample Ada', role: 'patron', gifts: [[LUKSO, 15000, 30], [BASE, 9000, 200]] },
  { name: 'Sample Bruno', role: 'contributor', gifts: [[ETHEREUM, 8000, 52]] },
  { name: 'Sample Chioma', role: 'partner', gifts: [] },
  { name: 'Sample Daniela', gifts: [[LUKSO, 6000, 2]] },
  { name: 'Sample Emeka', gifts: [[BASE, 5000, 5], [LUKSO, 2500, 90], [ARBITRUM, 2500, 140]] },
  { name: 'Sample Farah', gifts: [[ROBINHOOD, 4000, 9]] },
  { name: 'Sample Goran', gifts: [[BNB, 3000, 20], [POLYGON, 3000, 21]] },
  { name: 'Sample Hana', gifts: [[AVALANCHE, 2000, 26]] },
  { name: 'Sample Ivo', gifts: [[CELO, 1500, 70]] },
  { name: 'Sample Jun', gifts: [[SONEIUM, 500, 96]] },
]

const db = await mysql.createConnection({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
})

async function removeSamples() {
  const like = [`${PREFIX}%`]
  await db.execute('DELETE FROM patron_contributions WHERE wallet LIKE ?', like)
  await db.execute('DELETE FROM patron_visibility WHERE wallet LIKE ?', like)
  await db.execute('DELETE FROM user_roles WHERE wallet_address LIKE ?', like)
  // Last, because removing a role writes its own history row.
  await db.execute('DELETE FROM patron_role_history WHERE wallet LIKE ?', like)
  await db.execute('DELETE FROM users WHERE wallet_address LIKE ?', like)
}

async function addSamples() {
  const now = Math.floor(Date.now() / 1000)
  let transfers = 0
  for (const [index, { name, role, gifts }] of samples.entries()) {
    const address = wallet(index + 1)
    await db.execute('INSERT INTO users (wallet_address, name) VALUES (?, ?)', [address, name])
    if (role) {
      await db.execute(
        "INSERT INTO user_roles (wallet_address, role, granted_by, note) VALUES (?, ?, 'sample', 'Local sample')",
        [address, role],
      )
    }
    if (gifts.length) await db.execute('INSERT INTO patron_visibility (wallet, is_public) VALUES (?, 1)', [address])
    for (const [network, dollars, hours] of gifts) {
      transfers += 1
      await db.execute(
        `INSERT INTO patron_contributions (network_id, tx_hash, wallet, treasury, amount_wei, paid_at, usd_cents)
         VALUES (?, ?, ?, ?, '1', ?, ?)`,
        [network, txHash(transfers), address, `0x${'0'.repeat(40)}`, now - hours * HOUR, dollars * 100],
      )
    }
  }
}

try {
  await db.beginTransaction()
  await removeSamples()
  if (process.argv.includes('--remove')) {
    await db.commit()
    console.log('Removed the sample patrons.')
  } else {
    await addSamples()
    await db.commit()
    console.log(`Added ${samples.length} sample patrons: http://localhost:3000/patrons\nTake them out again with: node scripts/seed-patrons.mjs --remove`)
  }
} catch (error) {
  await db.rollback()
  throw error
} finally {
  await db.end()
}
