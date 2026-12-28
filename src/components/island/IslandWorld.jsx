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
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { useConfig, useConnection, useSignMessage } from 'wagmi'
import { ArrowFatUpIcon, BackpackIcon, CalendarDotsIcon, CameraRotateIcon, CaretDownIcon, CaretLeftIcon, CaretRightIcon, CaretUpIcon, ClockIcon, CornersInIcon, DeviceRotateIcon, GearSixIcon, GlobeHemisphereWestIcon, HammerIcon, IslandIcon, ListIcon, MapTrifoldIcon, MoonIcon, PersonSimpleRunIcon, PersonSimpleWalkIcon, MagnifyingGlassMinusIcon, PawPrintIcon, QuestionIcon, StorefrontIcon, SunIcon, TShirtIcon, VoicemailIcon } from '@phosphor-icons/react'
import { findPlot } from '@/config/islandPlots'
import { TREASURE_KIT, findTreasure } from '@/config/islandDig'
import { SHOWCASE_CHAIN_ID } from '@/config/islandShowcase'
import { sameAddress } from '@/lib/address'
import { openConnect } from '@/lib/connectDialog'
import { canPlayLandscape, enterLandscapePlay, exitLandscapePlay } from '@/lib/orientation'
import { buyIsland, confirmPendingIslandOrders, declined, islandError, saveLayout } from '@/lib/islandClient'
import { footprintOf } from '@/lib/islandLayout'
import NftDetailModal from '@/components/NftDetailModal'
import { useIslandInventory, useIslandWorld } from '@/hooks/useHupIsland'
import { useProfile } from '@/hooks/useProfile'
import { isDefaultPfp } from '@/lib/pfp'
import { toast } from '@/components/NextToast'
import NativePopover from '@/components/ui/NativePopover'
import { HudDock, HudDockItem, HudIconButton } from '@/components/game-hud/GameHud'
import { useSidebarStore } from '@/stores/useSidebarStore'
import PlotEditor, { reachFor } from './PlotEditor'
import { PlotEditorPanel, PlotPanel } from './PlotPanels'
import Plots, { PlotWatch, SoundWatch } from './Plots'
import Scenery from './Scenery'
import Swimmers from './FloatingBathers'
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
import AnsweringMachine from './AnsweringMachine'
import OwnerCard from './OwnerCard'
import { PirateMapPin } from './PirateShip'
import Locals from './Locals'
import LocalCard from './LocalCard'
import Pets from './Pets'
import PetCard from './PetCard'
import MyPets from './MyPets'
import { PetShop, PetShopButton, PetShopWatch } from './PetShop'
import PetShopPanel from './PetShopPanel'
import IslandTalk from './IslandTalk'
import IslandMarket from './IslandMarket'
import EmoteWheel from './EmoteWheel'
import LookEditor from './LookEditor'
import usePayChain from './usePayChain'
import { PET_SHOP, PET_SHOP_COUNTER, PORTAL_ARRIVAL, footingAt, setOpenDocks, setOpenSandbars } from './terrain'
import WorldPortal from './WorldPortal'
import PortalDestinations, { PortalButton } from './PortalDestinations'
import { hasPerk } from '@/config/islandLevels'
import useIslandDig from './useIslandDig'
import DigSpots, { DigWatch } from './DigSpots'
import DigHud from './DigHud'
import FishHud from './FishHud'
import { FishLine, FishWatch } from './Fishing'
import useIslandFish from './useIslandFish'
import IslandHud from './IslandHud'
import IslandEvents from './IslandEvents'
import EventBeacons from './EventBeacons'
import useIslandEvents from './useIslandEvents'
import TvPanel from './TvPanel'
import { MinimapWatch } from './IslandMinimap'
import { NeedsWatch } from './IslandNeeds'
import { OfficeButton, OfficeWatch, RealEstateOffice } from './RealEstateOffice'
import { BoatButton, DockBoat } from './Rowboat'
import CoveHearts from './CoveHearts'
import { onSunk, restore } from './coveDanger'
import Shipwright, { ShipwrightButton, ShipwrightWatch } from './Shipwright'
import ClubDeck, { ClubDeckWatch, useBecameDj } from './ClubDeck'
import ClubBar, { ClubBarButton, ClubBarWatch, ClubKissButton, ClubKissWatch } from './ClubBar'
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

