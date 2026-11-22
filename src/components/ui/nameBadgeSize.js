/**
 * The one size every mark beside a name is drawn at — premium check, ambassador, featured
 * achievement — so a row of them lines up as a set. Change it here, never per badge. `xs` is for
 * small bylines (12px names in a feed row), where the 14px mark outweighs the name.
 */
export const NAME_BADGE_SIZE = { xs: 11, sm: 14, lg: 18 }

/** @param {'xs'|'sm'|'lg'} size */
export const nameBadgePixels = (size) => NAME_BADGE_SIZE[size] ?? NAME_BADGE_SIZE.sm
