// Usage: node build-island-market.cjs <path-to-solc-0.8.36-binary> [HupIslandMarket|HupIslandOffers]
//
// Builds an island contract (default HupIslandMarket, which pays for a Hup Island bought from
// another player; HupIslandOffers holds offers on islands in escrow; both LYX on LUKSO) for
// ../deploy.html, the way build-stock-router.cjs builds the router: solc 0.8.36, optimizer 200,
// viaIR, cancun, no remappings. The contract imports nothing. It writes, for <Name>,
//   artifacts/<Name>.json                                   { contractName, abi, bytecode }
//   src/contracts/v2/for-verification/lukso-mainnet/<Name>.json   the standard-JSON input
//   src/abis/<Name>.deploy.json                              the ABI the app reads (and what
//                                                            /admin/island-seasons deploys)
// from ONE compile of that input, so deploy.html, the admin page and the explorer all see the
// same bytes.

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')

const solcPath = process.argv[2]
if (!solcPath || !fs.existsSync(solcPath)) throw new Error('Pass the path to a solc 0.8.36 binary')
const version = execFileSync(solcPath, ['--version'], { encoding: 'utf8' })
if (!version.includes('0.8.36+')) throw new Error(`Use solc 0.8.36 (got: ${version.trim()})`)

const repo = path.resolve(__dirname, '../../..')
const contractsDir = path.join(repo, 'src/contracts')
const verifyDir = path.join(contractsDir, 'v2/for-verification')

const name = process.argv[3] || 'HupIslandMarket'
if (!['HupIslandMarket', 'HupIslandOffers'].includes(name)) throw new Error(`Unknown island contract: ${name}`)
const entry = `island/${name}.sol`
const source = fs.readFileSync(path.join(contractsDir, entry), 'utf8')
if (/^\s*import\s/m.test(source)) throw new Error(`${name} now imports other files: collect them the way build-stock-router.cjs does`)

const input = {
  language: 'Solidity',
  sources: { [entry]: { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    viaIR: true,
    evmVersion: 'cancun',
    remappings: [],
    outputSelection: { '*': { '*': ['abi', 'evm.bytecode', 'evm.deployedBytecode', 'metadata'] } },
  },
}

const output = JSON.parse(execFileSync(solcPath, ['--standard-json'], { input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
const errors = (output.errors || []).filter((error) => error.severity === 'error')
if (errors.length) throw new Error(`${name}:\n${errors.map((error) => error.formattedMessage).join('\n')}`)

const contract = output.contracts[entry][name]
const bytecode = `0x${contract.evm.bytecode.object}`
const contractVersion = source.match(/function version\(\)[^{]*\{\s*return "([^"]+)"/)?.[1] ?? null

fs.writeFileSync(path.join(__dirname, 'artifacts', `${name}.json`), `${JSON.stringify({ contractName: name, abi: contract.abi, bytecode }, null, 2)}\n`)
fs.mkdirSync(path.join(verifyDir, 'lukso-mainnet'), { recursive: true })
fs.writeFileSync(path.join(verifyDir, 'lukso-mainnet', `${name}.json`), `${JSON.stringify(input)}\n`)
fs.writeFileSync(
  path.join(repo, 'src/abis', `${name}.deploy.json`),
  `${JSON.stringify({ contractName: name, version: contractVersion, compiler: 'solc 0.8.36, optimizer 200, viaIR, cancun', abi: contract.abi, bytecode }, null, 2)}\n`,
)
console.log(`${name}  initcode ${((bytecode.length - 2) / 2).toLocaleString()} B  runtime ${(contract.evm.deployedBytecode.object.length / 2).toLocaleString()} B  version ${contractVersion}`)
