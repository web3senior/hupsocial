'use client'

import clsx from 'clsx'
import { DECORATION_SLOTS } from '@/config/decorations'
import { useDecorationCatalog } from '@/hooks/useDecorationCatalog'
import { DECORATION_ART } from './Decorations'
import styles from './DecorationFrame.module.scss'

/** The decorations to draw at this size, in paint order, by the live catalog's `minSize` — which
    is where the admin's profile-only switch lands. */
const layersFor = (catalog, decorations, size) =>
  DECORATION_SLOTS.flatMap((slot) => {
    const item = catalog.get(decorations?.[slot])
    return item?.slot === slot && size >= item.minSize && DECORATION_ART[item.id] ? [item] : []
  })

/**
 * DecorationFrame
 * Stacks a wallet's avatar decorations around a picture. The picture stays the only thing in flow,
 * so the frame is exactly its box and no consumer's layout moves; every layer is positioned off it
 * and spills past it. With nothing to draw — no decorations, or an avatar too small for them — the
 * picture is returned as it was, without the wrapper.
 * @param {Object} props
 * @param {Object} [props.decorations] `{ [slot]: decorationId }`, as profiles carry it.
 * @param {number} props.size Laid-out avatar width in px; decides which layers fit.
 * @param {boolean} [props.fill] Fill the parent instead of shrinking to the picture — for a
 *   picture sized in percent, which needs a definite box to resolve against.
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children The picture.
 */
const DecorationFrame = ({ decorations, size, fill = false, className, children }) => {
  const catalog = useDecorationCatalog()
  const layers = layersFor(catalog, decorations, size)
  if (!layers.length) return children
  const crowned = layers.some(({ slot }) => slot === 'crown')

  /* Sized to the avatar rather than shrunk to the picture: a consumer that sizes its <img> in
     percent (`width: 100%` of its slot) needs a definite box to resolve against, or the picture
     falls back to its natural size — megapixels, in a 72px hover card. `data-decorated` lets a
     consumer make room for what spills past the edge. */
  return (
    <span
      className={clsx(styles.frame, fill && styles['frame--fill'], className)}
      style={fill ? undefined : { '--frame-size': `${size}px` }}
      data-decorated=""
    >
      {children}
      {layers.map(({ id, slot }) => {
        const Art = DECORATION_ART[id]
        return (
          <span key={slot} className={clsx(styles.frame__layer, styles[`frame__layer--${slot}`])}>
            <Art crowned={crowned} />
          </span>
        )
      })}
    </span>
  )
}

export default DecorationFrame
