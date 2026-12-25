import NotFoundMessage from '@/components/ui/NotFoundMessage'

// Renders inside the root layout, so it wears data-theme — the built-in 404 only reads the OS scheme.
export default function NotFound() {
  return (
    <div className="__container" data-width="small">
      <NotFoundMessage code="404" title="This page doesn’t exist">
        The link may be broken, or the page may have moved. Check the address, or head back to the feed.
      </NotFoundMessage>
    </div>
  )
}
