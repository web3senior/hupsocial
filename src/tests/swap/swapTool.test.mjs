// pnpm swap:test
import assert from 'node:assert/strict'
import test from 'node:test'
import { runSwapTool } from '../../lib/swapTool.js'
import { readVoiceAction } from '../../lib/voice/actionTool.js'
import { parseVoiceCommand } from '../../lib/voice/commands.js'
import { swapPath } from '../../lib/swapIntent.js'

const run = (args) => runSwapTool(JSON.stringify(args))

test('Hupi prepares a card that opens the same swap as its link', () => {
  const { result, card } = run({ from: 'ETH', to: 'LYX', amount: '0.1' })
  assert.equal(result.prepared, true)
  assert.deepEqual(card, { kind: 'swap', link: '/swap?from=ETH&to=LYX&amount=0.1', title: 'Swap 0.1 ETH to LYX', from: 'ETH', to: 'LYX', amount: '0.1' })
})

test('Hupi cannot prepare a swap for any other coin', () => {
  assert.equal(run({ from: 'LYX', to: 'USDC' }).card, null)
  assert.equal(run({ from: 'LYX', to: '0x2222222222222222222222222222222222222222' }).card, null)
  assert.equal(runSwapTool('{').card, null)
})

test('a spoken swap opens the form, and an unknown coin goes to Hupi', () => {
  const path = (text) => {
    const action = parseVoiceCommand(text)
    return action?.type === 'swap' ? swapPath(action) : action
  }
  assert.equal(path('Swap 0.1 ETH to LYX.'), '/swap?from=ETH&to=LYX&amount=0.1')
  assert.equal(path('hey hupi, exchange 1,500 lyx for eth please'), '/swap?from=LYX&to=ETH&amount=1500')
  assert.equal(path('convert my lyx into eth'), '/swap?from=LYX&to=ETH')
  assert.equal(parseVoiceCommand('swap 5 lyx to usdc'), null)
  assert.deepEqual(parseVoiceCommand('open swap'), { type: 'open', page: 'swap' })
})

test('the voice model can fill the form in, for these two coins only', () => {
  assert.equal(swapPath(readVoiceAction('{"action":"swap","from":"LYX","to":"ETH","amount":"5"}')), '/swap?from=LYX&to=ETH&amount=5')
  assert.equal(readVoiceAction('{"action":"swap","from":"LYX","to":"DOGE"}'), null)
})
