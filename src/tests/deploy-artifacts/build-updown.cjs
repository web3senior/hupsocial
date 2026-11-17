// Usage: node build-updown.cjs <path-to-solc-0.8.36-binary>
//
// Builds HupUpDown (Up or Down rounds, staked in LYX on LUKSO) for ../deploy.html, the way
// build-radio.cjs builds Hup Radio: solc 0.8.36, optimizer 200, viaIR, cancun, no remappings.
// HupUpDown is a plain EVM contract (no LSP imports), so @openzeppelin/contracts resolves to
// OpenZeppelin 5 in src/contracts/node_modules, the same copy forge's default profile tests against.
// It writes
//   artifacts/HupUpDown.json                                       { contractName, abi, bytecode }
//   src/contracts/v2/for-verification/lukso-*/HupUpDown.json        the standard-JSON input
//   src/abis/HupUpDown.json                                        the ABI the app reads
// from ONE compile, so the bytes deploy.html deploys are exactly the bytes the explorer verifies.

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const solcPath = process.argv[2]
if (!solcPath || !fs.existsSync(solcPath)) throw new Error('Pass the path to a solc 0.8.36 binary')
const version = execFileSync(solcPath, ['--version'], { encoding: 'utf8' })
if (!version.includes('0.8.36+')) throw new Error(`Use solc 0.8.36 (got: ${version.trim()})`)

const repo = path.resolve(__dirname, '../../..')
const contractsDir = path.join(repo, 'src/contracts')
const openzeppelin = path.join(contractsDir, 'node_modules/@openzeppelin/contracts')
const verifyDir = path.join(contractsDir, 'v2/for-verification')

const NAME = 'HupUpDown'
// deploy.html reads LUKSO verification inputs from lukso-mainnet (verifyFolder there)
const FOLDERS = ['lukso-mainnet', 'lukso-testnet']

const resolveFile = (key) => (key.startsWith('@openzeppelin/contracts/') ? path.join(openzeppelin, key.slice('@openzeppelin/contracts/'.length)) : path.join(contractsDir, key))

/** Every source the contract reaches, keyed as solc will see them. */
const collectSources = (entryKey) => {
  const sources = {}
  const visit = (key) => {
    if (sources[key]) return
    const file = resolveFile(key)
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

const entry = `v2/Extensions/${NAME}.sol`
const input = {
  language: 'Solidity',
  sources: collectSources(entry),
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
if (errors.length) throw new Error(`${NAME}:\n${errors.map((error) => error.formattedMessage).join('\n')}`)

const contract = output.contracts[entry][NAME]
const bytecode = `0x${contract.evm.bytecode.object}`
fs.writeFileSync(path.join(__dirname, 'artifacts', `${NAME}.json`), `${JSON.stringify({ contractName: NAME, abi: contract.abi, bytecode }, null, 2)}\n`)
for (const folder of FOLDERS) {
  fs.mkdirSync(path.join(verifyDir, folder), { recursive: true })
  fs.writeFileSync(path.join(verifyDir, folder, `${NAME}.json`), `${JSON.stringify(input)}\n`)
}
fs.writeFileSync(path.join(repo, 'src/abis', `${NAME}.json`), `${JSON.stringify(contract.abi, null, 2)}\n`)
console.log(`${NAME}  initcode ${((bytecode.length - 2) / 2).toLocaleString()} B  runtime ${(contract.evm.deployedBytecode.object.length / 2).toLocaleString()} B  ${Object.keys(input.sources).length} sources`)
