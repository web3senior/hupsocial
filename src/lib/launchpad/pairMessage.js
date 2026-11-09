/**
 * @file lib/launchpad/pairMessage.js
 * @description The message the admin wallet signs to list, edit, enable or disable a stock pair.
 * Every field it changes is spelled out, so the server checks the signature against exactly what
 * will be written. Shared by the admin page and the API.
 */

export const PAIR_ACTIONS = ['add', 'edit', 'enable', 'disable']

// What each action writes besides the chain and token. An edit changes only what the admin chose
// (company, price key); symbol and decimals are the token's own, read onchain.
const signedFields = ({ action, symbol, company, decimals, priceKey }) => {
  if (action === 'add') return [`Symbol: ${symbol}`, `Company: ${company}`, `Decimals: ${decimals}`, `Price: ${priceKey}`]
  if (action === 'edit') return [`Company: ${company}`, `Price: ${priceKey}`]
  return []
}

export const pairMessage = ({ action, chainKey, address, symbol = '', company = '', decimals = '', priceKey = '', nonce }) =>
  [
    'Hup launchpad: stock pairs',
    `Action: ${action}`,
    `Chain: ${chainKey}`,
    `Token: ${String(address).toLowerCase()}`,
    ...signedFields({ action, symbol, company, decimals, priceKey }),
    `Nonce: ${nonce}`,
  ].join('\n')
