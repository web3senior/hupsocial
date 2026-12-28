'use client'

import { useState } from 'react'

/**
 * A form that is checked while it is filled in. A field is corrected once it has been left with
 * something in it, or once the form was sent; what the server said about a field goes with its next
 * change.
 * @param {() => object} first
 * @param {(form: object) => { values: object, problems: Record<string, string> | null }} check
 */
export default function useChecked(first, check) {
  const [form, setForm] = useState(first)
  const [left, setLeft] = useState([])
  const [wasSent, setWasSent] = useState(false)
  const [answered, setAnswered] = useState({})
  const { values, problems } = check(form)

  const set = (field, value) => {
    setForm((now) => ({ ...now, [field]: value }))
    setAnswered(({ [field]: _, ...others }) => others)
  }
  const leave = (field) => setLeft((now) => (now.includes(field) ? now : [...now, field]))
  const errorOf = (field) => answered[field] ?? (wasSent || left.includes(field) ? problems?.[field] : undefined)

  return {
    form,
    set,
    /** Puts several fields in at once, as if nobody had touched them yet. */
    fill: (fields) => {
      setForm((now) => ({ ...now, ...fields }))
      setLeft([])
      setWasSent(false)
      setAnswered({})
    },
    values,
    problems,
    errorOf,
    /** Corrects a field from now on, as if it had been left. `field` below does this by itself. */
    leave,
    field: (name) => ({
      name,
      value: form[name],
      error: errorOf(name),
      onChange: (event) => set(name, event.target.value),
      onBlur: () => form[name].trim() && leave(name),
    }),
    /** Shows every problem, and takes the keyboard to the first of them on the page. */
    showProblems: (element, found = problems) => {
      setWasSent(true)
      if (found !== problems) setAnswered(found)
      const names = Object.keys(found)
      Array.from(element.elements)
        .find(({ name }) => names.includes(name))
        ?.focus()
    },
  }
}
