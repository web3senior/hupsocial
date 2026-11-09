// Builds the launchpad contracts (src/contracts/launchpad) and exports what the app needs:
//   src/abis/launchpad.json         ABIs it calls, plus the cell's creation code, which decides every coin's address
//   src/abis/hup-vaults.json        the Hup extension staking and buyback vaults and their factories
//   src/abis/launchpad-deploy.json  what placing the stack takes: the CCIP library, the factory linked to it, and
//                                   the code stores holding Chainlink's published token and pool; only
//                                   /admin/launchpad imports it
// The cell, the library and the code stores decide addresses, so solc 0.8.36 and `bytecode_hash = "none"` stay
// pinned in foundry.toml: after a .sol change, rerun this and check that cellBytecode only changes on purpose.
//
//   node scripts/launchpad-contracts.mjs             forge build, then export
//   node scripts/launchpad-contracts.mjs --no-build  export the last build
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { getContractAddress, keccak256, zeroHash } from 'viem'

const root = resolve('src/contracts/launchpad')
const forge = process.env.FORGE_BIN || resolve('node_modules/@foundry-rs/forge-win32-amd64/bin/forge.exe')
const CREATE2_DEPLOYER = '0x4e59b44847b379578588920cA78FbF26c0B4956C'
const EIP170 = 24576

if (!process.argv.includes('--no-build')) {
  // A clean output, so nothing exported can come from a contract that no longer exists
  rmSync(join(root, 'out'), { recursive: true, force: true })
  // Tests included, so the build matches what the fork suite runs
  execFileSync(forge, ['build', '--sizes'], { cwd: root, stdio: 'inherit' })
}

const read = (name) => JSON.parse(readFileSync(join(root, 'out', `${name}.sol`, `${name}.json`), 'utf8'))
const build = (name) => {
  const out = read(name)
  return { abi: out.abi, bytecode: out.bytecode.object, links: out.bytecode.linkReferences }
}

const factory = build('HupLaunchpad')
const library = build('HupLaunchpadCcip')
const cell = build('HupLaunchpadCell')
const locker = build('HupLaunchpadLocker')

// The library goes through the canonical CREATE2 deployer, so its address follows from its code alone and the
// factory's bytecode, linked to it, is the same on every chain
const libraryAddress = getContractAddress({ opcode: 'CREATE2', from: CREATE2_DEPLOYER, salt: zeroHash, bytecode: library.bytecode })
let factoryBytecode = factory.bytecode
for (const [file, names] of Object.entries(factory.links)) {
  for (const [name, spots] of Object.entries(names)) {
    if (name !== 'HupLaunchpadCcip') throw new Error(`Unexpected library ${file}:${name}`)
    for (const { start, length } of spots) {
      const at = 2 + start * 2
      factoryBytecode = factoryBytecode.slice(0, at) + libraryAddress.slice(2).toLowerCase() + factoryBytecode.slice(at + length * 2)
    }
  }
}
if (factoryBytecode.includes('__$')) throw new Error('The factory still has an unlinked library')

// Chainlink's CrossChainToken and BurnMintTokenPool 2.0.0 are published builds (vendor/ccip-2.0.0), deployed
// unchanged. A code store returns a zero byte followed by its data: PUSH2 size, RETURNDATASIZE, DUP2, PUSH1 10,
// RETURNDATASIZE, CODECOPY, RETURN hands back the bytes after the prefix.
const vendor = join(root, 'vendor', 'ccip-2.0.0')
const factorySource = readFileSync(join(root, 'src', 'HupLaunchpad.sol'), 'utf8')
function store(file, constant, source) {
  const published = readFileSync(join(vendor, `${file}.bin`), 'utf8').trim().replace(/^0x/, '')
  const stored = `00${published}`
  const size = stored.length / 2
  if (size > EIP170) throw new Error(`${file} exceeds the contract size limit`)
  const codehash = keccak256(`0x${stored}`)
  // The factory refuses any other store, so the pinned hash and the vendored build must agree
  const pinned = factorySource.match(new RegExp(`${constant} = (0x[0-9a-f]{64})`))?.[1]
  if (pinned !== codehash) throw new Error(`${constant} in HupLaunchpad.sol (${pinned}) does not match ${file}.bin (${codehash})`)
  return {
    source,
    bytecode: `0x61${size.toString(16).padStart(4, '0')}3d81600a3d39f3${stored}`,
    codehash,
    sha256: createHash('sha256').update(`0x${published}`).digest('hex'),
  }
}

const solc = read('HupLaunchpad').metadata?.compiler?.version ?? '0.8.36'
const version = '1.0.0'

const app = {
  version,
  solc,
  // HupLaunchpadCell is CREATE2'd per launch and creates the token and the CCIP pool
  cellBytecode: cell.bytecode,
  factoryAbi: factory.abi,
  lockerAbi: locker.abi,
  // Chainlink's CrossChainToken 2.0.0: every coin
  tokenAbi: JSON.parse(readFileSync(join(vendor, 'cross_chain_token.json'), 'utf8')),
}

const deploy = {
  version,
  solc,
  library: { bytecode: library.bytecode, address: libraryAddress },
  factoryBytecode,
  tokenCode: store('cross_chain_token', 'TOKEN_CODE_CODEHASH', '@chainlink/contracts-ccip@2.0.0 CrossChainToken'),
  poolCode: store('burn_mint_token_pool', 'POOL_CODE_CODEHASH', '@chainlink/contracts-ccip@2.0.0 BurnMintTokenPool'),
}

// The Hup extension vaults a coin's fee recipient can be: their factories are placed through the canonical
// CREATE2 deployer with no constructor arguments, so each has one address on every chain
const vaults = {
  version,
  solc,
  stakingVaultFactoryAbi: build('HupStakingVaultFactory').abi,
  stakingVaultFactoryBytecode: build('HupStakingVaultFactory').bytecode,
  stakingVaultAbi: build('HupStakingVault').abi,
  stakingVaultBytecode: build('HupStakingVault').bytecode,
  buybackVaultFactoryAbi: build('HupBuybackVaultFactory').abi,
  buybackVaultFactoryBytecode: build('HupBuybackVaultFactory').bytecode,
  buybackVaultAbi: build('HupBuybackVault').abi,
  buybackVaultBytecode: build('HupBuybackVault').bytecode,
}
writeFileSync(resolve('src/abis/hup-vaults.json'), `${JSON.stringify(vaults, null, 2)}\n`)

writeFileSync(resolve('src/abis/launchpad.json'), `${JSON.stringify(app, null, 2)}\n`)
writeFileSync(resolve('src/abis/launchpad-deploy.json'), `${JSON.stringify(deploy, null, 2)}\n`)
console.log(`Exported the launchpad contracts (solc ${solc}, library at ${libraryAddress}) to src/abis/launchpad.json and launchpad-deploy.json`)
