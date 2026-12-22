/**
 * The one size every mark beside a name is drawn at — premium check, ambassador, featured
 * achievement — so a row of them lines up as a set. Change it here, never per badge. `xs` is for
 * small bylines (12px names in a feed row), where the 14px mark outweighs the name.
 */
export const NAME_BADGE_SIZE = { xs: 11, sm: 14, lg: 18 }

/** @param {'xs'|'sm'|'lg'} size */
export const nameBadgePixels = (size) => NAME_BADGE_SIZE[size] ?? NAME_BADGE_SIZE.sm

// The checkmark runs from y=1.6 to y=20.4 in its 22-unit viewBox.
// Square logos have no such inset, so match their edge to the visible seal.
export const nameLogoPixels = (size) => Math.round(nameBadgePixels(size) * 18.8 / 22)
