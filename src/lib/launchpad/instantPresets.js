const KEY = 'hup:instant-trade-presets'
const EVENT = 'hup:instant-trade-presets'
export const DEFAULT_PRESETS = { buy: [25, 100, 250], sell: [25, 50, 100] }

export const validPresets = (side, values) => Array.isArray(values) && values.length === 3 && values.every((value) =>
  Number.isFinite(value) && value >= (side === 'buy' ? 0.01 : 1) && value <= (side === 'buy' ? 1_000_000 : 100) && (side === 'buy' || Number.isInteger(value)),
)

export function parseInstantPresets(raw) {
  try {
    const saved = JSON.parse(raw)
    return {
      buy: validPresets('buy', saved?.buy) ? saved.buy : DEFAULT_PRESETS.buy,
      sell: validPresets('sell', saved?.sell) ? saved.sell : DEFAULT_PRESETS.sell,
    }
  } catch {
    return DEFAULT_PRESETS
  }
}

export function readInstantPresets() {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function saveInstantPresets(side, values) {
  if (!['buy', 'sell'].includes(side) || !validPresets(side, values)) throw new Error('Enter three valid preset amounts.')
  const next = { ...parseInstantPresets(readInstantPresets()), [side]: values }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    throw new Error('Could not save presets. Browser storage may be blocked or full.')
  }
  window.dispatchEvent(new Event(EVENT))
}

export function subscribeInstantPresets(listener) {
  window.addEventListener(EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}
