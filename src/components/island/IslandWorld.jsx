'use client'

/**
 * @file components/island/IslandWorld.jsx
 * @description Hup Island as one place to walk: a summer island ringed by mini islands on bridges,
 * a pier, a lighthouse and boats in an open sea. Walk mode follows your beach-goer from behind; Map
 * mode shows the whole island to orbit and zoom (click or tap to walk somewhere). Everyone on the
 * island sees everyone else walking (useIslandPresence). Mini islands are bought offchain
 * (lib/islandClient.js); standing on one shows its panel, and an owner decorates theirs with the
 * free starter kit and an uploaded sound, saving with a signature. Islanders emote and talk in
 * speech bubbles (IslandTalk), tap each other to see who they are (IslanderCard), and go stand
 * beside anyone from that card or the list of who's here. The island's regulars (Locals) stroll
 * about, greet and chat, and remember who you are (LocalCard). At a glowing meadow patch anyone can eat
 * a magic mushroom (MushroomEffect), magic or poison, for a short show everyone sees. The page stops
 * drawing while it's hidden.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Canvas, useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { lukso } from 'wagmi/chains'
import { useConfig, useConnection, useSignMessage } from 'wagmi'
import { ArrowCounterClockwiseIcon, ArrowFatUpIcon, CameraRotateIcon, CaretDownIcon, CaretLeftIcon, CaretRightIcon, CaretUpIcon, ClockIcon, DotsThreeIcon, HouseLineIcon, ListIcon, MapTrifoldIcon, MoonIcon, PersonSimpleRunIcon, PersonSimpleWalkIcon, MagnifyingGlassMinusIcon, QuestionIcon, StorefrontIcon, SunIcon } from '@phosphor-icons/react'
import { findPlot } from '@/config/islandPlots'
import { TREASURE_KIT, findTreasure } from '@/config/islandDig'
import { SHOWCASE_CHAIN_ID } from '@/config/islandShowcase'
import { sameAddress } from '@/lib/address'
import { openConnect } from '@/lib/connectDialog'
import { buyIsland, confirmPendingIslandOrders, declined, islandError, saveLayout } from '@/lib/islandClient'
import { footprintOf } from '@/lib/islandLayout'
import NftDetailModal from '@/components/NftDetailModal'
import { useIslandInventory, useIslandWorld } from '@/hooks/useHupIsland'
import { useProfile } from '@/hooks/useProfile'
import { toast } from '@/components/NextToast'
import NativePopover from '@/components/ui/NativePopover'
import { useSidebarStore } from '@/stores/useSidebarStore'
import PlotEditor, { reachFor } from './PlotEditor'
import { PlotEditorPanel, PlotPanel } from './PlotPanels'
import Plots, { PlotWatch, SoundWatch } from './Plots'
import Scenery from './Scenery'
import SeasonScene from './SeasonScene'
import IslandAds from './IslandAds'
import GlowLights from './GlowLights'
import DayNight from './DayNight'
import useIslandSound from './useIslandSound'
import useIslandPresence from './useIslandPresence'
import People from './People'
import IslandRoster from './IslandRoster'
import { defaultGender } from './islanderFigure'
import IslanderCard from './IslanderCard'
import OwnerCard from './OwnerCard'
import IslandDog from './IslandDog'
import { PirateMapPin } from './PirateShip'
import DogCard from './DogCard'
import Locals from './Locals'
import LocalCard from './LocalCard'
import { DOG_ID } from './dogWorld'
import IslandTalk from './IslandTalk'
import IslandMarket from './IslandMarket'
import EmoteWheel from './EmoteWheel'
import LookEditor from './LookEditor'
import { footingAt } from './terrain'
import useIslandDig from './useIslandDig'
import DigSpots, { DigWatch } from './DigSpots'
import DigHud from './DigHud'
import { OfficeButton, OfficeWatch, RealEstateOffice } from './RealEstateOffice'
import { HupLore, LoreButton, LoreWatch } from './HupLore'
import LoreBook from './LoreBook'
import { MushroomHud, MushroomWatch } from './MushroomEffect'
import { findMushroomEffect } from './mushroomWorld'
import { TIME_SETTINGS, isNightHour, islandHour } from './daylight'
import { Walker } from './Walker'
import styles from './IslandWorld.module.scss'

const TIME_KEY = 'hup:island-time'
// Auto camera (Walker): on unless this browser switched it off
const AUTO_CAMERA_KEY = 'hup:island-autocam'
const ME_WAIT_MS = 4000
const TIME_LABEL = { auto: 'your clock', day: 'Day', night: 'Night' }

/** The island time this browser chose: auto (its own clock), day or night. */
const readTimeSetting = () => {
  try {
    const saved = window.localStorage.getItem(TIME_KEY)
    return TIME_SETTINGS.includes(saved) ? saved : 'auto'
  } catch {
    return 'auto'
  }
}
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

