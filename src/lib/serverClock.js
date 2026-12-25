/**
 * @file lib/serverClock.js
 * @description The time as the server reads it, for dating a message a wallet is about to sign.
 *
 * The server refuses a signature dated more than five minutes from its own clock. Dated from the
 * device instead, a phone or PC whose clock is wrong is told "that signature has expired" on every
 * try, however quickly it signs. The nonce each of those messages needs arrives with the server's
 * time, so the difference is always known by the time there is something to sign.
 */

let offsetMs = 0

/**
 * Records how far this device's clock is from the server's.
 * @param {number} serverMs The server's Date.now(). Anything else leaves the last answer standing.
 */
export const noteServerTime = (serverMs) => {
  if (Number.isSafeInteger(serverMs)) offsetMs = serverMs - Date.now()
}

/** @returns {number} Milliseconds, by the server's clock; the device's own until a nonce has been read. */
export const serverNow = () => Date.now() + offsetMs
