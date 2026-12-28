/**
 * @file lib/menuKeys.js
 * @description The keys that move through a `role="menu"`, shared by every menu in the app.
 */

export const MENU_ITEM = '[role^="menuitem"]'
const ROW = '[data-menu-row]'

/**
 * Up and Down walk the menu, Home and End go to its ends. A row of choices side by side
 * (`data-menu-row`) is one stop on the way down, and Left and Right walk it.
 * @param {React.KeyboardEvent<HTMLElement>} event From the menu element itself.
 */
export function walkMenu(event) {
  const items = [...event.currentTarget.querySelectorAll(MENU_ITEM)]
  const current = document.activeElement
  const stopOf = (item) => item?.closest(ROW) ?? item
  let next = null
  if (event.key === 'Home') next = items[0]
  else if (event.key === 'End') next = items.at(-1)
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const stops = [...new Set(items.map(stopOf))]
    const step = event.key === 'ArrowDown' ? 1 : -1
    const stop = stops.at((stops.indexOf(stopOf(current)) + step) % stops.length)
    next = stop?.matches(MENU_ITEM) ? stop : stop?.querySelector(MENU_ITEM)
  } else if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && current?.closest(ROW)) {
    const row = [...current.closest(ROW).querySelectorAll(MENU_ITEM)]
    const isForward = (event.key === 'ArrowRight') === (getComputedStyle(current).direction !== 'rtl')
    next = row.at((row.indexOf(current) + (isForward ? 1 : -1)) % row.length)
  }
  if (!next) return
  event.preventDefault()
  next.focus({ preventScroll: true })
  // Only as far as it takes: a long list scrolls inside its menu, a short one does not move
  next.scrollIntoView({ block: 'nearest' })
}
