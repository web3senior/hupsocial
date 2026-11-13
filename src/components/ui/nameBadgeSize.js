/**
 * The one size every mark beside a name is drawn at — premium check, ambassador, featured
 * achievement — so a row of them lines up as a set. Change it here, never per badge.
 */
export const NAME_BADGE_SIZE = { sm: 14, lg: 18 }

/** @param {'sm'|'lg'} size */
export const nameBadgePixels = (size) => NAME_BADGE_SIZE[size] ?? NAME_BADGE_SIZE.sm
