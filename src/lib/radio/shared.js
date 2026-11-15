/**
 * @file lib/radio/shared.js
 * @description Hup Radio helpers shared by the browser and the server: frequency labels, the
 * status of a station's year, and where a station's broadcast is right now. No server imports,
 * so the dial and the player can use it.
 */

import { RADIO_FREQ_MAX, RADIO_FREQ_MIN, RADIO_FREQ_STEP, RADIO_GRACE_SECONDS } from '@/config/radio'

/** Whether a value is a frequency on the dial, in tenths of a megahertz. */
export const isRadioFreq = (value) => {
  const freq = Number(value)
  return Number.isInteger(freq) && freq >= RADIO_FREQ_MIN && freq <= RADIO_FREQ_MAX && (freq - RADIO_FREQ_MIN) % RADIO_FREQ_STEP === 0
}

/** 999 → "99.9" */
export const freqLabel = (freq) => (Number(freq) / 10).toFixed(1)

/** "99.9", "999" or 999 → 999, or null when it is not on the dial. */
export const parseFreq = (value) => {
  const text = String(value ?? '').trim()
  const freq = text.includes('.') ? Math.round(Number(text) * 10) : Number(text)
  return isRadioFreq(freq) ? freq : null
}

/**
 * Where a frequency's year stands.
 * - `free`: nobody holds it, or the grace period after its year has ended.
 * - `active`: paid up.
 * - `grace`: the year has ended, and only the last owner may renew it.
 * @param {{expiresAt?: number}|null} station
 * @param {number} now Unix seconds.
 */
export const stationStatus = (station, now) => {
  if (!station?.owner || !station.expiresAt) return 'free'
  if (now <= station.expiresAt) return 'active'
  if (now <= station.expiresAt + RADIO_GRACE_SECONDS) return 'grace'
  return 'free'
}

/**
 * What is on air: every listener computes the same answer from the same playlist and start time,
 * which is what makes it a broadcast rather than a playlist each person starts from the top.
 * @param {{durationMs: number}[]} tracks In play order.
 * @param {number} epochMs When the playlist started, in milliseconds.
 * @param {number} nowMs The current time, corrected to the server's clock.
 * @returns {{index: number, offsetMs: number, remainingMs: number}|null} Null for an empty playlist.
 */
export const onAirPosition = (tracks, epochMs, nowMs) => {
  const playable = (tracks ?? []).filter((track) => track.durationMs > 0)
  if (!playable.length) return null
  const total = playable.reduce((sum, track) => sum + track.durationMs, 0)
  let into = (((nowMs - epochMs) % total) + total) % total
  for (const track of playable) {
    if (into < track.durationMs) {
      return { index: tracks.indexOf(track), offsetMs: into, remainingMs: track.durationMs - into }
    }
    into -= track.durationMs
  }
  return { index: tracks.indexOf(playable[0]), offsetMs: 0, remainingMs: playable[0].durationMs }
}

// --- Sign-in ---

export const RADIO_SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000

/** The exact string a wallet signs to manage its stations; the browser signs it, the server re-reads it. */
export const radioSessionMessage = ({ address, nonce, issuedAt }) =>
  [
    'Manage your Hup Radio stations',
    '',
    `Wallet: ${String(address ?? '').toLowerCase()}`,
    `Nonce: ${nonce}`,
    `Timestamp: ${issuedAt}`,
  ].join('\n')

/**
 * The exact string the admin wallet signs for one action on /admin/radio. Every field the server
 * acts on is in it, so a signature can't be replayed for a different frequency, wallet or order.
 */
export const radioAdminMessage = ({ action, freq, owner, years, days, takenDown, orderId, txHash, nonce }) =>
  [
    'Manage Hup Radio',
    '',
    `Action: ${action}`,
    ...(action === 'confirm'
      ? [`Order: ${orderId}`, `Transaction: ${String(txHash ?? '').toLowerCase()}`]
      : [`Frequency: ${freqLabel(parseFreq(freq) ?? 0)} FM`]),
    ...(action === 'grant' ? [`Owner: ${String(owner ?? '').toLowerCase()}`, `Years: ${years}`] : []),
    ...(action === 'extend' ? [`Days: ${days}`] : []),
    ...(action === 'takedown' ? [`Taken down: ${takenDown ? 'yes' : 'no'}`] : []),
    `Nonce: ${nonce}`,
  ].join('\n')

const durationFormat = (seconds) => {
  const minutes = Math.floor(seconds / 60)
  const rest = String(Math.floor(seconds % 60)).padStart(2, '0')
  return `${minutes}:${rest}`
}

/** 215000 → "3:35" */
export const formatTrackDuration = (durationMs) => durationFormat(Math.max(0, Math.round(Number(durationMs) / 1000)))
