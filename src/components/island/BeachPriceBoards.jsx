'use client'

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { CASHTAGS } from '@/config/cashtags'
import { useCashtags } from '@/hooks/useCashtags'
import { changeFor, priceLabel, signedPercentLabel } from '@/lib/cashtagFormat'
import { SPAWN, heightAt } from './terrain'
import { SIGN_DEPTH, PALETTE, toon } from './toon'

const assets = [
  { symbol: 'BTC', logo: '/networks/bitcoin.svg' },
  { symbol: 'ETH', logo: '/networks/ethereum.svg' },
  { symbol: 'LYX', logo: '/networks/lukso.svg' },
]
const symbols = assets.map(({ symbol }) => symbol)
const plank = new THREE.BoxGeometry(5.4, 3.2, 0.22)
const cap = new THREE.BoxGeometry(5.58, 0.13, 0.34)
const panel = new THREE.PlaneGeometry(5.23, 3.03)
const post = new THREE.BoxGeometry(0.21, 2.9, 0.21)
// Arrival beach, with the front facing out from the island toward the sea.
const x = SPAWN.x + 5.9
const z = SPAWN.z
const seaFacing = Math.atan2(x, z)
const boardHeight = 2.75
const base = heightAt(x, z)

// The board draws no chart, so every row quotes the same 24h window. A token with no intraday
// history (LUKSO) comes back with a widened week-long series, which would otherwise win in
// changeFor and print a 7D move beside the others' 24h ones.
const dayChange = (token) => changeFor(token?.history?.range === '1D' ? token : { change24h: token?.change24h })

function paintBoard(texture, images, tokens, loading) {
  const ctx = texture.image.getContext('2d')
  const theme = getComputedStyle(document.documentElement)
  const color = (name) => theme.getPropertyValue(name).trim()
  const wood = ctx.createLinearGradient(0, 0, 120, texture.image.height)
  wood.addColorStop(0, '#d9a367')
  wood.addColorStop(0.38, '#b67b45')
  wood.addColorStop(1, '#885330')
  ctx.fillStyle = wood
  ctx.fillRect(0, 0, 1024, texture.image.height)
  ctx.strokeStyle = '#72432255'
  for (let y = 6; y < texture.image.height; y += 9) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(260, y + 14 * Math.sin(y), 730, y - 10, 1024, y + 5)
    ctx.stroke()
  }
  ctx.textAlign = 'center'
  ctx.font = 'bold 68px Georgia, serif'
  ctx.fillStyle = '#f6d69d'
  ctx.fillText('Market', 512, 76)
  ctx.fillStyle = '#452a1e'
  ctx.fillText('Market', 512, 73)
  ctx.fillRect(130, 48, 225, 2)
  ctx.fillRect(669, 48, 225, 2)
  for (const boltX of [30, 994]) {
    for (const boltY of [34, 562]) {
      ctx.fillStyle = '#76502e'
      ctx.beginPath()
      ctx.arc(boltX, boltY + 1, 7, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#e2bd73'
      ctx.beginPath()
      ctx.arc(boltX, boltY - 1, 5, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.fillStyle = '#613d25'
  ctx.beginPath()
  ctx.roundRect(45, 93, 934, 474, 14)
  ctx.fill()
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(50, 99, 924, 462, 10)
  ctx.clip()
  const walnut = ctx.createLinearGradient(50, 99, 850, 561)
  walnut.addColorStop(0, '#372318')
  walnut.addColorStop(0.5, '#25180f')
  walnut.addColorStop(1, '#312015')
  ctx.fillStyle = walnut
  ctx.fillRect(50, 99, 924, 462)
  ctx.strokeStyle = '#b37a4423'
  for (let y = 104; y < 561; y += 11) {
    const bend = 7 * Math.sin(y * 0.13)
    ctx.beginPath()
    ctx.moveTo(50, y)
    ctx.bezierCurveTo(320, y + bend, 630, y - bend, 974, y + 2)
    ctx.stroke()
  }
  ctx.restore()
  assets.forEach(({ symbol }, index) => {
    const y = 99 + index * 154
    const token = tokens.find((quote) => quote.symbol === symbol)
    const hasPrice = Number.isFinite(token?.price)
    const { change, label } = dayChange(token)
    const neutral = '#edc78d'
    const ink = hasPrice && change ? color(change > 0 ? '--up' : '--down') : neutral
    if (index > 0) {
      ctx.fillStyle = '#170f0a'
      ctx.fillRect(50, y, 924, 3)
      ctx.fillStyle = '#805633'
      ctx.fillRect(50, y + 3, 924, 1)
    }
    const image = images[index]
    if (image.complete && image.naturalWidth) ctx.drawImage(image, 80, y + 35, 84, 84)
    ctx.textAlign = 'left'
    ctx.fillStyle = neutral
    ctx.font = 'bold 53px system-ui'
    ctx.fillText(symbol, 192, y + 76)
    ctx.font = '33px system-ui'
    ctx.fillText(CASHTAGS[symbol].name, 194, y + 121)
    ctx.fillStyle = ink
    ctx.textAlign = 'right'
    ctx.font = 'bold 64px system-ui'
    ctx.fillText(hasPrice ? priceLabel(token.price) : '—', 942, y + 80, 488)
    ctx.font = 'bold 34px system-ui'
    const detail = hasPrice && change !== null ? signedPercentLabel(change) + '  ·  ' + label : ''
    ctx.fillText(hasPrice ? detail : loading ? 'Loading quote…' : 'Quote unavailable', 942, y + 125)
  })
  texture.needsUpdate = true
}

export default function BeachPriceBoards() {
  const { tokens, isLoading } = useCashtags(null, symbols)
  const images = useMemo(() => assets.map(() => new Image()), [])
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 592
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    return map
  }, [])
  useEffect(() => {
    images.forEach((image, index) => { image.src = assets[index].logo })
    return () => texture.dispose()
  }, [images, texture])
  useEffect(() => {
    const redraw = () => paintBoard(texture, images, tokens, isLoading)
    images.forEach((image) => image.addEventListener('load', redraw))
    const observer = new MutationObserver(redraw)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    redraw()
    return () => {
      observer.disconnect()
      images.forEach((image) => image.removeEventListener('load', redraw))
    }
  }, [images, texture, tokens, isLoading])
  return (
    <group position={[x, base, z]} rotation-y={seaFacing}>
      {[-2.08, 2.08].map((offset) => (
        <mesh key={offset} geometry={post} material={toon(PALETTE.woodDark)} position={[offset, 1.15, 0]} castShadow />
      ))}
      <mesh geometry={plank} material={toon(PALETTE.wood)} position-y={boardHeight} castShadow />
      <mesh geometry={cap} material={toon(PALETTE.woodDark)} position-y={boardHeight + 1.64} castShadow />
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={panel} position={[0, boardHeight, side * 0.112]} rotation-y={side === 1 ? 0 : Math.PI}>
          <meshBasicMaterial {...SIGN_DEPTH} map={texture} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}
