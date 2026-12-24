const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' })

export const PATRON_PURPOSE_MAX = 140
export const PATRON_UPDATE_MAX = 280

export const patronDollars = (cents) => usd.format(cents / 100)

export function patronCents(dollars) {
  const cents = Math.round(dollars * 100)
  if (!Number.isSafeInteger(cents) || cents < 0 || cents / 100 !== dollars) return null
  return cents
}

// The admin signs every field, including the recipient exactly as typed.
const receiptAction = ({ recipient, networkId, txHash, cents, show }) => [
  'Credit a Hup contribution.',
  `Profile: ${recipient}`,
  `Network: ${networkId}`,
  `Transaction: ${txHash}`,
  `Value: ${cents ? `${patronDollars(cents)} USD` : 'keep the recorded value'}`,
  `Show publicly: ${show ? 'yes' : 'no change'}`,
].join('\n')

export function patronSettingsMessage({ wallet, setting, value, nonce }) {
  if (setting === 'receipt') return `${receiptAction(value)}\nWallet: ${wallet}\nNonce: ${nonce}`
  if (setting === 'purpose') return `${value ? `Set the Hup Patrons goal purpose to: ${value}` : 'Remove the Hup Patrons goal purpose.'}\nWallet: ${wallet}\nNonce: ${nonce}`
  if (setting === 'update') return `Post a Hup Patrons update: ${value}\nWallet: ${wallet}\nNonce: ${nonce}`
  if (setting === 'removeUpdate') return `Remove Hup Patrons update ${value}.\nWallet: ${wallet}\nNonce: ${nonce}`
  const action = setting === 'goal'
    ? value ? `Set the Hup Patrons goal to ${patronDollars(value)} USD.` : 'Remove the Hup Patrons goal.'
    : value
      ? 'Show my past and future Hup contributions, amounts and transaction links publicly.'
      : 'Hide my Hup contributions, amounts and transaction links on Hup.'
  return `${action}\nWallet: ${wallet}\nNonce: ${nonce}`
}
