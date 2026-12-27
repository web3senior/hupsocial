'use client'

import { PencilSimpleIcon, StarIcon } from '@phosphor-icons/react'
import { SPOT } from '@/config/spots'
import { APP_SPOTS } from '@/hooks/useApps'
import { useSpotOffer } from '@/hooks/useSpots'
import { canFeature } from '@/lib/apps'
import AppButton from './AppButton'

/** What the owner of a listing can do with it: buy it a spot at the top, or change it. */
export default function AppOwnerActions({ app, onFeature, onEdit }) {
  const { isOpen } = useSpotOffer(APP_SPOTS)

  return (
    <>
      {isOpen && canFeature(app) && (
        <AppButton icon={StarIcon} onClick={() => onFeature(app)}>
          {app.featuredUntil ? `Add ${SPOT.days} days` : 'Feature'}
        </AppButton>
      )}
      <AppButton icon={PencilSimpleIcon} onClick={() => onEdit(app)}>
        Edit
      </AppButton>
    </>
  )
}
