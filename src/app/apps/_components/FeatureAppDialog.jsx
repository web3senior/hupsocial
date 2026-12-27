'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import AppIcon from '@/components/apps/AppIcon'
import SpotSheet from '@/components/SpotSheet'
import { APP_SPOTS, useAppsRefresh, useAppsWallet } from '@/hooks/useApps'
import { useUnfinishedSpots } from '@/hooks/useSpots'

/**
 * Feature App Dialog
 * Sells the owner of a reviewed app a spot in the Featured row. `ref.open(app)` opens it. It also
 * finishes a payment that an earlier visit made and left before Hup had seen it.
 * @param {() => void} [props.onFeatured] After a spot was added to any app.
 */
const FeatureAppDialog = forwardRef(function FeatureAppDialog({ onFeatured }, ref) {
  const sheetRef = useRef(null)
  const wallet = useAppsWallet()
  const refresh = useAppsRefresh()
  const [app, setApp] = useState(null)

  useImperativeHandle(ref, () => ({
    open: (next) => {
      setApp(next)
      sheetRef.current?.open()
    },
  }))

  const finish = async () => {
    await refresh()
    onFeatured?.()
  }
  useUnfinishedSpots(APP_SPOTS, finish)

  return (
    <SpotSheet
      ref={sheetRef}
      spots={APP_SPOTS}
      subject={app && { body: { appId: app.id }, name: app.name, art: <AppIcon name={app.name} logo={app.logo} size={52} />, featuredUntil: app.featuredUntil }}
      wallet={wallet}
      thing="app"
      page="Apps"
      onBought={finish}
    />
  )
})

export default FeatureAppDialog
