import { useEffect } from 'react'

const isItem = (button, bar) => button.closest('[popover], [role="toolbar"]') === bar

/**
 * One tab stop for a `role="toolbar"` with `focusgroup="toolbar wrap"`: arrows, Home and End move
 * inside it. Does nothing where the browser has focusgroup itself. Buttons inside popovers that
 * open from the bar keep their own tab order.
 * @param {import('react').RefObject<HTMLElement>} ref The toolbar.
 */
export default function useToolbarFocus(ref) {
  // Every render: tools come and go with the kind of post
  useEffect(() => {
    const bar = ref.current
    if (!bar || 'focusGroup' in HTMLElement.prototype) return

    const items = [...bar.querySelectorAll('button')].filter((button) => isItem(button, bar))
    const setStop = (stop) => items.forEach((item) => (item.tabIndex = item === stop ? 0 : -1))
    setStop(items.find((item) => item.getAttribute('tabindex') === '0') ?? items[0])

    const handleFocusIn = ({ target }) => {
      if (items.includes(target)) setStop(target)
    }
    const handleKeyDown = (event) => {
      const index = items.indexOf(event.target)
      if (index < 0) return
      const forward = getComputedStyle(bar).direction === 'rtl' ? -1 : 1
      const next = {
        ArrowRight: index + forward,
        ArrowLeft: index - forward,
        Home: 0,
        End: items.length - 1,
      }[event.key]
      if (next === undefined) return
      event.preventDefault()
      items[(next + items.length) % items.length].focus()
    }

    bar.addEventListener('focusin', handleFocusIn)
    bar.addEventListener('keydown', handleKeyDown)
    return () => {
      bar.removeEventListener('focusin', handleFocusIn)
      bar.removeEventListener('keydown', handleKeyDown)
    }
  })
}
