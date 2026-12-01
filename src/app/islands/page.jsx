import WorldLoader from './_world/WorldLoader'

export const metadata = {
  title: 'Hup Island',
  description: 'Hup Island: a summer island to walk around, ringed by mini islands on wooden bridges that people own and decorate.',
}

/**
 * The island fills the window edge to edge beside the sidebar: no title bar, no card, no padding.
 * The bare full-width container is what widens the layout's content track to the whole window.
 */
export default function IslandsPage() {
  return (
    <div className="__container" data-width="full">
      <WorldLoader />
    </div>
  )
}
