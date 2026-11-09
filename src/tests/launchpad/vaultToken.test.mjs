import test from 'node:test'
import assert from 'node:assert/strict'
import { zeroAddress } from 'viem'
import { parseVaultAmount, readVaultToken } from '@/lib/vaultToken'
import { stakingVaultAddress, buybackVaultAddress } from '@/lib/vaults'

const token = '0x5500BF6309FF81C53D66f3711e18b33fAA495Faa'
const quote = '0x0000000000000000000000000000000000000001'

test('amounts preserve ERC20 precision and reject rounding, zero, negatives and uint256 overflow', () => {
  assert.equal(parseVaultAmount('1.234567', 6), 1234567n)
  assert.equal(parseVaultAmount('12', 0), 12n)
  assert.equal(parseVaultAmount('0.000000000000000001', 18), 1n)
  for (const value of ['0', '-1', '1.2345678', '1e6', '', '.', '1.2.3']) assert.equal(parseVaultAmount(value, 6), null)
  assert.equal(parseVaultAmount((2n ** 256n).toString(), 0), null)
})

test('native currency metadata follows the selected chain', async () => {
  const result = await readVaultToken({}, zeroAddress, { symbol: 'BNB', decimals: 18, name: 'BNB' })
  assert.equal(result.symbol, 'BNB')
  assert.equal(result.address, zeroAddress)
})

test('token metadata requires deployed code and decimals but tolerates missing symbols', async () => {
  await assert.rejects(readVaultToken({ getCode: async () => '0x' }, token), /No token contract/)
  const client = { getCode: async () => '0x6000', readContract: async ({ functionName }) => {
    if (functionName === 'decimals') return 6
    throw new Error('No symbol')
  } }
  assert.deepEqual(await readVaultToken(client, token), { address: token, decimals: 6, symbol: 'TOKEN', kind: 'erc20' })
  await assert.rejects(readVaultToken({ ...client, readContract: async () => { throw new Error('No decimals') } }, token), /No decimals/)
})

test('vault configurations have distinct reproducible addresses', () => {
  const native = stakingVaultAddress(token)
  assert.equal(native, stakingVaultAddress(token, { currencies: [zeroAddress, token] }))
  assert.notEqual(native, stakingVaultAddress(token, { currencies: [quote, token] }))
  const manager = '0x0000000000000000000000000000000000000002'
  // Buyback vaults run only on Hup launch pools, whose hook is the launchpad factory
  const factory = '0x0000000000000000000000000000000000002000'
  const key = { currency0: quote, currency1: token, fee: 10000, tickSpacing: 200, hooks: factory }
  const first = buybackVaultAddress(manager, key, token, { maxImpactBps: 100 })
  assert.notEqual(first, buybackVaultAddress(manager, key, token, { maxImpactBps: 10 }))
})
