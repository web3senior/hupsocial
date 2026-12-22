'use client'

import { useSyncExternalStore } from 'react'
import clsx from 'clsx'
import { DeviceMobileIcon, DeviceRotateIcon } from '@phosphor-icons/react'
import { applyOrientation, orientationSupport, setOrientationPreference, useOrientationPreference } from '@/lib/orientation'
import styles from './OrientationPreference.module.scss'

const OPTIONS = [
  { value: 'auto', label: 'Auto-rotate', hint: 'Hup turns with your phone and follows its rotation lock.' },
  { value: 'portrait', label: 'Portrait', hint: 'Hup stays upright, however you hold your phone.' },
  { value: 'landscape', label: 'Landscape', hint: 'Hup stays sideways, however you hold your phone.' },
]

// What to do when this device won't hold a lock, by orientationSupport()'s reason
const LIMITS = {
  ios: "iPhone and iPad don't let web apps lock rotation. Use the rotation lock in Control Center instead.",
  desktop: 'Rotation lock is available on supported phones and tablets.',
  install: 'Add Hup to your home screen and open it from there. Browser tabs aren’t allowed to lock rotation.',
  unsupported: "This browser can't lock rotation. Use your phone's rotation lock instead.",
}

// What the device allows doesn't change while the pane is open
const subscribeNever = () => () => {}

/**
 * Screen orientation: auto-rotate, or keep Hup in portrait or landscape. The OrientationKeeper in
 * ClientLayout applies the choice. The note under the options says when this device won't let us.
 */
export default function OrientationPreference() {
  const choice = useOrientationPreference()
  // Browser-only checks: null on the server, the device's answer once hydrated
  const support = useSyncExternalStore(subscribeNever, orientationSupport, () => null)

  const pick = async (value) => {
    setOrientationPreference(value)
    // Lock right away from the tap; the keeper repeats it on launch and on return
    await applyOrientation(value)
  }

  const limit = choice !== 'auto' && support && support !== 'ok' ? LIMITS[support] : null

  return (
    <div className={styles.orientation}>
      <header className={styles.orientation__header}>
        <span className={styles.orientation__icon}>
          <DeviceRotateIcon size={22} />
        </span>
        <div>
          <h4 className={styles.orientation__title}>Orientation</h4>
          <p className={styles.orientation__subtitle}>Follow your device’s rotation or keep Hup in one orientation where supported.</p>
        </div>
      </header>

      <fieldset className={styles.orientation__panel}>
        <legend className={styles.orientation__legend}>Screen orientation</legend>
        {OPTIONS.map((option) => (
          <label key={option.value} className={clsx(styles.orientation__row, choice === option.value && styles['orientation__row--active'])}>
            <span className={styles.orientation__copy}>
              <span className={styles.orientation__label}>
                <DeviceMobileIcon
                  size={16}
                  aria-hidden="true"
                  className={clsx(styles.orientation__glyph, option.value === 'landscape' && styles['orientation__glyph--landscape'])}
                />
                {option.label}
              </span>
              <span className={styles.orientation__hint}>{option.hint}</span>
            </span>
            <input
              type="radio"
              name="screen-orientation"
              value={option.value}
              checked={choice === option.value}
              onChange={() => pick(option.value)}
              className={styles.orientation__radio}
            />
          </label>
        ))}
      </fieldset>

      {limit && (
        <p className={styles.orientation__note} role="status">
          {limit}
        </p>
      )}
    </div>
  )
}
