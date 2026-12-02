'use client'

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { CASHTAGS } from '@/config/cashtags'
import { useCashtags } from '@/hooks/useCashtags'
import { changeFor, priceLabel, signedPercentLabel } from '@/lib/cashtagFormat'
import { SPAWN, heightAt } from './terrain'
import { PALETTE, toon } from './toon'

const assets = [
  { symbol: 'BTC', logo: '/networks/bitcoin.svg' },
  { symbol: 'ETH', logo: '/networks/ethereum.svg' },
  { symbol: 'LYX', logo: '/networks/lukso.svg' },
]
const symbols = assets.map(({ symbol }) => symbol)
const plank = new THREE.BoxGeometry(5.4, 3.2, 0.22)
const panel = new THREE.PlaneGeometry(5.23, 3.03)
const post = new THREE.BoxGeometry(0.21, 2.9, 0.21)
// Arrival beach, with the front facing out from the island toward the sea.
const x = SPAWN.x + 5.9
const z = SPAWN.z
const seaFacing = Math.atan2(x, z)
const boardHeight = 2.75
const base = heightAt(x, z)

function paintBoard(texture, images, tokens, loading) {
  const ctx = texture.image.getContext('2d')
  const theme = getComputedStyle(document.documentElement)
  const color = (name) => theme.getPropertyValue(name).trim()
  ctx.fillStyle = '#dca870'
  ctx.fillRect(0, 0, 1024, texture.image.height)
  ctx.strokeStyle = '#93603366'
  for (let y = 8; y < texture.image.height; y += 14) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(270, y + 12, 690, y - 16, 1024, y + 4)
    ctx.stroke()
  }
  ctx.textAlign = 'center'
  ctx.fillStyle = '#412817'
  ctx.font = 'bold 52px system-ui'
  ctx.fillText('Market', 512, 65)
  assets.forEach(({ symbol }, index) => {
    const y = 96 + index * 162
    const token = tokens.find((quote) => quote.symbol === symbol)
    const hasPrice = Number.isFinite(token?.price)
    const { change, label } = changeFor(token)
    const neutral = color('--foreground')
    const ink = hasPrice && change ? color(change > 0 ? '--up' : '--down') : neutral
    ctx.fillStyle = color('--background')
    ctx.fillRect(16, y, 992, 156)
    const image = images[index]
    if (image.complete && image.naturalWidth) ctx.drawImage(image, 44, y + 34, 88, 88)
    ctx.textAlign = 'left'
    ctx.fillStyle = neutral
    ctx.font = 'bold 53px system-ui'
    ctx.fillText(symbol, 162, y + 76)
    ctx.font = '33px system-ui'
    ctx.fillText(CASHTAGS[symbol].name, 164, y + 121)
    ctx.fillStyle = ink
    ctx.textAlign = 'right'
    ctx.font = 'bold 64px system-ui'
    ctx.fillText(hasPrice ? priceLabel(token.price) : '—', 972, y + 80, 552)
    ctx.font = 'bold 34px system-ui'
    const detail = hasPrice && change !== null ? signedPercentLabel(change) + '  ·  ' + label : ''
    ctx.fillText(hasPrice ? detail : loading ? 'Loading quote…' : 'Quote unavailable', 972, y + 125)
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
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={panel} position={[0, boardHeight, side * 0.112]} rotation-y={side === 1 ? 0 : Math.PI}>
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}