// The touch pad's keys; drawn as icons, since phones turn ◀ ▶ into colour emoji
const PAD = [
  { code: 'KeyW', Icon: CaretUpIcon, label: 'Forward', area: 'up' },
  { code: 'KeyA', Icon: CaretLeftIcon, label: 'Left', area: 'left' },
  { code: 'KeyS', Icon: CaretDownIcon, label: 'Back', area: 'down' },
  { code: 'KeyD', Icon: CaretRightIcon, label: 'Right', area: 'right' },
]

/**
 * A touch control that holds a key down while pressed, the same as the keyboard. It lets go when
 * that finger lifts anywhere (watched on the window), not on pointer capture: some in-app wallet
 * browsers drop a button's capture the moment it's taken, which let go of the key at once and left
 * the walker standing still.
 */
function HoldKey({ code, inputRef, className, label, children }) {
  const finger = useRef(null)
  useEffect(() => () => finger.current?.(), [])
  return (
    <button
      type="button"
      tabIndex={-1}
      className={className}
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault()
        finger.current?.()
        const id = event.pointerId
        inputRef.current.keys.add(code)
        if (code === 'Space') inputRef.current.jump = true
        const lift = (up) => {
          if (up && up.pointerId !== id) return
          inputRef.current.keys.delete(code)
          window.removeEventListener('pointerup', lift)
          window.removeEventListener('pointercancel', lift)
          finger.current = null
        }
        window.addEventListener('pointerup', lift)
        window.addEventListener('pointercancel', lift)
        finger.current = () => lift()
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
    </button>
  )
}

const COMPASS_POINTS = [
  { label: 'N', name: 'north' },
  { label: 'E', name: 'east' },
  { label: 'S', name: 'south' },
  { label: 'W', name: 'west' },
]

/**
 * Turns the on-screen compass with the camera, straight on the DOM (no React render per frame).
 * North is world -z and east is +x, so the camera's heading is measured clockwise from -z and the
 * dial turns the other way to keep N pointing north on screen.
 */
function CompassWatch({ dialRef }) {
  const look = useMemo(() => new THREE.Vector3(), [])
  const last = useRef(null)
  useFrame(({ camera }) => {
    const dial = dialRef.current
    if (!dial) return
    camera.getWorldDirection(look)
    // Looking straight down there's no heading to read: keep the last one
    if (Math.hypot(look.x, look.z) < 1e-4) return
    const heading = Math.atan2(look.x, -look.z)
    if (last.current !== null && Math.abs(heading - last.current) < 0.002) return
    last.current = heading
    dial.style.setProperty('--heading', `${-heading}rad`)
  })
  return null
}

/** A small compass rose, fixed on screen; CompassWatch turns its dial. */
function Compass({ dialRef }) {
  return (
    <div className={styles.compass} role="img" aria-label="Compass: N marks north">
      <div ref={dialRef} className={styles.compass__dial}>
        {COMPASS_POINTS.map((point) => (
          <span key={point.label} className={clsx(styles.compass__point, styles[`compass__point--${point.name}`])}>
            {point.label}
          </span>
        ))}
        <span className={styles.compass__needle} aria-hidden="true" />
      </div>
    </div>
  )
}