export default function IslandWorld() {
  const config = useConfig()
  const { address, chain } = useConnection()
  const { chain: payChain } = usePayChain()
  const { profile } = useProfile(address)
  const { signMessageAsync } = useSignMessage()
  // Live presence: everyone else walking, and where you are sent to them
  const presence = useIslandPresence(address, signMessageAsync, chain?.id)
  // Treasure digging: today's spots, your digs, and the spot you're standing at
  const digging = useIslandDig(address, signMessageAsync, chain?.id)
  const [digNear, setDigNear] = useState(null)
  const [atTrader, setAtTrader] = useState(false)
  // Fishing: your rod, casts and catch, the spot you stand at on foot, and the line out (for the scene)
  const fishing = useIslandFish(address, digging.signIn, { board: true })
  const [fishFoot, setFishFoot] = useState(null)
  const [fishCast, setFishCast] = useState(null)
  // Standing by drinkable water or under a palm ('water', 'palm' or null), for food and water
  const [needNear, setNeedNear] = useState(null)
  // Standing at the real estate office's counter
  const [atOffice, setAtOffice] = useState(false)
  const [atPortal, setAtPortal] = useState(false)
  const [portalOpen, setPortalOpen] = useState(false)
  // Standing at Penny's pet shop counter; her shop open (on a breed, when a puppy was tapped)
  const [atPetShop, setAtPetShop] = useState(false)
  const [petShop, setPetShop] = useState(null)
  // Within reach of Sam at the boatyard
  const [atYard, setAtYard] = useState(false)
  // At the club's DJ booth ('booth'), elsewhere in the club ('club') or away (null)
  const [clubWhere, setClubWhere] = useState(null)
  // By the tied-up rowboat, or rowing within reach of land or out at sea (the Walker says)
  const [boatState, setBoatState] = useState(null)
  // Standing at the Book of Hup's lectern, and whether the book is open
  const [atLore, setAtLore] = useState(false)
  const [book, setBook] = useState(false)
  // The magic mushroom patch you stand at (-1 for none)
  const [shroomNear, setShroomNear] = useState(-1)
  // The all-time treasure board's #1 wears the crown
  const champion = digging.board?.champion ?? null
  const name = address ? profile?.username || profile?.name || 'You' : 'You'
  const [mode, setMode] = useState('walk')
  const [overview, setOverview] = useState(false)
  const [reset, setReset] = useState({ n: 0, to: null })
  // Island time: the visitor's own clock (auto), or held at day or night; remembered per browser
  const [timeSetting, setTimeSetting] = useState(readTimeSetting)
  // Play in landscape: fullscreen turned sideways, offered only where the browser can do both
  // (Android; iOS can't). The island only renders in the browser, so this can read it right away
  const [landscapeAvailable] = useState(canPlayLandscape)
  const [landscape, setLandscape] = useState(false)
  useEffect(() => {
    if (!landscapeAvailable) return
    // The system back gesture can end fullscreen too, so follow the document, not the button
    const follow = () => setLandscape(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', follow)
    return () => {
      document.removeEventListener('fullscreenchange', follow)
      // Leaving the island drops fullscreen, and the app's own orientation choice comes back
      exitLandscapePlay()
    }
  }, [landscapeAvailable])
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
  const inputRef = useRef({ keys: new Set(), jump: false, boat: false })
  const pressBoat = useCallback(() => {
    inputRef.current.boat = true
  }, [])
  const dragRef = useRef({ dragging: false })
  // Pixels of the canvas the decorating panel covers at the bottom (phones), for the edit camera
  const editCoverRef = useRef(0)
  const setEditCover = useCallback((pixels) => {
    editCoverRef.current = pixels
  }, [])
  // The HUD's minimap, moved each frame by MinimapWatch
  const mapRef = useRef(null)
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
  // Islands at the dock's level: their docks can be walked on (and fished from)
  useEffect(() => {
    setOpenDocks(world.plots.filter((plot) => hasPerk(plot.level, 'dock')).map((plot) => plot.id))
    // and at the treasure level, their sandbars
    setOpenSandbars(world.plots.filter((plot) => hasPerk(plot.level, 'treasure')).map((plot) => plot.id))
  }, [world.plots])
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
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'plot', items: [String(plotId)], onStep: setBusy })
      if (!result) toast('Payment sent. Your island will be confirmed shortly.', 'info')
      else toast(`Island #${plotId} is yours! Press Decorate to make it your own.`, 'success')
      await Promise.all([refreshWorld(), refreshInventory()])
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBusy(null)
    }
  }

  // The next level for the island being decorated: paid, then the world reloads with its new perk
  const [upgrading, setUpgrading] = useState(null)

  // Island TVs: the one open (its island), and a TV being paid for
  const [tvPlot, setTvPlot] = useState(null)
  const [tvBuying, setTvBuying] = useState(null)
  const buyTv = async (plotId) => {
    if (!address) {
      openConnect()
      return false
    }
    try {
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'tv', items: [String(plotId)], onStep: setTvBuying })
      if (!result) toast('Payment sent. Your TV will arrive shortly.', 'info')
      else toast('Your TV is on the island! Paste a YouTube link to start it.', 'success')
      await refreshWorld()
      return Boolean(result)
    } catch (error) {
      if (!declined(error)) toast(islandError(error), 'error')
      return false
    } finally {
      setTvBuying(null)
    }
  }
  const upgradePlot = async (plotId) => {
    try {
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'level', items: [String(plotId)], onStep: setUpgrading })
      if (!result) toast('Payment sent. Your upgrade will land shortly.', 'info')
      else toast(`Island #${plotId} leveled up!`, 'success')
      await refreshWorld()
    } catch (error) {
      if (!declined(error)) toast(islandError(error), 'error')
    } finally {
      setUpgrading(null)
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
  // Run off Skull Cove by its pirates (your last heart gone): you wash up by the pier, hearts back
  useEffect(
    () =>
      onSunk(() => {
        setReset((current) => ({ n: current.n + 1, to: null }))
        restore()
        toast('The pirates ran you off Skull Cove. You washed up by the pier.', 'info')
      }),
    [],
  )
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
  // One of the island's regulars, opened by tapping them; what they were doing when you tapped
  const [localCard, setLocalCard] = useState(null)
  const pickLocal = (id) => setLocalCard({ id, act: presence.localsRef.current.get(id)?.target.a ?? null })
  // Someone's pet, opened by tapping it or from My pets; what it was doing when you tapped
  const [petCard, setPetCard] = useState(null)
  const pickPet = (id) => {
    const pet = presence.petsRef.current.get(id)
    setPetCard({ id, act: pet?.target?.a ?? null, info: pet?.info ?? presence.myPets.list.find((one) => one.id === id) ?? null })
    presence.petLook(id)
  }
  const [myPetsOpen, setMyPetsOpen] = useState(false)
  // Why a pet couldn't do what you asked (not yours, no home yet, too many out…)
  const petNote = presence.petNote
  useEffect(() => {
    if (petNote) toast(petNote.text, 'info')
  }, [petNote])
  // A walk to Penny's counter, facing her shop
  const goPetShop = () => {
    setDraft(null)
    setMode('walk')
    setReset((current) => ({ n: current.n + 1, to: { x: PET_SHOP_COUNTER.x, z: PET_SHOP_COUNTER.z, facing: PET_SHOP.facing + Math.PI } }))
  }
  // The club's decks: the server's word on why you can't take or play them, or that it's your turn;
  // and when they become yours, a walk straight to the booth
  const deckNote = presence.deckNote
  useEffect(() => {
    if (deckNote) toast(deckNote.text, 'info')
  }, [deckNote])
  const toBooth = useCallback((spot) => setReset((current) => ({ n: current.n + 1, to: spot })), [])
  useBecameDj(presence.me?.id ?? null, toBooth)
  // The club's bar: a drink paid like a Closet item gives you its special dance for a while
  const [atBar, setAtBar] = useState(false)
  // Which of the club's own you stand right by (to kiss, with a drink running), if any
  const [kissNear, setKissNear] = useState(null)
  const kissing = useRef(0)
  const kissLocal = (id) => {
    if (Date.now() - kissing.current < 8000) return toast('Give it a moment…', 'info')
    kissing.current = Date.now()
    presence.kiss(id)
  }
  const [barOpen, setBarOpen] = useState(false)
  // Your answering machine's panel, and the server's word on a message you left someone
  const [machineOpen, setMachineOpen] = useState(false)
  const machineNote = presence.machineNote
  useEffect(() => {
    if (machineNote) toast(machineNote.text, 'info')
  }, [machineNote])
  const myWallet = presence.me?.wallet ?? null
  const [barBusy, setBarBusy] = useState(null)
  const buyDrink = async (id) => {
    if (!address) return openConnect()
    try {
      const result = await buyIsland({ config, address, walletChainId: chain?.id, chainId: payChain.id, kind: 'drink', items: [id], onStep: (step) => setBarBusy({ id, step }) })
      if (!result) toast('Payment sent. Your drink will be ready shortly.', 'info')
      else {
        presence.drank()
        setBarOpen(false)
        toast('Cheers! Stand still on the floor and the music does the rest.', 'success')
      }
    } catch (error) {
      toast(declined(error) ? 'You declined in the wallet' : islandError(error), 'error')
    } finally {
      setBarBusy(null)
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
  // The look panel, open at its basics ('look') or scrolled to the Closet ('wardrobe'); false when shut
  const [lookOpen, setLookOpen] = useState(false)
  // DigHud's dialogs (How to play, Treasure, the leaderboard), opened from the HUD
  const digHud = useRef(null)
  const fishHud = useRef(null)
  // Island events: what's on and coming up, the list open (on an event, from a LIVE sign) or shut
  const events = useIslandEvents(address, digging.signIn)
  const [eventsOpen, setEventsOpen] = useState(null)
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

  // The Treasure dialog on a tab, signing in first if need be
  const openTreasure = (tab) => {
    if (!address) return openConnect()
    if (digging.signedIn) return digHud.current?.open(tab)
    digging
      .signIn()
      .then(() => digHud.current?.open(tab))
      .catch((error) => !declined(error) && toast(islandError(error), 'error'))
  }
  // The Tackle box on a tab, signing in first if need be
  const openTackle = (tab) => {
    if (!address) return openConnect()
    if (digging.signedIn) return fishHud.current?.open(tab)
    digging
      .signIn()
      .then(() => fishHud.current?.open(tab))
      .catch((error) => !declined(error) && toast(islandError(error), 'error'))
  }
  // Build: decorate the island you stand on if it's yours, else go to yours, else find one to buy
  const build = () => {
    if (!address) return openConnect()
    if (plotHere && here && sameAddress(here.owner, address)) return startEditing(plotHere)
    if (inventory.plots.length) {
      goHome()
      toast('Here’s your island. Tap Build again to decorate it.', 'info')
      return
    }
    setMarket({ focus: null })
  }
  const travel = (destination) => {
    if (destination === null) return backToPier()
    if (destination !== 'portal') return visitPlot(destination)
    setMode('walk')
    inputRef.current.resetZoom = true
    setReset((current) => ({ n: current.n + 1, to: PORTAL_ARRIVAL }))
  }
  const openPortal = mode === 'walk' && !draft ? () => setPortalOpen(true) : null
  // Where you are, for the HUD's place picker
  const heldHere = plotHere ? sold.get(plotHere) : null
  // (the island on top, its name or who it belongs to under it)
  const place = plotHere
    ? {
        label: `Island #${plotHere}`,
        sub: plotNames.get(plotHere) ?? (heldHere ? (sameAddress(heldHere.owner, address) ? 'Your island' : 'Owned') : 'For sale'),
      }
    : { label: 'Hup Island', sub: 'Main island' }
  const picture = profile?.profileImage && !isDefaultPfp(profile.profileImage) ? profile.profileImage : null

  const switchToWalk = mode === 'map' || Boolean(draft)
  const switchLabel = switchToWalk ? 'Walk' : 'Map'
  const SwitchIcon = switchToWalk ? PersonSimpleWalkIcon : MapTrifoldIcon
  const switchView = () => {
    if (draft) {
      stopEditing()
      return
    }
    setDraft(null)
    setOverview(false)
    setMode(mode === 'map' ? 'walk' : 'map')
  }

  return (
    <div className={clsx(styles.world, night && styles['world--night'])}>
      <Canvas
        className={styles.world__canvas}
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={[1, 1.5]}
        camera={{ position: [72, 165, 190], fov: 62, near: 0.1, far: 2600 }}
        frameloop={visible ? 'always' : 'never'}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.NoToneMapping }}
        onCreated={({ gl }) => gl.domElement.setAttribute('aria-label', 'Hup Island')}
      >
        <DayNight mode={mode} setting={timeSetting} />
        {/* The lamps', campfires' and crystals' light: a fixed few, on the ones nearest the camera */}
        <GlowLights />
        <Scenery spots={digging.spots} chest={digging.me?.chest} jackpot={digging.season?.chest} />
        <Swimmers adult={presence.adult} />
        {/* The season or holiday the admin scheduled: its weather, snow, tint and set pieces */}
        <SeasonScene />
        <Plots sold={sold} editing={draft?.plot ?? null} sounds={sounds} playing={sound.live && !hushed && earshot.level > 0 ? earshot.plot : null} paused={paused} onSpeaker={tapSpeaker} onTv={mode === 'walk' && !draft ? setTvPlot : undefined} onOwner={mode === 'walk' && !draft ? openOwner : undefined} onShowcase={mode === 'walk' && !draft ? setShowcase : undefined} />
        {draft && editingPlot && <PlotEditor plot={editingPlot} draft={draft} onChange={setDraft} dragRef={dragRef} />}
        <PlotWatch onPlot={onPlot} />
        <SoundWatch sounds={sounds} onSound={setEarshot} />
        <Walker mode={mode} overview={overview} reset={reset} inputRef={inputRef} peopleRef={presence.peopleRef} localsRef={presence.localsRef} active={visible && !draft} name={name} seed={mySeed} gender={myGender} style={presence.style} adult={presence.adult} away={presence.away} crown={Boolean(champion) && sameAddress(champion, address)} onMove={presence.move} focus={editingPlot} dragRef={dragRef} coverRef={editCoverRef} start={startPlot} onTravel={walkHere} emote={myShow?.emote ?? null} says={myShow?.says ?? null} effect={myShow?.effect ?? null} drink={myShow?.drink ?? null} onPick={mode === 'walk' && !draft ? () => setWheel(true) : null} hidden={!meKnown} onZoomed={setZoomed} autoCamera={autoCamera} tired={Boolean(digging.me?.thirsty)} onBoat={setBoatState} />
        <People roster={presence.roster} peopleRef={presence.peopleRef} adult={presence.adult} champion={champion} shows={presence.shows} muted={muted} onPick={mode === 'walk' && !draft ? pickPerson : null} />
        <Pets pets={presence.pets} petsRef={presence.petsRef} peopleRef={presence.peopleRef} me={presence.me} shows={presence.shows} muted={muted} mode={mode} onPick={mode === 'walk' && !draft ? pickPet : null} />
        <Locals ids={presence.locals} localsRef={presence.localsRef} shows={presence.shows} muted={muted} onPick={mode === 'walk' && !draft ? pickLocal : null} />
        {mode === 'map' && <PirateMapPin />}
        <DigSpots spots={digging.spots} privateSpots={digging.me?.privateSpots} chest={digging.me?.chest} jackpot={digging.season?.chest} />
        <DigWatch spots={digging.spots} privateSpots={digging.me?.privateSpots} chest={digging.me?.chest} jackpot={digging.season?.chest} onNear={setDigNear} onTrader={setAtTrader} />
        <NeedsWatch onNear={setNeedNear} />
        <FishWatch onNear={setFishFoot} />
        <FishLine cast={fishCast} />
        <RealEstateOffice />
        <OfficeWatch onOffice={setAtOffice} />
        <WorldPortal onNear={setAtPortal} onOpen={openPortal} />
        <PetShop onPuppy={mode === 'walk' && !draft ? (breed) => setPetShop({ breed }) : null} />
        <PetShopWatch onShop={setAtPetShop} />
        {/* Rowing, your own boat is the one by the pier */}
        {boatState !== 'land' && boatState !== 'sea' && <DockBoat />}
        <Shipwright />
        <ShipwrightWatch onYard={setAtYard} />
        <ClubBarWatch onBar={setAtBar} />
        <ClubKissWatch localsRef={presence.localsRef} onNear={setKissNear} />
        <ClubDeckWatch onWhere={setClubWhere} />
        <HupLore onRead={mode === 'walk' && !draft ? () => setBook(true) : null} />
        <LoreWatch onNear={setAtLore} />
        <MushroomWatch onNear={setShroomNear} />
        <MinimapWatch mapRef={mapRef} />
        <EventBeacons live={events.live} onPick={(id) => setEventsOpen({ focus: id })} />
      </Canvas>

      {/* The game HUD: you, your resources, the minimap, goals and the dock */}
      <IslandHud
        digging={digging}
        address={address}
        name={name}
        picture={picture}
        view={draft ? 'edit' : mode === 'map' ? 'map' : 'walk'}
        place={place}
        myPlots={inventory.plots}
        plotNames={plotNames}
        onTravel={travel}
        onFindIsland={() => setMarket({ focus: null })}
        onTreasure={openTreasure}
        onBoard={(tab) => digHud.current?.openBoard(tab)}
        fishing={fishing}
        onFishing={openTackle}
        mapRef={mapRef}
        onMap={switchView}
        mapControl={
          <button type="button" className={styles.world__extent} onClick={() => setOverview((wide) => !wide)}>
            {overview ? <IslandIcon size={20} weight="duotone" aria-hidden="true" /> : <GlobeHemisphereWestIcon size={20} weight="duotone" aria-hidden="true" />}
            {overview ? 'Main island' : 'All islands'}
          </button>
        }
        menu={
          // The app header and sidebar rail stay off the island, so the menu (the sidebar as a drawer) opens here
          <HudIconButton label="Menu" onClick={openMobileMenu} data-mobile-menu-trigger>
            <ListIcon size={18} weight="bold" aria-hidden="true" />
          </HudIconButton>
        }
        settings={
          // Settings, beside your player card: the camera, sound, island time and how to play
          <NativePopover
            placement="bottom-start"
            className={styles['menu-panel']}
            trigger={
              <HudIconButton label="Settings">
                <GearSixIcon size={16} weight="bold" aria-hidden="true" />
              </HudIconButton>
            }
          >
            {({ close }) => (
              <div className={styles.menu}>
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
                {landscapeAvailable && (
                  <button
                    type="button"
                    className={styles.menu__row}
                    onClick={() => {
                      // Straight from the tap: fullscreen needs the user's gesture
                      if (landscape) exitLandscapePlay()
                      else enterLandscapePlay().then((ok) => !ok && toast('Your browser wouldn’t go fullscreen', 'error'))
                      close()
                    }}
                    aria-pressed={landscape}
                  >
                    {landscape ? <CornersInIcon size={16} weight="bold" aria-hidden="true" /> : <DeviceRotateIcon size={16} weight="bold" aria-hidden="true" />}
                    {landscape ? 'Exit landscape' : 'Play in landscape'}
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
        }
        buttons={
          <>
            {/* Live presence: how many are here (a tap opens who's here and I'm away), and a
                one-time sign-in so others see your name */}
            {presence.online && (
              <IslandRoster roster={presence.roster} wallet={address} away={presence.away} onAway={presence.setAway} onGo={goTo} className={styles.people}>
                <span aria-hidden="true">👥</span>
                <span className={styles['people__long']}>{presence.roster.length ? `${hereCount} here` : 'Just you'}</span>
                <span className={styles['people__short']}>{hereCount}</span>
              </IslandRoster>
            )}
            {presence.online && address && presence.me && !presence.me.wallet && (
              <button type="button" className={styles.name} onClick={() => presence.showName().catch((error) => !declined(error) && toast(islandError(error), 'error'))} title="Show my name to others">
                Show my name
              </button>
            )}
          </>
        }
        dock={
          <HudDock label="Island" fit>
            <HudDockItem icon={BackpackIcon} label="Inventory" onClick={() => openTreasure('finds')} />
            <HudDockItem icon={HammerIcon} label="Build" onClick={build} />
            <HudDockItem icon={TShirtIcon} label="Closet" onClick={() => setLookOpen('wardrobe')} />
            <HudDockItem icon={StorefrontIcon} label="Market" onClick={() => setMarket({ focus: null })} />
            <HudDockItem icon={CalendarDotsIcon} label="Events" onClick={() => setEventsOpen({ focus: null })} pressed={Boolean(eventsOpen)} badge={events.live.length || undefined} />
            {address && <HudDockItem icon={PawPrintIcon} label="Pets" onClick={() => setMyPetsOpen(true)} pressed={myPetsOpen} />}
            {address && <HudDockItem icon={VoicemailIcon} label="Messages" onClick={() => setMachineOpen(true)} pressed={machineOpen} badge={presence.machineUnread} />}
            <HudDockItem icon={SwitchIcon} label={switchLabel} onClick={switchView} pressed={mode === 'map'} />
          </HudDock>
        }
      />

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
          onTv={() => setTvPlot(plotHere)}
        />
      )}

      {draft && (
        <PlotEditorPanel
          draft={draft}
          treasures={treasures}
          wallet={address}
          busy={busy}
          level={sold.get(draft.plot)?.level ?? 1}
          upgrading={upgrading}
          onUpgrade={() => upgradePlot(draft.plot)}
          onAdd={addObject} onChange={setDraft} onSave={savePlot} onCancel={stopEditing} onCover={setEditCover} />
      )}

      {mode === 'walk' && <CoveHearts />}
      {mode === 'walk' && !draft && <ClubDeck where={clubWhere} me={presence.me?.id ?? null} signedIn={Boolean(presence.me?.wallet)} deck={presence.deck} />}
      <DigHud ref={digHud} digging={digging} near={digNear} atTrader={atTrader} needNear={needNear} active={mode === 'walk' && !draft} />
      {/* Fishing: on foot at a spot, or anywhere in a rowboat (at sea), and not standing on a dig spot */}
      <FishHud ref={fishHud} fishing={fishing} digging={digging} spot={boatState === 'land' || boatState === 'sea' ? 'sea' : fishFoot} active={mode === 'walk' && !draft && digNear === null} onCast={setFishCast} />
      {/* At the real estate office, unless there's a spot to dig right there */}
      {mode === 'walk' && !draft && atOffice && digNear === null && !market && <OfficeButton onOpen={() => setMarket({ focus: null })} />}
      {openPortal && atPortal && digNear === null && <PortalButton onOpen={openPortal} />}
      {/* Row a boat from the pier, and get out (or jump in) again */}
      {/* At Penny's pet shop counter */}
      {mode === 'walk' && !draft && atPetShop && digNear === null && !petShop && <PetShopButton onOpen={() => setPetShop({ breed: null })} />}
      {mode === 'walk' && !draft && !atOffice && !atPetShop && digNear === null && <BoatButton state={boatState} onPress={pressBoat} />}
      {mode === 'walk' && !draft && atYard && !boatState && digNear === null && !lookOpen && <ShipwrightButton onOpen={() => setLookOpen('boats')} />}
      {mode === 'walk' && !draft && atBar && !barOpen && <ClubBarButton onOpen={() => setBarOpen(true)} />}
      {/* Anywhere else in the club, with drinks running: switch which one is on */}
      {mode === 'walk' && !draft && !atBar && !barOpen && kissNear && presence.adult && presence.myDrinks.length > 0 && <ClubKissButton local={kissNear} onKiss={kissLocal} />}
      {mode === 'walk' && !draft && !atBar && !barOpen && !(kissNear && presence.adult && presence.myDrinks.length > 0) && clubWhere === 'club' && presence.myDrinks.length > 1 && <ClubBarButton mine onOpen={() => setBarOpen(true)} />}
      <ClubBar open={barOpen} onClose={() => setBarOpen(false)} adult={presence.adult} onAdult={presence.setAdult} signedIn={Boolean(address)} busy={barBusy} drink={myShow?.drink ?? null} mine={presence.myDrinks} onBuy={buyDrink} onUse={presence.chooseDrink} />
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

      <EmoteWheel open={wheel} onEmote={presence.emote} onCustomize={() => setLookOpen('look')} away={presence.away} onAway={presence.online ? presence.setAway : null} hotkeys={mode === 'walk' && !draft} onExited={() => setWheel(false)} />
      <LookEditor key={lookOpen || 'shut'} open={Boolean(lookOpen)} startTab={lookOpen || 'look'} seed={mySeed ?? name} gender={myGender} onGender={presence.setGender} style={presence.style} adult={presence.adult} onAdult={presence.setAdult} onStyle={presence.setStyle} onExited={() => setLookOpen(false)} />

      {book && <LoreBook open onExited={() => setBook(false)} />}
      {portalOpen && <PortalDestinations onPier={backToPier} onExited={() => setPortalOpen(false)} />}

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

      {/* Mounted while open, so each opening starts on the breed it was opened for */}
      {petShop && <PetShopPanel open breedId={petShop.breed} owned={presence.myPets.list.length} onAdopted={presence.petSync} onExited={() => setPetShop(null)} />}
      {petCard?.info && (
        <PetCard
          key={petCard.id}
          open
          info={presence.pets.find((pet) => pet.id === petCard.id) ?? presence.myPets.list.find((pet) => pet.id === petCard.id) ?? petCard.info}
          act={petCard.act}
          you={presence.petYou.get(petCard.id) ?? null}
          mine={presence.myPets.list.find((pet) => pet.id === petCard.id) ?? null}
          plots={presence.myPets.plots}
          signedIn={Boolean(presence.me?.wallet)}
          onAction={(kind) => presence.petAction(kind, petCard.id)}
          onCommand={(c) => presence.petCommand(petCard.id, c)}
          onSetting={(fields) => presence.petSetting(petCard.id, fields)}
          onFed={() => presence.petFed(petCard.id)}
          onExited={() => setPetCard(null)}
        />
      )}
      <MyPets open={myPetsOpen} list={presence.myPets.list} signedIn={Boolean(address)} onOpenPet={pickPet} onOut={(id, out) => presence.petSetting(id, { out })} onShop={goPetShop} onExited={() => setMyPetsOpen(false)} />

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

      {/* Island events (mounted while open, so each opening starts on the list) */}
      {eventsOpen && (
        <IslandEvents
          open
          focus={eventsOpen.focus}
          address={address}
          events={events}
          myPlots={inventory.plots}
          names={plotNames}
          onGo={visitPlot}
          onConnect={() => openConnect()}
          onExited={() => setEventsOpen(null)}
        />
      )}

      {/* An island's TV (mounted while open, so the player goes when it shuts) */}
      {tvPlot !== null && (
        <TvPanel
          open
          plot={tvPlot}
          address={address}
          owner={sameAddress(sold.get(tvPlot)?.owner, address)}
          signIn={digging.signIn}
          buying={tvBuying}
          onBuy={() => buyTv(tvPlot)}
          onExited={() => setTvPlot(null)}
        />
      )}

      <IslanderCard
        person={picked}
        here={Boolean(picked && presence.roster.some((person) => person.id === picked.id))}
        away={Boolean(picked && presence.roster.find((person) => person.id === picked.id)?.away)}
        awayNote={(picked && presence.roster.find((person) => person.id === picked.id)?.awayNote) || ''}
        canCall={Boolean(myWallet && picked?.wallet && !sameAddress(picked.wallet, myWallet))}
        onKnock={presence.knock}
        onLeave={presence.leaveMessage}
        muted={Boolean(picked && muted.has(picked.id))}
        onGo={goTo}
        onWave={() => presence.emote('wave')}
        onTipped={() => presence.emote('cheer')}
        onMute={toggleMute}
        onExited={() => setPicked(null)}
      />

      <AnsweringMachine
        open={machineOpen}
        onClose={() => setMachineOpen(false)}
        signedIn={Boolean(myWallet)}
        away={presence.away}
        onAway={presence.online ? presence.setAway : null}
        greeting={presence.awayNote}
        onGreeting={presence.setAwayNote}
        tape={presence.tape}
        onPlay={presence.playTape}
        onDelete={presence.deleteMessage}
        onBlock={presence.blockCaller}
      />

      {/* An NFT on show in an island's frame, tapped: the token's own card (mounted while open) */}
      {showcase && <NftDetailModal chainId={SHOWCASE_CHAIN_ID} collection={showcase.collection} tokenId={showcase.tokenId} isLsp8 onClose={() => setShowcase(null)} />}
    </div>
  )
}
