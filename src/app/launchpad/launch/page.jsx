import LaunchpadHome from '../page'
import LaunchComposer from './_components/LaunchComposer'

export const metadata = { title: 'Launch' }

// The launch flow is a dialog over the launchpad itself: closing it leaves you where you were
export default function LaunchPage() {
  return (
    <>
      <LaunchpadHome />
      <LaunchComposer />
    </>
  )
}
