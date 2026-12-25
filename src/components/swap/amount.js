import { parseEther } from 'viem'

/** What was typed, kept to digits and one dot. Null when the change should be ignored. */
export const cleanAmount = (value) => {
  const next = value.replace(',', '.').replace(/[^0-9.]/g, '')
  return (next.match(/\./g) ?? []).length <= 1 ? next : null
}

/** An amount in wei (ETH and LYX both have 18 decimals). Zero for anything that is not one yet. */
export const toWei = (text) => {
  if (!/\d/.test(text)) return 0n
  try {
    return parseEther(text)
  } catch {
    return 0n
  }
}
