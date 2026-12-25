'use client'

import { PencilSimpleIcon, StarIcon } from '@phosphor-icons/react'
import { useFeatureOffer } from '@/hooks/useApps'
import { canFeature, FEATURE } from '@/lib/apps'
import AppButton from './AppButton'

/** What the owner of a listing can do with it: buy it a spot at the top, or change it. */
export default function AppOwnerActions({ app, onFeature, onEdit }) {
  const { isOpen } = useFeatureOffer()

  return (
    <>
      {isOpen && canFeature(app) && (
        <AppButton icon={StarIcon} onClick={() => onFeature(app)}>
          {app.featuredUntil ? `Add ${FEATURE.days} days` : 'Feature'}
        </AppButton>
      )}
      <AppButton icon={PencilSimpleIcon} onClick={() => onEdit(app)}>
        Edit
      </AppButton>
    </>
  )
}
