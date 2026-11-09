// Places the launch stack on a local Anvil exactly as /admin/launchpad does, then checks that every
// address the app predicts (lib/launchpad/protocol.js, deploy.js) is where the contracts actually
// land, and that the factory runs with config/launchpadChains.js LAUNCH_SETTINGS. A fresh chain
// carrying Base Sepolia's id: Anvil ships the canonical CREATE2 deployer, CreateX's runtime is
// copied in from Base Sepolia (so its CREATE3 salt guard is the real one), and the factory's
// constructor touches nothing external but the two code stores' hashes, so no fork is needed.
//
//   pnpm launchpad:test      (after `pnpm launchpad:contracts` when a .sol changed)
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { createPublicClient, createTestClient, createWalletClient, getAddress, http, keccak256, publicActions, zeroAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { baseSepolia } from 'viem/chains'
import deployArtifacts from '@/abis/launchpad-deploy.json'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, LAUNCH_SETTINGS, SHARED } from '@/config/launchpadChains'
import { create2Request, factoryConfig, factoryRequest, lockerAddress, poolCodeAddress, stackPlan, tokenCodeAddress } from '@/lib/launchpad/deploy'
import { artifacts, buildParams, ethPairs, factoryAddress, launchSalt, poolKey, predictLaunch, totalSupplyOf } from '@/lib/launchpad/protocol'
import { buybackVaultAddress, buybackVaultFactoryAddress, stakingVaultAddress, stakingVaultFactoryAddress, vaultArtifacts } from '@/lib/vaults'
import { VAULT_DEFAULTS } from '@/config/vaults'

const PORT = 18_711
// Anvil's first default account: a well-known test key, never used anywhere but this local chain
const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')
const anvilBin = process.env.ANVIL_BIN || resolve('node_modules/@foundry-rs/anvil-win32-amd64/bin/anvil.exe')

let node
let client
let factory

before(async () => {
  const createXCode = await createPublicClient({ chain: baseSepolia, transport: http(LAUNCH_CHAINS.base.rpc[0]) }).getCode({ address: SHARED.createX })
  assert.ok(createXCode && createXCode !== '0x', 'CreateX runtime from Base Sepolia')

  node = spawn(anvilBin, ['--port', String(PORT), '--silent', '--hardfork', 'cancun', '--chain-id', String(baseSepolia.id)], { windowsHide: true, stdio: 'ignore' })
  const transport = http(`http://127.0.0.1:${PORT}`)
  client = createWalletClient({ account, chain: baseSepolia, transport }).extend(publicActions)
  const testClient = createTestClient({ chain: baseSepolia, mode: 'anvil', transport })
  for (let i = 0; ; i++) {
    try {
      await testClient.getAutomine()
      break
    } catch (error) {
      if (i > 60) throw error
      await new Promise((done) => setTimeout(done, 500))
    }
  }
  await testClient.setCode({ address: SHARED.createX, bytecode: createXCode })

  const sendRaw = async (request) => client.waitForTransactionReceipt({ hash: await client.sendTransaction({ ...request, gas: 15_000_000n }) })
  const plan = stackPlan(account.address)
  for (const step of plan.filter((item) => item.initCode)) await sendRaw(create2Request(step.initCode))
  // The factory pays the deployer, as /admin/launchpad does when the recipient is left empty
  const receipt = await client.waitForTransactionReceipt({ hash: await client.writeContract({ ...factoryRequest('base', account.address, account.address, account.address), gas: 25_000_000n }) })
  assert.equal(receipt.status, 'success', 'CreateX placed the factory')
  factory = factoryAddress(account.address)
})

after(() => node?.kill())

const read = (functionName, args = []) => client.readContract({ address: factory, abi: artifacts.factoryAbi, functionName, args })

test('the stack lands at the predicted addresses', async () => {
  for (const step of stackPlan(account.address)) {
    const code = await client.getCode({ address: step.address })
    assert.ok(code && code !== '0x', `${step.label} at ${step.address}`)
  }
  assert.equal(keccak256(await client.getCode({ address: tokenCodeAddress() })), deployArtifacts.tokenCode.codehash)
  assert.equal(keccak256(await client.getCode({ address: poolCodeAddress() })), deployArtifacts.poolCode.codehash)
  assert.equal(getAddress(await read('tokenCode')), tokenCodeAddress())
  assert.equal(getAddress(await read('poolCode')), poolCodeAddress())
  assert.equal(getAddress(await read('locker')), lockerAddress(factory))
  assert.equal(await read('localSelector'), LAUNCH_CHAINS.base.selector)
  assert.deepEqual(await read('remoteSelectors'), factoryConfig('base', account.address, account.address).remoteSelectors)
  // The admin may add chains for new coins, and nothing else
  assert.equal(getAddress(await read('admin')), account.address)
  // The vault factories land where the app looks for them
  assert.ok((await client.getCode({ address: stakingVaultFactoryAddress() })).length > 2, 'HupStakingVaultFactory placed')
  assert.ok((await client.getCode({ address: buybackVaultFactoryAddress() })).length > 2, 'HupBuybackVaultFactory placed')
  // The locker pays the protocol recipient the factory was built with
  const lockerRecipient = await client.readContract({ address: lockerAddress(factory), abi: artifacts.lockerAbi, functionName: 'protocolRecipient' })
  assert.equal(getAddress(lockerRecipient), account.address, 'the locker pays the recipient')
  // The factory is its launch pools' hook: its address carries exactly Uniswap's beforeInitialize flag
  assert.equal(BigInt(factory) & 0x3fffn, 0x2000n, 'a hook address')
  // Another deployer wallet gets another factory, so nobody can take a deployer's address
  assert.notEqual(factoryAddress(privateKeyToAccount(`0x${'11'.repeat(32)}`).address), factory)
})

