/**
 * @file lib/searchDialog.js
 * @description Opens the search popup from anywhere: the header's field, the phone's tab bar, Ctrl+K.
 * Same bus shape as lib/connectDialog.js. The handler runs inside the caller's own tap, which is
 * the only time iOS raises its keyboard for a field that code focuses.
 */

let handler = null

export const setSearchHandler = (next) => {
  handler = next
  return () => {
    if (handler === next) handler = null
  }
}

/** Opens the popup, or closes it when it is up. False when no popup is mounted. */
export const toggleSearch = () => {
  if (!handler) return false
  handler()
  return true
}

/**
 * Click handler for a link to /search: opens the popup instead. A click that asks for a new tab
 * or window, or one with no popup to open, still goes to the page.
 * @param {MouseEvent} event
 */
export const openSearchFromLink = (event) => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  if (toggleSearch()) event.preventDefault()
}