export default function IslandWorld() {
  const config = useConfig()
  const { address, chain } = useConnection()
  const { profile } = useProfile(address)
  const { signMessageAsync } = useSignMessage()
  // Live presence: everyone else walking, and where you are sent to them
  const presence = useIslandPresence(address, signMessageAsync, chain?.id)
  // Treasure digging: today's spots, your digs, and the spot you're standing at
  const digging = useIslandDig(address, signMessageAsync, chain?.id)
  const [digNear, setDigNear] = useState(null)
  const [atTrader, setAtTrader] = useState(false)
  // Standing at the real estate office's counter
  const [atOffice, setAtOffice] = useState(false)
  // Standing at the Book of Hup's lectern, and whether the book is open
  const [atLore, setAtLore] = useState(false)
  const [book, setBook] = useState(false)
  // The magic mushroom patch you stand at (-1 for none)
  const [shroomNear, setShroomNear] = useState(-1)
  // Last week's treasure champion wears the crown
  const champion = digging.board?.champion ?? null
  const name = address ? profile?.username || profile?.name || 'You' : 'You'
  const [mode, setMode] = useState('walk')
  const [reset, setReset] = useState({ n: 0, to: null })
  // Island time: the visitor's own clock (auto), or held at day or night; remembered per browser
  const [timeSetting, setTimeSetting] = useState(readTimeSetting)
  // Whether it's dark on the island now: the floating glass controls turn their ink white
  const [night, setNight] = useState(() => isNightHour(islandHour(readTimeSetting())))
  // The camera trailing you on a string as you walk; remembered per browser
  const [autoCamera, setAutoCamera] = useState(() => {
    try {
      return window.localStorage.getItem(AUTO_CAMERA_KEY) !== 'off'
    } catch {
      return true
    }
  })
  const toggleAutoCamera = () => {
    const next = !autoCamera
    setAutoCamera(next)
    try {
      window.localStorage.setItem(AUTO_CAMERA_KEY, next ? 'on' : 'off')
    } catch {}
  }
  const [clockLabel, setClockLabel] = useState(() => clockFormat.format(new Date()))
  const [visible, setVisible] = useState(true)
  const inputRef = useRef({ keys: new Set(), jump: false })
  // Where DigHud puts its digs and jackpot pills: in the top row, beside the view bar
  const [hudSlot, setHudSlot] = useState(null)
  const dragRef = useRef({ dragging: false })
  const compassRef = useRef(null)
  const { world, refresh: refreshWorld } = useIslandWorld()
  const { inventory, refresh: refreshInventory } = useIslandInventory(address)
  const [plotHere, setPlotHere] = useState(null)
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(null)
  // The island market, open (`focus`: the island it was opened on, if any) or null
  const [market, setMarket] = useState(null)
  // The island owner card, open on { wallet, island } (tapped from a sign or the island pill) or null
  const [ownerCard, setOwnerCard] = useState(null)
  // The NFT in a showcase frame someone tapped, { collection, tokenId }, or null
  const [showcase, setShowcase] = useState(null)
  // A shared link straight to a mini island: /islands?island=12 lands you on it
  const [startPlot] = useState(() => (typeof window === 'undefined' ? null : findPlot(new URLSearchParams(window.location.search).get('island'))))

  // The clock on the time button, kept to the minute, and whether night has fallen
  useEffect(() => {
    const tick = window.setInterval(() => {
      setClockLabel(clockFormat.format(new Date()))
      setNight(isNightHour(islandHour(timeSetting)))
    }, 15000)
    return () => window.clearInterval(tick)
  }, [timeSetting])

  const cycleTime = () => {
    const next = TIME_SETTINGS[(TIME_SETTINGS.indexOf(timeSetting) + 1) % TIME_SETTINGS.length]
    setTimeSetting(next)
    setNight(isNightHour(islandHour(next)))
    try {
      window.localStorage.setItem(TIME_KEY, next)
    } catch {}
  }

  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  // A purchase an earlier visit paid for but never saw confirmed lands now
  useEffect(() => {
    confirmPendingIslandOrders()
      .then((landed) => {
        if (!landed) return
        toast('Your earlier island purchase came through', 'success')
        refreshWorld()
        refreshInventory()
      })
      .catch(() => {})
  }, [refreshWorld, refreshInventory])

  const sold = useMemo(() => new Map(world.plots.map((plot) => [plot.id, plot])), [world.plots])
  const openOwner = useCallback(
    (plotId) => {
      const held = sold.get(plotId)
      if (held) setOwnerCard({ wallet: held.owner, island: held.name ? `${held.name} · #${plotId}` : `Island #${plotId}` })
    },
    [sold],
  )

  const onPlot = useCallback((plot) => setPlotHere(plot), [])
  // A click or tap on the map puts the walker there; this drops back into walking
  const walkHere = useCallback(() => setMode('walk'), [])

  const buyPlot = async (plotId) => {
    try {
      const paidChain = config.chains.find((item) => item.id === chain?.id && !item.testnet) ? chain.id : lukso.id
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: paidChain, kind: 'plot', items: [String(plotId)], onStep: setBusy })
      if (!result) toast('Payment sent. Your island will be confirmed shortly.', 'info')
      else toast(`Island #${plotId} is yours! Press Decorate to make it your own.`, 'success')
      await Promise.all([refreshWorld(), refreshInventory()])
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const startEditing = (plotId) => {
    const held = sold.get(plotId)
    setDraft({ plot: plotId, objects: (held?.objects ?? []).map((object) => ({ ...object })), name: held?.name ?? '', sound: held?.sound ?? '', selected: null })
    setMode('edit')
  }

  const stopEditing = () => {
    setDraft(null)
    dragRef.current.dragging = false
    setMode('walk')
  }

  // `extra` carries what the item itself can't say: an NFT frame's `nft`
  const addObject = (item, extra = {}) => {
    setDraft((current) => {
      if (!current) return current
      // A free spot near the middle: try a few rings out from the centre
      const object = { item, x: 0, z: 0, rotation: 0, scale: 1, ...extra }
      const reach = reachFor(object)
      const footprint = footprintOf(item) ?? 1
      for (let ring = 0; ring < 5; ring++) {
        const spots = ring ? 6 * ring : 1
        const found = Array.from({ length: spots }, (_, i) => {
          const angle = (i / spots) * Math.PI * 2
          const r = Math.min(reach, ring * 1.1)
          return { x: Math.cos(angle) * r, z: Math.sin(angle) * r }
        }).find((spot) => current.objects.every((other) => Math.hypot(other.x - spot.x, other.z - spot.z) > footprint + 0.4))
        if (found) {
          Object.assign(object, found)
          break
        }
      }
      return { ...current, objects: [...current.objects, object], selected: current.objects.length }
    })
  }

  const savePlot = async () => {
    setBusy('Sign to save…')
    try {
      await saveLayout({ config, address, chainId: chain?.id, plot: draft.plot, objects: draft.objects, name: draft.name, sound: draft.sound })
      toast('Your island is saved', 'success')
      await Promise.all([refreshWorld(), refreshInventory()])
      stopEditing()
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  const editingPlot = draft ? findPlot(draft.plot) : null
  // Legendary finds still free to place: found, less what stands on your other islands and in this draft
  const treasures = useMemo(() => {
    const found = digging.me?.finds ?? {}
    const placed = new Map()
    const layouts = [...world.plots.filter((plot) => sameAddress(plot.owner, address) && plot.id !== draft?.plot).map((plot) => plot.objects), draft?.objects ?? []]
    for (const object of layouts.flat()) if (findTreasure(object.item)) placed.set(object.item, (placed.get(object.item) || 0) + 1)
    return TREASURE_KIT.filter((item) => found[item.id]).map((item) => ({ ...item, left: found[item.id] - (placed.get(item.id) || 0) }))
  }, [digging.me, world.plots, address, draft])
  const backToPier = () => setReset((current) => ({ n: current.n + 1, to: null }))
  // Go to someone: stand a step in front of them, facing them (or the nearest spot around them you
  // can stand or swim in)
  const goTo = (id) => {
    const target = presence.peopleRef.current.get(id)?.target
    if (!target) return
    let spot = null
    for (let i = 0; i < 8 && !spot; i++) {
      const angle = target.f + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 4)
      const x = target.x + Math.sin(angle) * 1.6
      const z = target.z + Math.cos(angle) * 1.6
      if (footingAt(x, z)) spot = { x, z, facing: angle + Math.PI }
    }
    spot ??= { x: target.x, z: target.z, facing: target.f }
    setDraft(null)
    setMode('walk')
    setReset((current) => ({ n: current.n + 1, to: spot }))
  }
  // Tapping another walker opens who they are; kept until the card has faded out
  const [picked, setPicked] = useState(null)
  // A plain function like goTo: the compiler keeps it stable, a manual memo over a ref it can't
  const pickPerson = (id) => {
    const person = presence.peopleRef.current.get(id)
    if (person) setPicked({ id, wallet: person.wallet })
  }
  // Coco's card, opened by tapping him; what he was doing when you tapped
  const [dogCard, setDogCard] = useState(null)
  const pickDog = () => setDogCard({ act: presence.dogRef.current.target?.a ?? null })
  // One of the island's regulars, opened by tapping them; what they were doing when you tapped
  const [localCard, setLocalCard] = useState(null)
  const pickLocal = (id) => setLocalCard({ id, act: presence.localsRef.current.get(id)?.target.a ?? null })
  // Why he couldn't do what you asked (too far, napping, out of treats…)
  const dogNote = presence.dogNote
  useEffect(() => {
    if (dogNote) toast(dogNote.text, 'info')
  }, [dogNote])
  // Filling her food bowl from her card: a treat pack, paid like an island
  const [dogBusy, setDogBusy] = useState(null)
  const [dogShopRead, setDogShopRead] = useState(0)
  const fedDog = (message) => {
    presence.dogFed()
    setDogShopRead((n) => n + 1)
    toast(message, 'success')
  }
  const buyTreats = async (pack) => {
    if (!address) return openConnect()
    try {
      const paidChain = config.chains.find((item) => item.id === chain?.id && !item.testnet) ? chain.id : lukso.id
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: paidChain, kind: 'treats', items: [pack], onStep: setDogBusy })
      if (!result) toast('Payment sent. Your treats will arrive shortly.', 'info')
      else fedDog('Thank you! Your treats are ready and Coco’s bowl is fuller.')
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setDogBusy(null)
    }
  }
  // Talkers whose speech bubbles you hid, for you only, until you leave the page
  const [muted, setMuted] = useState(() => new Set())
  const toggleMute = (id) =>
    setMuted((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const myShow = presence.shows.get('me')
  // A bite of mushroom: what it did, or why you couldn't eat
  const ate = presence.ate
  useEffect(() => {
    const effect = ate ? findMushroomEffect(ate.e) : null
    if (effect) toast(`${effect.emoji} ${effect.note}`, effect.kind === 'magic' ? 'success' : 'info')
  }, [ate])
  const shroomNote = presence.shroomNote
  useEffect(() => {
    if (shroomNote) toast(shroomNote.text, 'info')
  }, [shroomNote])
  // A tap on yourself opens the emote wheel
  const [wheel, setWheel] = useState(false)
  // The walk camera is zoomed off its usual distance: the menu's Reset zoom row is enabled
  const [zoomed, setZoomed] = useState(false)
  const [lookOpen, setLookOpen] = useState(false)
  // DigHud's How to play, opened from the ⋯ menu
  const digHud = useRef(null)
  const talkNeeds = !address ? 'connect' : presence.me && !presence.me.wallet ? 'name' : null
  const unlockTalk = () => {
    if (talkNeeds === 'connect') openConnect()
    else if (talkNeeds === 'name') presence.showName().catch((error) => !declined(error) && toast(islandError(error), 'error'))
  }
  const hereCount = presence.roster.length + 1
  // You: picked from your presence id (your name until it comes), as the girl or boy you chose,
  // or the one your id picks until you do
  const mySeed = presence.me?.wallet ?? presence.me?.id
  const myGender = presence.gender ?? defaultGender(mySeed ?? name)
  // Until the island says who you are, your figure would be someone else's (picked from your name)
  // and change in front of you, so it waits, a few seconds at most if the island can't be reached
  const [waitedForMe, setWaitedForMe] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setWaitedForMe(true), ME_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const meKnown = Boolean(presence.me) || waitedForMe
  // My island: walk straight onto your own; with several, each tap goes on to the next
  const goHome = () => {
    const mine = inventory.plots.map((held) => held.id)
    if (!mine.length) return
    const next = mine[(mine.indexOf(plotHere) + 1) % mine.length]
    setDraft(null)
    setMode('walk')
    setReset((current) => ({ n: current.n + 1, to: findPlot(next) }))
  }
  // Walk to an island (from the market's Visit)
  const visitPlot = (plotId) => {
    setDraft(null)
    setMode('walk')
    setReset((current) => ({ n: current.n + 1, to: findPlot(plotId) }))
  }
  const plotNames = useMemo(() => new Map(world.plots.filter((plot) => plot.name).map((plot) => [plot.id, plot.name])), [world.plots])
  const here = mode === 'walk' && plotHere ? sold.get(plotHere) : null
  // Owners' sounds by island (while decorating, your draft's sound stands in for your saved one)
  const sounds = useMemo(() => {
    const map = new Map(world.plots.filter((plot) => plot.sound).map((plot) => [plot.id, plot.sound]))
    if (draft) {
      if (draft.sound) map.set(draft.plot, draft.sound)
      else map.delete(draft.plot)
    }
    return map
  }, [world.plots, draft])
  const [earshot, setEarshot] = useState({ url: null, level: 0, plot: null })
  // Islands whose sound you paused by tapping their speaker (for you only, until you leave the page)
  const [paused, setPaused] = useState(() => new Set())
  const hushed = earshot.plot != null && paused.has(earshot.plot)
  const sound = useIslandSound(hushed ? null : earshot.url, hushed ? 0 : earshot.level)
  const openMobileMenu = useSidebarStore((state) => state.openMobileMenu)
  const tapSpeaker = (plotId) => {
    // With island sound switched off, a tap turns it on and plays this island
    if (!sound.on) {
      sound.toggle()
      setPaused((current) => {
        const next = new Set(current)
        next.delete(plotId)
        return next
      })
      return
    }
    setPaused((current) => {
      const next = new Set(current)
      if (next.has(plotId)) next.delete(plotId)
      else next.add(plotId)
      return next
    })
  }

  const switchToWalk = mode === 'map' || Boolean(draft)
  const switchLabel = switchToWalk ? 'Walk' : 'Map'
  const SwitchIcon = switchToWalk ? PersonSimpleWalkIcon : MapTrifoldIcon
  const switchView = () => {
    if (draft) {
      stopEditing()
      return
    }
    setDraft(null)
    setMode(mode === 'map' ? 'walk' : 'map')
  }

  return (
    <div className={clsx(styles.world, night && styles['world--night'])}>
      <Canvas
        className={styles.world__canvas}
        shadows={{ type: THREE.PCFSoftShadowMap }}
        dpr={[1, 1.5]}
        camera={{ position: [72, 165, 190], fov: 62, near: 0.1, far: 2600 }}
        frameloop={visible ? 'always' : 'never'}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.NoToneMapping }}
        onCreated={({ gl }) => gl.domElement.setAttribute('aria-label', 'Hup Island')}
      >
        <DayNight mode={mode} setting={timeSetting} />
        {/* The lamps', campfires' and crystals' light: a fixed few, on the ones nearest the camera */}
        <GlowLights />
        <Scenery />
        {/* The season or holiday the admin scheduled: its weather, snow, tint and set pieces */}
        <SeasonScene />
        <Plots sold={sold} wallet={address} editing={draft?.plot ?? null} sounds={sounds} playing={sound.live && !hushed && earshot.level > 0 ? earshot.plot : null} paused={paused} onSpeaker={tapSpeaker} onOwner={mode === 'walk' && !draft ? openOwner : undefined} onShowcase={mode === 'walk' && !draft ? setShowcase : undefined} />
        {draft && editingPlot && <PlotEditor plot={editingPlot} draft={draft} onChange={setDraft} dragRef={dragRef} />}
        <PlotWatch onPlot={onPlot} />
        <SoundWatch sounds={sounds} onSound={setEarshot} />
        <Walker mode={mode} reset={reset} inputRef={inputRef} peopleRef={presence.peopleRef} localsRef={presence.localsRef} active={visible && !draft} name={name} seed={mySeed} gender={myGender} style={presence.style} adult={presence.adult} away={presence.away} crown={Boolean(champion) && sameAddress(champion, address)} onMove={presence.move} focus={editingPlot} dragRef={dragRef} start={startPlot} onTravel={walkHere} emote={myShow?.emote ?? null} says={myShow?.says ?? null} effect={myShow?.effect ?? null} onPick={mode === 'walk' && !draft ? () => setWheel(true) : null} hidden={!meKnown} onZoomed={setZoomed} autoCamera={autoCamera} />
        <People roster={presence.roster} peopleRef={presence.peopleRef} adult={presence.adult} champion={champion} shows={presence.shows} muted={muted} onPick={mode === 'walk' && !draft ? pickPerson : null} />
        {presence.dogHere && <IslandDog dogRef={presence.dogRef} peopleRef={presence.peopleRef} me={presence.me} show={presence.shows.get(DOG_ID)} mode={mode} onPick={mode === 'walk' && !draft ? pickDog : null} />}
        <Locals ids={presence.locals} localsRef={presence.localsRef} shows={presence.shows} muted={muted} onPick={mode === 'walk' && !draft ? pickLocal : null} />
        {mode === 'map' && <PirateMapPin />}
        <DigSpots spots={digging.spots} privateSpots={digging.me?.privateSpots} chest={digging.me?.chest} jackpot={digging.season?.chest} />
        <DigWatch spots={digging.spots} privateSpots={digging.me?.privateSpots} chest={digging.me?.chest} jackpot={digging.season?.chest} onNear={setDigNear} onTrader={setAtTrader} />
        <RealEstateOffice />
        <OfficeWatch onOffice={setAtOffice} />
        <HupLore onRead={mode === 'walk' && !draft ? () => setBook(true) : null} />
        <LoreWatch onNear={setAtLore} />
        <MushroomWatch onNear={setShroomNear} />
        <CompassWatch dialRef={compassRef} />
      </Canvas>

      {/* The top row: the view switch, then your digs and the jackpot (DigHud portals them into the
          slot), then who is here, wrapping onto a second row only when the screen runs out */}
      <div className={styles.world__top}>
        <div className={styles.world__bar}>
          {/* The app header and sidebar rail stay off the island, so the menu (the sidebar as a drawer) opens here */}
          <button type="button" className={styles.world__icon} onClick={openMobileMenu} aria-label="Open menu" title="Menu" data-mobile-menu-trigger>
            <ListIcon size={16} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.world__switch}
            onClick={switchView}
            aria-label={`Switch to ${switchLabel === 'Map' ? 'map view' : 'walk mode'}`}
            title={`Switch to ${switchLabel}`}
          >
            <span className={clsx(styles['world__switch-art'], !switchToWalk && styles['world__switch-art--map'])} aria-hidden="true">
              <SwitchIcon size={20} weight="fill" />
            </span>
          </button>
          {/* Everything used now and then in one menu, so the bar stays short at every width */}
          <NativePopover
            placement="bottom-start"
            className={styles['menu-panel']}
            trigger={
              <button type="button" className={styles.world__icon} aria-label="More" title="More">
                <DotsThreeIcon size={18} weight="bold" aria-hidden="true" />
              </button>
            }
          >
            {({ close }) => (
              <div className={styles.menu}>
                {inventory.plots.length > 0 && (
                  <button type="button" className={styles.menu__row} onClick={() => { goHome(); close() }}>
                    <HouseLineIcon size={16} weight="bold" aria-hidden="true" />
                    {inventory.plots.length > 1 ? 'Next of my islands' : 'My island'}
                  </button>
                )}
                <button type="button" className={styles.menu__row} onClick={() => { setMarket({ focus: null }); close() }}>
                  <StorefrontIcon size={16} weight="bold" aria-hidden="true" />
                  Real estate
                </button>
                <button type="button" className={styles.menu__row} onClick={() => { backToPier(); close() }}>
                  <ArrowCounterClockwiseIcon size={16} weight="bold" aria-hidden="true" />
                  Back to the pier
                </button>
                {mode === 'walk' && (
                  <button type="button" className={styles.menu__row} onClick={() => { inputRef.current.resetZoom = true; close() }} disabled={!zoomed}>
                    <MagnifyingGlassMinusIcon size={16} weight="bold" aria-hidden="true" />
                    Reset zoom
                  </button>
                )}
                {mode === 'walk' && (
                  <button type="button" className={styles.menu__row} onClick={toggleAutoCamera} aria-pressed={autoCamera}>
                    <CameraRotateIcon size={16} weight="bold" aria-hidden="true" />
                    {autoCamera ? 'Auto camera on' : 'Auto camera off'}
                  </button>
                )}
                <button type="button" className={styles.menu__row} onClick={sound.toggle} aria-pressed={sound.on}>
                  <sound.Icon size={16} weight="bold" aria-hidden="true" />
                  {sound.on ? 'Sound on' : 'Sound off'}
                </button>
                <button type="button" className={styles.menu__row} onClick={cycleTime}>
                  {timeSetting === 'day' ? <SunIcon size={16} weight="bold" aria-hidden="true" /> : timeSetting === 'night' ? <MoonIcon size={16} weight="bold" aria-hidden="true" /> : <ClockIcon size={16} weight="bold" aria-hidden="true" />}
                  Island time: {timeSetting === 'auto' ? `${clockLabel} (yours)` : TIME_LABEL[timeSetting]}
                </button>
                <button type="button" className={styles.menu__row} onClick={() => { digHud.current?.howTo(); close() }}>
                  <QuestionIcon size={16} weight="bold" aria-hidden="true" />
                  How to play
                </button>
                <p className={styles.menu__note}>WASD or arrows to walk or swim · Shift to run · Space to jump · Enter to talk · H for a heart and the other keys on your emote wheel · drag to look around (with Auto camera on, the view also turns to follow you) · scroll or + and − to zoom, 0 to reset</p>
              </div>
            )}
          </NativePopover>
        </div>
        <div ref={setHudSlot} className={styles.world__hud} />
        {/* Live presence: how many are here, and a one-time sign-in so others see your name */}
        {presence.online && (
          <div className={styles.world__people} aria-label={`${hereCount} on the island`}>
            {/* The full line on wide screens; just the count on compact ones, beside the digs row.
                A tap opens who is here, Walk as and the I'm away switch */}
            <IslandRoster roster={presence.roster} wallet={address} away={presence.away} onAway={presence.setAway} onGo={goTo} className={styles.world__count}>
              <span className={styles['world__people-long']}>
                {presence.roster.length ? `${hereCount} on the island` : 'Just you here'}
              </span>
              <span className={styles['world__people-short']} aria-hidden="true">
                👥 {hereCount}
              </span>
            </IslandRoster>
            {address && presence.me && !presence.me.wallet && (
              <button type="button" className={styles.world__name} onClick={() => presence.showName().catch((error) => !declined(error) && toast(islandError(error), 'error'))} title="Show my name to others">
                <span className={styles['world__people-long']}>Show my name</span>
                <span className={styles['world__people-short']}>Name</span>
              </button>
            )}
          </div>
        )}
        {/* Last in the row, pushed to its right end: which way is north, turning with the view */}
        <Compass dialRef={compassRef} />
      </div>

      {mode === 'walk' && plotHere && (
        <PlotPanel
          plotId={plotHere}
          held={here}
          mine={Boolean(here) && sameAddress(here.owner, address)}
          wallet={address}
          busy={busy}
          onBuy={() => buyPlot(plotHere)}
          onConnect={() => openConnect()}
          onDecorate={() => startEditing(plotHere)}
          onMarket={() => setMarket({ focus: plotHere })}
          onOwner={() => openOwner(plotHere)}
        />
      )}

      {draft && (
        <PlotEditorPanel draft={draft} treasures={treasures} wallet={address} busy={busy} onAdd={addObject} onChange={setDraft} onSave={savePlot} onCancel={stopEditing} />
      )}

      <DigHud ref={digHud} digging={digging} near={digNear} atTrader={atTrader} active={mode === 'walk' && !draft} statusSlot={hudSlot} />
      {/* At the real estate office, unless there's a spot to dig right there */}
      {mode === 'walk' && !draft && atOffice && digNear === null && !market && <OfficeButton onOpen={() => setMarket({ focus: null })} />}
      {/* At the Book of Hup's lectern, unless there's a spot to dig right there */}
      {mode === 'walk' && !draft && atLore && !atOffice && digNear === null && !book && <LoreButton onOpen={() => setBook(true)} />}
      {/* At a mushroom patch (unless there's a spot to dig right there), and while one you ate lasts */}
      {mode === 'walk' && !draft && presence.online && !atOffice && digNear === null && (
        <MushroomHud near={shroomNear} effect={myShow?.effect ?? null} bare={presence.bare} onEat={presence.eatMushroom} />
      )}


      {mode === 'map' && <p className={styles.world__help}>Tap anywhere to go there · drag to turn · scroll to zoom</p>}

      {mode === 'walk' && (
        <>
          <div className={styles.pad} role="group" aria-label="Movement">
            {PAD.map((key) => (
              <HoldKey key={key.code} code={key.code} label={key.label} inputRef={inputRef} className={clsx(styles.pad__key, styles[`pad__key--${key.area}`])}>
                <key.Icon size={18} weight="fill" aria-hidden="true" />
              </HoldKey>
            ))}
          </div>
          <div className={styles.actions} role="group" aria-label="Actions">
            <HoldKey code="ShiftLeft" label="Run" inputRef={inputRef} className={styles.actions__key}>
              <PersonSimpleRunIcon size={20} weight="bold" aria-hidden="true" />
            </HoldKey>
            <HoldKey code="Space" label="Jump" inputRef={inputRef} className={styles.actions__key}>
              <ArrowFatUpIcon size={20} weight="bold" aria-hidden="true" />
            </HoldKey>
          </div>
          {presence.online && !draft && <IslandTalk canTalk={!talkNeeds && Boolean(presence.me?.wallet)} needs={talkNeeds} onSay={presence.say} onUnlock={unlockTalk} lines={presence.lines} muted={muted} />}
        </>
      )}

      <EmoteWheel open={wheel} onEmote={presence.emote} onCustomize={() => setLookOpen(true)} away={presence.away} onAway={presence.online ? presence.setAway : null} hotkeys={mode === 'walk' && !draft} onExited={() => setWheel(false)} />
      <LookEditor open={lookOpen} seed={mySeed ?? name} gender={myGender} onGender={presence.setGender} style={presence.style} adult={presence.adult} onAdult={presence.setAdult} onStyle={presence.setStyle} onExited={() => setLookOpen(false)} />

      {book && <LoreBook open onExited={() => setBook(false)} />}

      {/* Mounted while open, so each opening starts on the right tab with empty fields */}
      {market && (
        <IslandMarket
          open
          focus={market.focus}
          address={address}
          config={config}
          chainId={chain?.id}
          myPlots={inventory.plots}
          names={plotNames}
          onChanged={() => Promise.all([refreshWorld(), refreshInventory()])}
          onVisit={visitPlot}
          onConnect={() => openConnect()}
          onExited={() => setMarket(null)}
        />
      )}

      <DogCard open={Boolean(dogCard)} act={dogCard?.act ?? null} you={presence.dogYou} diary={presence.diary} bowl={presence.bowl} signedIn={Boolean(presence.me?.wallet)} busy={dogBusy} refresh={dogShopRead} onAction={presence.dogAction} onBuy={buyTreats} onExited={() => setDogCard(null)} />

      <LocalCard
        local={localCard}
        you={localCard ? (presence.localsYou.get(localCard.id) ?? null) : null}
        signedIn={Boolean(presence.me?.wallet)}
        muted={Boolean(localCard && muted.has(localCard.id))}
        onWave={() => presence.emote('wave')}
        onMute={toggleMute}
        onExited={() => setLocalCard(null)}
      />

      <OwnerCard owner={ownerCard} onTipped={() => presence.emote('cheer')} onExited={() => setOwnerCard(null)} />

      {/* The beach billboard's card, opened by tapping the billboard (AdBoard) */}
      <IslandAds />

      <IslanderCard
        person={picked}
        here={Boolean(picked && presence.roster.some((person) => person.id === picked.id))}
        away={Boolean(picked && presence.roster.find((person) => person.id === picked.id)?.away)}
        muted={Boolean(picked && muted.has(picked.id))}
        onGo={goTo}
        onWave={() => presence.emote('wave')}
        onTipped={() => presence.emote('cheer')}
        onMute={toggleMute}
        onExited={() => setPicked(null)}
      />

      {/* An NFT on show in an island's frame, tapped: the token's own card (mounted while open) */}
      {showcase && <NftDetailModal chainId={SHOWCASE_CHAIN_ID} collection={showcase.collection} tokenId={showcase.tokenId} isLsp8 onClose={() => setShowcase(null)} />}
    </div>
  )
}