test('the factory runs with the app settings', async () => {
  assert.equal(await read('supplyUnit'), LAUNCH_SETTINGS.supplyUnit)
  assert.equal(await read('launchFee'), LAUNCH_SETTINGS.launchFee)
  assert.equal(await read('tickSpacing'), LAUNCH_SETTINGS.tickSpacing)
  assert.equal(await read('protocolShareBps'), LAUNCH_SETTINGS.protocolShareBps)
  assert.equal(await read('maxOpeningBuyBps'), LAUNCH_SETTINGS.maxOpeningBuyBps)
  assert.equal(await read('rateLimitBps'), LAUNCH_SETTINGS.rateLimitBps)
  assert.equal(await read('fastRateLimitBps'), LAUNCH_SETTINGS.fastRateLimitBps)
  assert.equal(await read('rateLimitRefillSeconds'), LAUNCH_SETTINGS.rateLimitRefillSeconds)
  assert.equal(await read('allowedFinality'), LAUNCH_SETTINGS.allowedFinality)
  assert.equal(await read('launchWindowSeconds'), LAUNCH_SETTINGS.launchWindowSeconds)
})

test('launch salt, supply and predicted coin addresses match the contract', async () => {
  // Any ERC20 address works as a pair for the salt: one sorting below every token, one above
  const [low, high] = ['0x0000000000000000000000000000000000010000', '0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF']
  const tables = [
    { pairs: ethPairs('1') },
    { pairs: ethPairs('1'), shares: { base: 7000, arb: 3000 } },
    { pairs: { ...ethPairs('1'), arb: { quote: low, openingValue: 100_000_000_000n } } },
    { pairs: Object.fromEntries(LAUNCH_CHAIN_KEYS.map((key, i) => [key, { quote: i % 2 ? high : low, openingValue: 100_000_000_000n }])) },
  ]
  for (const table of tables) {
    const params = buildParams({ name: 'Launch Test', symbol: 'RLY', launchBy: 2_000_000_000, nonce: 3, ...table })
    assert.equal(await read('launchSalt', [account.address, params]), launchSalt(account.address, params))
    assert.equal(await read('totalSupplyOf', [params]), totalSupplyOf(params))
    const [cell, token, pool] = await read('predict', [account.address, params])
    const local = predictLaunch(factory, account.address, params)
    assert.deepEqual([getAddress(cell), getAddress(token), getAddress(pool)], [local.cell, local.token, local.pool])
  }
})

test('vaults land where the app predicts', async () => {
  const coin = privateKeyToAccount(`0x${'22'.repeat(32)}`).address
  const stakingHash = await client.writeContract({
    address: stakingVaultFactoryAddress(),
    abi: vaultArtifacts.stakingVaultFactoryAbi,
    functionName: 'create',
    args: [coin, VAULT_DEFAULTS.rewardPeriodSeconds, [zeroAddress, coin]],
  })
  await client.waitForTransactionReceipt({ hash: stakingHash })
  assert.ok((await client.getCode({ address: stakingVaultAddress(coin) })).length > 2, 'staking vault at its predicted address')

  // Any contract stands in for the PoolManager here: only the address math is under test. The
  // vault factory refuses a pool without a hook, so the factory deployed above stands in for it too
  const key = poolKey(coin, zeroAddress, factory)
  const buybackHash = await client.writeContract({
    address: buybackVaultFactoryAddress(),
    abi: vaultArtifacts.buybackVaultFactoryAbi,
    functionName: 'create',
    args: [factory, key, coin, VAULT_DEFAULTS.buybackImpactBps],
  })
  await client.waitForTransactionReceipt({ hash: buybackHash })
  assert.ok((await client.getCode({ address: buybackVaultAddress(factory, key, coin) })).length > 2, 'buyback vault at its predicted address')
})

