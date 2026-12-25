'use client'

import { forwardRef } from 'react'
import clsx from 'clsx'
import { useClientMounted } from '@/hooks/useClientMount'
import styles from './Select.module.scss'

/**
 * Select
 * A native <select> whose list wears the app's own look on a computer, with room for an icon and
 * a side note on every choice. Being native, it keeps type-ahead, arrow keys and its place in a
 * form. Phones show the picker their system draws, and so does any browser that can't style one
 * yet, so an option has to read well as plain text: "LYX · LUKSO".
 *
 * SelectField is this in the shared form box.
 *
 * @param {{value: string|number, label: string, note?: string, icon?: React.ReactNode, disabled?: boolean}[]} [props.options]
 * Options to render; pass `children` instead for optgroups or anything richer.
 * @param {string} [props.placeholder] What shows while nothing is chosen. A required select leaves
 * it out of the list; an optional one keeps it, as the way back to nothing.
 */
const Select = forwardRef(function Select({ options, placeholder, required, className, children, ...rest }, ref) {
  // Browsers that can't style a select drop markup inside <option> while reading the page, so the
  // icons wait until React is in charge or the two would disagree about what is there
  const mounted = useClientMounted()

  return (
    <select ref={ref} required={required} className={clsx(styles.select, className)} {...rest}>
      {placeholder && (
        <option value="" hidden={required}>
          {placeholder}
        </option>
      )}
      {options
        ? options.map(({ value, label, note, icon, disabled }) => (
            <option key={value} value={value} disabled={disabled}>
              {mounted && icon && (
                <span className={styles.select__icon} aria-hidden="true">
                  {icon}
                </span>
              )}
              {mounted && note ? (
                <>
                  <span>{label}</span>
                  <span className={styles.select__note}> · {note}</span>
                </>
              ) : (
                [label, note].filter(Boolean).join(' · ')
              )}
            </option>
          ))
        : children}
    </select>
  )
})

export default Select
