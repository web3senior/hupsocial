'use client'

/**
 * @file app/islands/_world/WorldLoader.jsx
 * @description Loads the 3D island in the browser only: three.js and the island's geometry stay
 * out of the server render and the first paint, behind a spinner.
 */

import dynamic from 'next/dynamic'
import { ContentSpinner } from '@/components/Loading'

const IslandWorld = dynamic(() => import('@/components/island/IslandWorld'), { ssr: false, loading: () => <ContentSpinner /> })

export default function WorldLoader() {
  return <IslandWorld />
}
