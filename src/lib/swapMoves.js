// LYX this browser sent over Hyperlane and has not seen arrive, or not finished with. Only a list to
// follow along with: Hyperlane delivers by itself, and LYX that reached Ethereum is found by its
// balance, so losing this list loses no money.

const KEY = 'hup-swap-moves-v1'
const EVENT = 'hup-swap-moves'
const EMPTY = '[]'
const MAX_KEPT = 10

export const movesSnapshot = () => {
  try { return localStorage.getItem(KEY) || EMPTY } catch { return EMPTY }
}
export const movesServerSnapshot = () => EMPTY

export const subscribeMoves = (callback) => {
  window.addEventListener('storage', callback)
  window.addEventListener(EVENT, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(EVENT, callback)
  }
}

export const parseMoves = (snapshot) => {
  try { return JSON.parse(snapshot) } catch { return [] }
}

const write = (moves) => {
  try { localStorage.setItem(KEY, JSON.stringify(moves.slice(-MAX_KEPT))) } catch { /* Not remembered on this device. */ }
  window.dispatchEvent(new Event(EVENT))
}

/** @param {{messageId: string, toChainId: number, amount: string, recipient: string}} move `amount` in wei. */
export const addMove = (move) => write([...parseMoves(movesSnapshot()), { ...move, at: Date.now() }])

export const removeMove = (messageId) => write(parseMoves(movesSnapshot()).filter((move) => move.messageId !== messageId))
