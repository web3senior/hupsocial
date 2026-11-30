/**
 * @file api/v1/globes/decor/image/[id]/route.jsx
 * @description A picture of one decor item (by item type id) for its tokens' metadata: its icon,
 * logo or swatch on a soft tile, with its name and edition size. `collection` draws the
 * collection's cover from a handful of items.
 */

import { ImageResponse } from 'next/og'
import { GLOBE_DECOR, decorByTypeId, siteUrl } from '@/config/globes'
import { BACKDROPS, GLASS_FINISHES } from '@/lib/globeLooks'

export const runtime = 'nodejs'

const SIZE = 1024

function Art({ item, size }) {
  if (item.category === 'backdrop') {
    return <div style={{ width: size, height: size, display: 'flex', borderRadius: size * 0.16, background: BACKDROPS[item.kind]?.swatch, border: '8px solid rgba(255,255,255,0.9)' }} />
  }
  if (item.category === 'glass') {
    return (
      <div style={{ width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: size * 0.16, background: 'linear-gradient(160deg, #ffd9e6, #c8e7ff)' }}>
        <div style={{ width: size * 0.72, height: size * 0.72, display: 'flex', borderRadius: size, background: GLASS_FINISHES[item.kind]?.swatch, border: '8px solid rgba(255,255,255,0.95)' }} />
      </div>
    )
  }
  if (item.image) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`${siteUrl()}${item.image}`} width={size * 0.8} height={size * 0.8} alt="" />
  }
  return <div style={{ display: 'flex', fontSize: size * 0.8 }}>{item.icon}</div>
}

export async function GET(_request, context) {
  const { id } = await context.params
  const options = { width: SIZE, height: SIZE, headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' } }
  const frame = (children, title, subtitle) => (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 40, background: 'linear-gradient(180deg, #fff6ea 0%, #ffe3ec 100%)', fontFamily: 'sans-serif' }}>
      {children}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', fontSize: 64, fontWeight: 700, color: '#4a2436' }}>{title}</div>
        <div style={{ display: 'flex', fontSize: 34, color: '#8a5a6e' }}>{subtitle}</div>
      </div>
    </div>
  )

  if (id === 'collection') {
    const picks = GLOBE_DECOR.filter((item) => item.icon && item.category === 'things').slice(0, 6)
    return new ImageResponse(
      frame(
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', width: 660, gap: 30 }}>
          {picks.map((item) => <div key={item.typeId} style={{ display: 'flex', fontSize: 170 }}>{item.icon}</div>)}
        </div>,
        'Hup Globe Decor',
        'Limited editions for your globe',
      ),
      options,
    )
  }

  const item = decorByTypeId(id)
  if (!item) return new Response('No such item', { status: 404 })
  return new ImageResponse(frame(<Art item={item} size={520} />, item.name, `Edition of ${item.supply}`), options)
}
