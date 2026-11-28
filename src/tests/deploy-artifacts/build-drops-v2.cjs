// Usage: node build-drops-v2.cjs <path-to-solc-0.8.36-binary>
//
// Builds the HupDrops V2 satellites (and the collections they deploy) for ../deploy.html, with the
// exact settings the live V1 suite was verified with: solc 0.8.36, optimizer 200, viaIR, cancun,
// no remappings. For each contract it writes
//   artifacts/<Name>.json                                          { contractName, abi, bytecode }
//   src/contracts/v2/for-verification/<chain-folder>/<Name>.json    the standard-JSON input
// from ONE compile of that input, so the bytes deploy.html deploys are exactly the bytes the
// explorer reproduces when verifying.
//
// EVM contracts resolve @openzeppelin/contracts to OpenZeppelin 5 (src/contracts/node_modules);
// the LUKSO ones to the 4.9 copy nested under @lukso — the same split forge's two profiles use,
// and the reason Remix can't compile the LSP set.

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const solcPath = process.argv[2]
if (!solcPath || !fs.existsSync(solcPath)) throw new Error('Pass the path to a solc 0.8.36 binary')
const version = execFileSync(solcPath, ['--version'], { encoding: 'utf8' })
if (!version.includes('0.8.36+')) throw new Error(`Use solc 0.8.36 (got: ${version.trim()})`)

const repo = path.resolve(__dirname, '../../..')
const contractsDir = path.join(repo, 'src/contracts')
const modules = path.join(contractsDir, 'node_modules')
const verifyDir = path.join(contractsDir, 'v2/for-verification')

const TARGETS = [
  { name: 'HupDropsDeployer721V2', family: 'evm' },
  { name: 'HupDropsDeployer1155V2', family: 'evm' },
  { name: 'HupDropCollection721V2', family: 'evm' },
  { name: 'HupDropCollection1155V2', family: 'evm' },
  { name: 'HupDropsDeployerLSP7V2', family: 'lsp' },
  { name: 'HupDropsDeployerLSP8V2', family: 'lsp' },
  { name: 'HupDropCollectionLSP7V2', family: 'lsp' },
  { name: 'HupDropCollectionLSP8V2', family: 'lsp' },
]

// The folders deploy.html reads verification inputs from (verifyFolder there), plus the
// per-chain copies the V1 suite keeps beside them
const FOLDERS = { evm: ['monad-mainnet', 'base-mainnet', 'bnb-mainnet', 'celo-mainnet', 'robinhood-mainnet'], lsp: ['lukso-mainnet'] }

/** Source key → file on disk, by the import prefixes the contracts use. */
const resolveFile = (key, family) => {
  const prefixes = [
    ['@openzeppelin/contracts/', family === 'lsp' ? path.join(modules, '@lukso/lsp8-contracts/node_modules/@openzeppelin/contracts') : path.join(modules, '@openzeppelin/contracts')],
    ['@lukso/', path.join(modules, '@lukso')],
    ['@erc725/smart-contracts-v8/', path.join(modules, '@erc725/smart-contracts-v8')],
    ['@erc725/smart-contracts/', path.join(modules, '@erc725/smart-contracts')],
    ['solidity-bytes-utils/', path.join(modules, '@erc725/smart-contracts-v8/node_modules/solidity-bytes-utils')],
  ]
  for (const [prefix, dir] of prefixes) {
    if (key.startsWith(prefix)) return path.join(dir, key.slice(prefix.length))
  }
  return path.join(contractsDir, key)
}

/** Every source a contract reaches, keyed as solc will see them. */
const collectSources = (entryKey, family) => {
  const sources = {}
  const visit = (key) => {
    if (sources[key]) return
    const file = resolveFile(key, family)
    if (!fs.existsSync(file)) throw new Error(`Missing source ${key} (looked in ${file})`)
    const content = fs.readFileSync(file, 'utf8')
    sources[key] = { content }
    for (const match of content.matchAll(/import\s+(?:[^'";]*from\s+)?["']([^"']+)["']/g)) {
      const target = match[1]
      // Relative imports resolve against the importing key, as solc does
      visit(target.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(key), target)) : target)
    }
  }
  visit(entryKey)
  return Object.fromEntries(Object.keys(sources).sort().map((key) => [key, sources[key]]))
}

for (const { name, family } of TARGETS) {
  const entry = `v2/Extensions/${name}.sol`
  const input = {
    language: 'Solidity',
    sources: collectSources(entry, family),
    settings: {
      optimizer: { enabled: true, runs: 200 },
      viaIR: true,
      evmVersion: 'cancun',
      remappings: [],
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'] } },
    },
  }

  const output = JSON.parse(execFileSync(solcPath, ['--standard-json'], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }))
  const errors = (output.errors || []).filter((error) => error.severity === 'error')
  if (errors.length) throw new Error(`${name}:\n${errors.map((error) => error.formattedMessage).join('\n')}`)

  const contract = output.contracts[entry][name]
  const bytecode = `0x${contract.evm.bytecode.object}`
  fs.writeFileSync(path.join(__dirname, 'artifacts', `${name}.json`), `${JSON.stringify({ contractName: name, abi: contract.abi, bytecode }, null, 2)}\n`)
  for (const folder of FOLDERS[family]) {
    fs.mkdirSync(path.join(verifyDir, folder), { recursive: true })
    fs.writeFileSync(path.join(verifyDir, folder, `${name}.json`), `${JSON.stringify(input)}\n`)
  }
  console.log(`${name.padEnd(26)} ${family}  initcode ${((bytecode.length - 2) / 2).toLocaleString()} B  runtime ${(contract.evm.deployedBytecode.object.length / 2).toLocaleString()} B  ${Object.keys(input.sources).length} sources`)
}
