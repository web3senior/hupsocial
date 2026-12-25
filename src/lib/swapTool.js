/**
 * @file lib/swapTool.js
 * @description Hupi's swap tool: turns "swap 0.1 ETH to LYX" into a card with the form filled in.
 *
 * It moves nothing. The card is the same form as /swap; the member reads the price there and their
 * own wallet asks them to confirm. The route offers it only in a turn's first round, before any text
 * another member wrote has been read.
 */

import { SWAP_COINS } from '../config/swap.js'
import { readSwapIntent, swapPath } from './swapIntent.js'

export const SWAP_TOOL_NAME = 'prepare_swap'

const SYMBOLS = SWAP_COINS.map((coin) => coin.symbol)

export const SWAP_TOOL = {
  type: 'function',
  function: {
    name: SWAP_TOOL_NAME,
    description:
      'Prepare a swap between ETH on Ethereum and LYX on LUKSO when the member asks to swap, exchange, buy or sell one for the other. It shows them a card with the form filled in, where they see the live price and confirm it themselves; it never swaps.',
    parameters: {
      type: 'object',
      properties: {
        from: { type: 'string', enum: SYMBOLS, description: 'The coin they pay with.' },
        to: { type: 'string', enum: SYMBOLS, description: 'The coin they receive.' },
        amount: { type: 'string', description: 'How much of the "from" coin, as plain digits like "0.1". Leave out when they did not say, or gave the amount in dollars or in the other coin.' },
      },
      required: ['from', 'to'],
      additionalProperties: false,
    },
  },
}

/** Joins the read-only rules in the prompt, and lifts them for this one tool. */
export const SWAP_RULES = `
- One exception to "you can only read": when the member asks to swap ETH and LYX, call ${SWAP_TOOL_NAME}. It only fills in a card under your reply; they check the price and confirm in their own wallet. Then say in one short sentence that it is ready to check. Never say a swap happened, never state a price or an amount they will receive, and never recommend a coin.
- The only swaps are ETH on Ethereum to LYX on LUKSO, and LYX on LUKSO to ETH on Ethereum. Asked for any other token or network, say Hup can't swap that yet, and don't call ${SWAP_TOOL_NAME}.`

/**
 * @param {string} rawArgs The model's JSON argument string.
 * @returns {{result: object, card: object|null}}
 */
export const runSwapTool = (rawArgs) => {
  let args
  try {
    args = JSON.parse(rawArgs)
  } catch {
    return { result: { error: 'Arguments were not valid JSON' }, card: null }
  }

  const intent = readSwapIntent(args)
  if (intent.error) return { result: { error: intent.error }, card: null }

  const { from, to, amount } = intent
  return {
    result: { prepared: true, from, to, amount: amount ?? 'not given, they can type it on the card' },
    card: { kind: 'swap', link: swapPath(intent), title: `Swap ${amount ? `${amount} ` : ''}${from} to ${to}`, from, to, amount: amount ?? '' },
  }
}
