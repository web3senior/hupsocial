import { isAddressEqual } from 'viem'

export function vaultFeeStatus({ destination, vault, supported }) {
  if (!supported) return {
    connection: 'Not verified',
    lock: 'Lock unknown',
    tone: 'neutral',
    note: 'This token’s launchpad fee routing has not been verified. Direct deposits do not prove a fee connection or a permanent commitment.',
  }
  if (!destination) return {
    connection: 'Verification unavailable',
    lock: 'Lock unknown',
    tone: 'neutral',
    note: 'The fee recipient or its lock state could not be read. No fee connection is confirmed.',
  }
  const connected = isAddressEqual(destination.recipient, vault)
  if (!connected) return {
    connection: destination.kind === 'split' ? 'Split recipient · route unverified' : 'Fees routed elsewhere',
    lock: destination.locked ? 'Other recipient locked' : 'Recipient changeable',
    tone: 'neutral',
    note: destination.kind === 'split'
      ? 'Fees go to a split contract. Its allocations and their lock state have not been verified for this vault.'
      : 'The current creator fee recipient is not this vault. Its lock state does not represent a commitment to this vault.',
  }
  return {
    connection: 'Fees connected',
    lock: destination.locked ? 'Recipient locked' : 'Recipient changeable',
    tone: destination.locked ? 'locked' : 'changeable',
    note: destination.locked
      ? 'The creator fee recipient is this vault and the Hup locker permanently prevents changing it. This applies to the creator’s fee share on this network, not all token trading fees. Collection may still need to be triggered.'
      : 'The creator fee recipient is this vault, but the creator can redirect future fees. Collection may still need to be triggered.',
  }
}
