/**
 * @file api/v1/globes/image/[id]/route.jsx
 * @description A picture of one Hup Globe for its token metadata: a flat illustration in the
 * globe's own colours (sky, sand, sea, stand) with its biome's emblem, number, name and tier. The
 * 3D scene needs a browser, so this stands in wherever wallets and marketplaces show the token.
 * `collection` draws the collection's cover. A globe still rolling shows frosted glass.
 */

import { ImageResponse } from 'next/og'
import { GLOBE_MAX_SUPPLY } from '@/config/globes'
import { GLOBE_STATUS } from '@/lib/globeContracts'
import { parseTokenNumber, readGlobe } from '@/lib/globeMetadata'
import { globeKey, rollGlobe } from '@/lib/globeSeed'

export const runtime = 'nodejs'

const SIZE = 1024
const count = new Intl.NumberFormat('en')

const EMBLEM = { beach: '🌴', lagoon: '🏝️', autumn: '🍁', snow: '⛄', desert: '🌵', candy: '🍭', night: '🌙', golden: '👑' }
const SKY = { day: ['#bfe6ff', '#fff3f7'], golden: ['#ffd6a8', '#fff1e0'], frost: ['#dce8ff', '#f6f9ff'], night: ['#3b4383', '#7a7fc0'] }
const TIER_COLORS = {
  Common: ['#eceff3', '#5b6472'],
  Uncommon: ['#dcf5e6', '#1f7a4a'],
  Rare: ['#dbeaff', '#1f5fbf'],
  Epic: ['#efe2ff', '#6b35c9'],
  Legendary: ['#fff0c2', '#9a6a00'],
}

function Card({ title, subtitle, tier, children, corner }) {
  const [tierBg, tierFg] = TIER_COLORS[tier] || TIER_COLORS.Common
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', position: 'relative', background: 'linear-gradient(180deg, #ffeef4 0%, #ffd3e1 70%, #ffc4d6 100%)', fontFamily: 'sans-serif' }}>
      {corner && <div style={{ position: 'absolute', top: 56, left: 64, display: 'flex', fontSize: 52, fontWeight: 700, color: '#7a3b55' }}>{corner}</div>}
      {children}
      <div style={{ position: 'absolute', bottom: 60, left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <div style={{ display: 'flex', fontSize: 60, fontWeight: 700, color: '#4a2436' }}>{title}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          {tier && <div style={{ display: 'flex', padding: '8px 26px', borderRadius: 999, background: tierBg, color: tierFg, fontSize: 34, fontWeight: 700 }}>{tier}</div>}
          {subtitle && <div style={{ display: 'flex', fontSize: 34, color: '#8a5a6e' }}>{subtitle}</div>}
        </div>
      </div>
    </div>
  )
}

function GlobeArt({ globe, frosted }) {
  const palette = globe.biome.palette
  const [skyTop, skyBottom] = SKY[globe.light] || SKY.day
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: -120 }}>
      <div style={{ width: 600, height: 600, borderRadius: 300, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', overflow: 'hidden', border: '12px solid rgba(255,255,255,0.9)', background: frosted ? 'linear-gradient(180deg, #f4f1fb, #e6e0f2)' : `linear-gradient(180deg, ${skyTop}, ${skyBottom})`, position: 'relative' }}>
        {/* Satori lays out a fragment's children oddly, so the layers are plain siblings */}
        {frosted
          ? [<div key="mark" style={{ position: 'absolute', top: 170, left: 0, right: 0, display: 'flex', justifyContent: 'center', fontSize: 220, fontWeight: 700, color: '#b9a8d6' }}>?</div>]
          : [
              // The sky takes the space left and sets the emblem down on the sand line
              <div key="sky" style={{ width: '100%', flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
                <div style={{ display: 'flex', fontSize: 210, lineHeight: 1 }}>{EMBLEM[globe.biome.id] || '🌴'}</div>
              </div>,
              <div key="sand" style={{ width: '100%', height: 200, display: 'flex', flexShrink: 0, background: `linear-gradient(180deg, ${palette.ground}, ${palette.shore})` }} />,
              <div key="sea" style={{ width: '100%', height: 110, display: 'flex', flexShrink: 0, background: `linear-gradient(180deg, ${palette.water}, ${palette.deep})` }} />,
            ]}
      </div>
      <div style={{ width: 470, height: 100, marginTop: -30, display: 'flex', borderRadius: 28, background: globe.base.color, border: `10px solid ${globe.base.band}` }} />
    </div>
  )
}

export async function GET(_request, context) {
  const { id } = await context.params
  const options = { width: SIZE, height: SIZE, headers: { 'Cache-Control': 'public, max-age=300, s-maxage=600' } }

  if (id === 'collection') {
    const sample = rollGlobe('globe:sample')
    return new ImageResponse(<Card title="Hup Globes" subtitle={`${count.format(GLOBE_MAX_SUPPLY)} little worlds`}><GlobeArt globe={sample} /></Card>, options)
  }

  const number = parseTokenNumber(id)
  if (!number) return new Response('Not a globe number', { status: 400 })
  let state
  try {
    state = await readGlobe(number)
  } catch (error) {
    console.error('Globe image failed', error)
    return new Response('Could not read this globe', { status: 502 })
  }
  if (!state) return new Response('No such globe', { status: 404 })

  if (state.status !== GLOBE_STATUS.REVEALED) {
    const preview = rollGlobe(globeKey(number))
    return new ImageResponse(<Card title={`Globe #${number}`} subtitle="Rolling…" corner={`#${number}`}><GlobeArt globe={preview} frosted /></Card>, { ...options, headers: { 'Cache-Control': 'public, max-age=30' } })
  }
  const globe = rollGlobe(globeKey(number), { seed: state.seed })
  return new ImageResponse(<Card title={globe.biome.name} tier={globe.rarity.tier} corner={`#${number}`}><GlobeArt globe={globe} /></Card>, options)
}
