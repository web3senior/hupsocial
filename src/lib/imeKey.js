/**
 * @file lib/imeKey.js
 * @description Tells a key meant for an input method (Chinese, Japanese, Korean) from one meant for
 * the page. Enter there confirms the characters being composed; taken as "send", it would send
 * half a word.
 */

/**
 * Safari reports the confirming Enter after the composition has already ended, with `isComposing`
 * back to false; the 229 key code is what still marks it.
 * @param {KeyboardEvent|import('react').KeyboardEvent} event A keydown.
 * @returns {boolean}
 */
export const isImeKey = (event) => Boolean((event.nativeEvent ?? event).isComposing || event.keyCode === 229)
