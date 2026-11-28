/**
 * @file lib/clash/tape.js
 * @description Plays a recorded Hup Clash round (engine snapshots plus events) into the renderer,
 * with hit-stop and slow motion. Browser-only.
 *
 * Broadcast tapes arrive in chunks while the round is still being revealed; the player may be given
 * a longer tape at any moment and simply keeps playing. When a schedule is set (live broadcast) it
 * runs a little fast after a hit-stop or a slow-motion finish until it is back on time.
 */

import { CLASH_TAPE_MS, CLASH_TAPE_STEP } from '@/config/clash'

export const createTapePlayer = () => {
  let frames = []
  let events = []
  let playhead = 0
  let fired = 0
  let stopUntil = 0
  let slow = null
  let lastNow = 0
  let schedule = null
  let speed = 1

  return {
    /** Replaces the tape; a longer copy of the same round keeps the playhead. */
    setTape(nextFrames, nextEvents) {
      frames = nextFrames ?? []
      events = nextEvents ?? []
    },
    restart() {
      playhead = 0
      fired = 0
      stopUntil = 0
      slow = null
      lastNow = 0
    },
    /** For a live broadcast: where the playhead should be, in ticks, at a given moment. */
    setSchedule(fn) {
      schedule = fn
    },
    setSpeed(next) {
      speed = next
    },
    /** Jumps to a tick without replaying the effects on the way. */
    seek(tick) {
      playhead = Math.max(0, Math.min(frames.length - 1, tick))
      fired = events.findIndex((event) => (event.t + 1) / CLASH_TAPE_STEP > playhead)
      if (fired < 0) fired = events.length
    },
    get length() {
      return frames.length
    },
    get done() {
      return frames.length > 0 && playhead >= frames.length - 1
    },
    /**
     * Advances to `now` and returns what to draw, firing events into the view as they are passed.
     * @returns {{a: object, b: object, alpha: number} | null}
     */
    frame(now, view) {
      if (!frames.length) return null
      let dt = lastNow ? Math.min(50, now - lastNow) : 0
      lastNow = now
      if (now < stopUntil) dt = 0
      let rate = speed
      if (slow && now < slow.until) rate *= slow.factor
      if (schedule) {
        const behind = schedule(now) - playhead
        if (behind > 30) rate *= behind > 120 ? 3 : 1.6
      }
      playhead = Math.min(frames.length - 1, playhead + (dt / CLASH_TAPE_MS) * rate)
      // An event pushed during engine tick t shows from the tape frame holding tick t + 1
      while (fired < events.length && (events[fired].t + 1) / CLASH_TAPE_STEP <= playhead) {
        const effect = view?.event(events[fired], now) ?? {}
        if (effect.stop && speed <= 2) stopUntil = now + effect.stop
        if (effect.slow && speed <= 2) slow = { factor: effect.slow.factor, until: now + effect.slow.ms }
        fired += 1
      }
      const index = Math.floor(playhead)
      return { a: frames[index], b: frames[Math.min(index + 1, frames.length - 1)], alpha: playhead - index, tick: index }
    },
  }
}
