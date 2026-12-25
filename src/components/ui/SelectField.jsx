'use client'

import { forwardRef } from 'react'
import clsx from 'clsx'
import Field from './Field'
import Select from './Select'
import styles from './Field.module.scss'

/**
 * A select in the shared boxed shell, the same box TextField renders. The select fills the whole
 * box, so a click on its label or its arrow opens the list too, and the list lines up with it.
 *
 * `options`, `placeholder` and everything a select takes go to Select. An option's icon also
 * leads the box while it is the chosen one, on every device.
 *
 * @param {React.ReactNode} [props.label]
 * @param {React.ReactNode} [props.hint]
 * @param {React.ReactNode} [props.error] Marks the box invalid and prints under it.
 */
const SelectField = forwardRef(function SelectField({ id, label, hint, error, disabled = false, className, boxClassName, selectClassName, ...selectProps }, ref) {
  const icon = selectProps.options?.find(({ value }) => String(value) === String(selectProps.value))?.icon

  return (
    <Field id={id} label={label} hint={hint} error={error} disabled={disabled} className={className} boxClassName={clsx(styles['field__box--select'], boxClassName)}>
      {({ id: controlId, describedBy, invalid }) => (
        <>
          {icon && (
            <span className={styles.field__icon} aria-hidden="true">
              {icon}
            </span>
          )}
          <Select
            id={controlId}
            ref={ref}
            disabled={disabled}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            className={clsx(styles.field__select, selectClassName)}
            {...selectProps}
          />
        </>
      )}
    </Field>
  )
})

export default SelectField
