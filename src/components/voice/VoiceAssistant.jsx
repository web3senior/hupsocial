'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Rise } from 'cube-motion/react'
import { useChainId, useConnection, useSignMessage } from 'wagmi'
import { ArrowUpIcon, CursorIcon, QuestionIcon, SpeakerHighIcon, SpeakerSlashIcon, XIcon } from '@phosphor-icons/react'
import NewPost from '@/components/NewPost'
import { ThinkingOrb } from '@/components/Loading'
import { anchorElement } from '@/components/ui/NativePopover'
import { VOICE_NAME } from '@/config/voiceCommands'
import { VOICE_PAGES, voicePage } from '@/config/voicePages'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useChatToken } from '@/hooks/useChatToken'
import { useProfile } from '@/hooks/useProfile'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import useStoredChoice from '@/hooks/useStoredChoice'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { clearChatToken, ensureChatSession } from '@/lib/chatApi'
import { openConnect } from '@/lib/connectDialog'
import { streamHupi } from '@/lib/hupiClient'
import { renderMarkdown } from '@/lib/markdown'
import { pauseSounds } from '@/lib/soundTurn'
import { profilePath } from '@/lib/username'
import { swapPath } from '@/lib/swapIntent'
import { parseVoiceCommand, toSpeakable } from '@/lib/voice/commands'
import {
  canListen,
  canSpeak,
  isSpeaking,
  listen,
  speak,
  speechLocale,
  speechLocaleFor,
  stopSpeaking,
  subscribeSpeech,
  unlockSpeech,
} from '@/lib/voice/speech'
import { useRadioStore } from '@/stores/useRadioStore'
import { useVoiceStore } from '@/stores/useVoiceStore'
import VoiceGuide from './VoiceGuide'
import VoiceSphere from './VoiceSphere'
import styles from './VoiceAssistant.module.scss'

// Alt+V held longer than this is push-to-talk and ends on release; a shorter press listens until a pause
const HOLD_MS = 350
const GLIDE_MS = 480
// How long a finished command's reply stays up: what it did is already on the page
const DONE_MS = 4000
// How long a heart gets to show the tap it was given
const LIKE_MS = 150
// Kept between the panel, the sphere and the edge of the window
const PANEL_GAP = 16

const TITLES = { idle: VOICE_NAME, listening: 'Listening…', thinking: 'Thinking…', speaking: 'Speaking…' }

// --- Finding things on the page ---

/* The part of an element inside the window; a long post is often taller than the screen */
const visibleSpan = (element) => {
  const rect = element.getBoundingClientRect()
  return { left: rect.left, width: rect.width, top: Math.max(rect.top, 0), bottom: Math.min(rect.bottom, window.innerHeight) }
}

/* On screen and not covered by a dialog or an open post. The assistant's own panel doesn't count */
const isReachable = (element) => {
  const { left, width, top, bottom } = visibleSpan(element)
  if (!width || bottom <= top) return false
  const hit = document.elementsFromPoint(left + width / 2, (top + bottom) / 2).find((each) => !each.closest('[data-voice]'))
  return Boolean(hit && (element.contains(hit) || hit.contains(element)))
}

const findNavLink = (path) => [...document.querySelectorAll('nav a[href]')].find((link) => link.getAttribute('href') === path && isReachable(link)) ?? null

/* Of the reachable matches, the nearest to the middle of the screen */
const findInView = (selector) => {
  const middle = window.innerHeight / 2
  const distance = (element) => {
    const { top, bottom } = visibleSpan(element)
    return Math.max(top - middle, middle - bottom, 0)
  }
  return [...document.querySelectorAll(selector)].filter(isReachable).sort((a, b) => distance(a) - distance(b))[0] ?? null
}

const CARD = 'section[data-commentable]'

/* "This post": the one the page is about while most of it shows, else the card being read */
const findCard = () => {
  const opened = findInView(`${CARD}[data-content="true"]`)
  if (opened) {
    const { top, bottom } = visibleSpan(opened)
    if (bottom - top >= Math.min(opened.offsetHeight, window.innerHeight) / 2) return opened
  }
  return findInView(CARD)
}

/* Always from that one card, even with the button scrolled off: the nearest button can be another post's */
const findInPost = (selector) => {
  const card = findCard()
  // Shorts have the buttons without the card
  return card ? card.querySelector(selector) : findInView(selector)
}

const floatingColumn = (sphere) => sphere.closest('[data-voice]').parentElement

/* Beside the sphere, on the side with more room and never taller than that room */
const placePanel = (panel, sphere) => {
  if (!sphere || !panel?.matches(':popover-open')) return
  // In its corner it has the like hearts stacked over it. They stay in sight: a like is sent from there
  const anchor = sphere.style.position ? sphere : floatingColumn(sphere)
  const { top, bottom } = anchor.getBoundingClientRect()
  panel.style.setProperty('--voice-room', `${Math.max(top, window.innerHeight - bottom) - PANEL_GAP}px`)
  anchorElement(panel, anchor, 'top-end')
}

/**
 * Updraft: Hup by voice. Simple commands run at once in the browser (lib/voice/commands); everything else
 * goes to Hupi, whose answer is read aloud. It only presses the app's own buttons, so a like, a
 * wallet or a signature works exactly as it does by hand.
 */
export default function VoiceAssistant() {
  const router = useRouter()
  const pathname = usePathname()
  const { language, t } = useUiLanguage()
  const { address: activeAddress, isConnected: canCompose } = useActiveWallet()
  const { profile } = useProfile(canCompose ? activeAddress : null)
  const { address, isConnected } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const chainId = useChainId()
  const wallet = isConnected && address ? address.toLowerCase() : null
  const token = useChatToken(wallet)
  const [voiceReplies, setVoiceReplies] = useStoredChoice('voice-replies', ['on', 'off'])
  const isAway = useVoiceStore((state) => state.position !== null)
  const reducesMotion = useReducedMotion()
  // A post's own Listen button counts too: the sphere is the voice, whoever started it
  const isTalking = useSyncExternalStore(subscribeSpeech, isSpeaking, () => false)

  const [isOpen, setIsOpen] = useState(false)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const [phase, setPhase] = useState('idle')
  const [heard, setHeard] = useState('')
  const [reply, setReply] = useState('')
  const [status, setStatus] = useState('')
  const [typed, setTyped] = useState('')
  // A question asked before signing in, asked again once the signature is done
  const [pendingQuestion, setPendingQuestion] = useState(null)
  // null while closed; an empty string is a blank composer
  const [draft, setDraft] = useState(null)

  const sphereRef = useRef(null)
  const panelRef = useRef(null)
  const cursorRef = useRef(null)
  const sessionRef = useRef(null)
  const requestRef = useRef(null)
  const keyPressedAtRef = useRef(null)
  const hideTimerRef = useRef(null)

  const mood = phase === 'idle' && isTalking ? 'speaking' : phase

  // The microphone hears the person and not the music, and nothing talks over an answer
  const isBusy = mood !== 'idle'
  useEffect(() => (isBusy ? pauseSounds() : undefined), [isBusy])

  // --- Turn control ---

  /* Ends whatever is going on, so a new request never overlaps the last one */
  const interrupt = () => {
    sessionRef.current?.cancel()
    sessionRef.current = null
    requestRef.current?.abort()
    requestRef.current = null
    stopSpeaking()
    clearTimeout(hideTimerRef.current)
    cursorRef.current?.getAnimations().forEach((animation) => animation.cancel())
    setPendingQuestion(null)
    setStatus('')
    setPhase('idle')
  }

  const close = () => {
    interrupt()
    setIsOpen(false)
  }

  /* An empty panel for a new request */
  const begin = (question = '') => {
    interrupt()
    setIsOpen(true)
    setIsGuideOpen(false)
    setHeard(question)
    setReply('')
  }

  const openGuide = () => {
    begin()
    setIsGuideOpen(true)
  }

  const say = (text) => {
    setReply(text)
    setPhase('idle')
  }

  /* For a command that worked: the panel goes by itself unless it is in use. What is being read aloud carries on */
  const done = (text) => {
    say(text)
    hideTimerRef.current = setTimeout(() => {
      const inUse = window.matchMedia('(hover: hover)').matches ? ':hover, :focus-within' : ':focus-within'
      if (!panelRef.current?.matches(inUse)) setIsOpen(false)
    }, DONE_MS)
  }

  // --- The gliding cursor ---

  const glideTo = async (target) => {
    const cursor = cursorRef.current
    const from = sphereRef.current?.getBoundingClientRect()
    if (!from || !target || reducesMotion || !isReachable(target)) return
    const to = target.getBoundingClientRect()
    const at = (rect) => `translate(${rect.left + rect.width / 2}px, ${rect.top + rect.height / 2}px)`
    const end = at(to)
    if (!cursor.matches(':popover-open')) cursor.showPopover()
    const animation = cursor.animate(
      [
        { transform: at(from), opacity: 0 },
        { opacity: 1, offset: 0.2 },
        { transform: `${end} scale(1)`, opacity: 1, offset: 0.85 },
        { transform: `${end} scale(0.8)`, opacity: 1, offset: 0.93 },
        { transform: `${end} scale(1)`, opacity: 1 },
      ],
      { duration: GLIDE_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    )
    // Cancelled by interrupt(): the caller checks its own signal
    await animation.finished.catch(() => {})
    if (!cursor.getAnimations().length) cursor.hidePopover()
  }

  // --- Actions ---

  const runAction = async (action, signal) => {
    switch (action.type) {
      case 'open': {
        const page = voicePage(action.page)
        const path = page.id === 'profile' ? (canCompose ? profilePath(activeAddress, profile?.username) : null) : page.path
        if (!path) {
          openConnect()
          return say('Connect a wallet to open your profile.')
        }
        done(`Opening ${page.label}`)
        await glideTo(findNavLink(path))
        if (!signal.aborted) router.push(path)
        return
      }
      case 'search':
        done(`Searching for “${action.query}”`)
        return router.push(`/search?q=${encodeURIComponent(action.query)}`)
      case 'swap':
        done('Your swap is filled in. Check the price, then confirm it yourself.')
        return router.push(swapPath(action))
      case 'draft':
        if (!canCompose) {
          openConnect()
          return say('Connect a wallet to write a post.')
        }
        done('Your draft is ready. Check it, then post it yourself.')
        return setDraft(action.text)
      case 'read': {
        const post = findInPost('[data-read-key]')
        const text = toSpeakable(post?.innerText)
        if (!text) return say('I can’t see any text to read. Scroll a post into view first.')
        if (!canSpeak()) return say('This browser can’t read aloud.')
        done('Reading this post. Tap the dots to stop.')
        // Under the post's own key, so its Listen control turns into Stop
        return speak(text, { locale: speechLocaleFor(text, language), owner: post.dataset.readKey })
      }
      case 'reply': {
        const button = findInPost('button[data-action="comment"]')
        if (!button) return say('I can’t see a post you can reply to. Scroll one into view first.')
        done('Opening a reply')
        await glideTo(button)
        if (!signal.aborted) button.click()
        return
      }
      case 'like':
      case 'unlike': {
        const wantsLike = action.type === 'like'
        const heart = findInPost('button[data-action="like"]')
        if (!heart) return say(`I can’t see a post to ${action.type}. Scroll one into view first.`)
        // The heart is a toggle, so tapping one that is already right would undo it
        const isLiked = () => Boolean(heart.dataset.liked || heart.dataset.queued)
        if (isLiked() === wantsLike) return say(wantsLike ? 'You already liked this post.' : 'You haven’t liked this post.')
        if (heart.disabled) return say('This post is still saving your last tap. Try again in a moment.')
        await glideTo(heart)
        if (signal.aborted) return
        const wasQueued = Boolean(heart.dataset.queued)
        heart.click()
        await new Promise((resolve) => setTimeout(resolve, LIKE_MS))
        if (signal.aborted) return
        if (isLiked() !== wantsLike) {
          const asksForWallet = Boolean(document.querySelector('dialog:modal'))
          return say(asksForWallet ? 'Connect a wallet to like this post.' : 'That didn’t go through. Try again.')
        }
        // Likes wait in the basket unless it is turned off in Settings; then the heart sends them at once
        if (heart.dataset.queued) return done('Liked. Tap “Submit likes” to send it.')
        if (wasQueued) return done('Like removed.')
        return done(`${wantsLike ? 'Liking this post' : 'Taking your like back'}. Your wallet may ask you to confirm.`)
      }
      case 'radio':
        useRadioStore.getState().setPowered(action.on)
        return done(action.on ? 'Turning the radio on' : 'Radio off')
      case 'volume': {
        const radio = useRadioStore.getState()
        radio.setVolume(radio.volume + action.delta)
        return done(action.delta > 0 ? 'Radio volume up' : 'Radio volume down')
      }
      case 'scroll': {
        const step = window.innerHeight * 0.8
        if (action.to === 'top') window.scrollTo({ top: 0, behavior: 'smooth' })
        else window.scrollBy({ top: action.to === 'down' ? step : -step, behavior: 'smooth' })
        return done(action.to === 'top' ? 'Back to the top' : `Scrolling ${action.to}`)
      }
      case 'back':
        done('Going back')
        return router.back()
      case 'guide':
        return openGuide()
      default:
        return close()
    }
  }

  // --- Questions ---

  const ask = async (question, sessionToken, request) => {
    setPhase('thinking')
    setStatus('Thinking…')
    let answer = ''
    let action = null
    try {
      await streamHupi(sessionToken, [{ role: 'user', content: question }], pathname, {
        voice: true,
        signal: request.signal,
        onStatus: setStatus,
        onAction: (next) => {
          action = next
        },
        onDelta: (piece) => {
          answer += piece
          setStatus('')
          setReply(answer)
        },
      })
      if (request.signal.aborted) return
      if (action) return await runAction(action, request.signal)
      setPhase('idle')
      if (voiceReplies === 'off') return
      const spoken = toSpeakable(answer)
      speak(spoken, { locale: speechLocaleFor(spoken, language) })
    } catch (error) {
      if (request.signal.aborted) return
      if (error.status === 401) {
        clearChatToken(wallet)
        setPendingQuestion(question)
        return say('Your session ended. Sign in to ask again.')
      }
      say(error.message)
    } finally {
      if (!request.signal.aborted) setStatus('')
    }
  }

  const handleText = async (text) => {
    const question = text.trim()
    begin(question)
    if (!question) return say('I didn’t catch that. Try again.')

    const request = new AbortController()
    requestRef.current = request
    const labels = Object.fromEntries(VOICE_PAGES.map((page) => [page.id, t(`nav.${page.id}`, null, page.label)]))
    const action = parseVoiceCommand(question, labels)
    if (action) return runAction(action, request.signal)

    if (!wallet) return say('Connect a wallet to ask me questions. Commands like “open radio” work without one.')
    if (!token) {
      setPendingQuestion(question)
      return say('Sign in once so I can answer. It’s free and also signs you in to chat.')
    }
    return ask(question, token, request)
  }

  const signIn = async () => {
    const question = pendingQuestion
    const request = requestRef.current ?? new AbortController()
    requestRef.current = request
    setPhase('thinking')
    setStatus('Waiting for your signature…')
    try {
      const session = await ensureChatSession(wallet, signMessageAsync, chainId, 'hupi')
      if (request.signal.aborted) return
      setPendingQuestion(null)
      setReply('')
      await ask(question, session, request)
    } catch (error) {
      if (request.signal.aborted) return
      setStatus('')
      say(error?.name === 'UserRejectedRequestError' ? 'No problem. Sign in whenever you’re ready.' : 'Could not sign in. Try again.')
    }
  }

  // --- Listening ---

  const startListening = () => {
    begin()
    if (!canListen()) {
      say('This browser can’t listen, so type your request.')
      return
    }
    setPhase('listening')
    sessionRef.current = listen({
      locale: speechLocale(language),
      onText: setHeard,
      onDone: handleText,
      onError: say,
    })
  }

  const finishSentence = () => sessionRef.current?.stop()

  const talk = () => (phase === 'listening' ? finishSentence() : startListening())

  // Alt+V anywhere: held to talk, or tapped to listen until a pause. `code`, since Option+V types √ on a Mac
  const onKeyDown = useEffectEvent((event) => {
    // A modal has the page to itself
    if (document.querySelector('dialog:modal')) return
    if (event.code === 'KeyV' && event.altKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      if (event.repeat) return
      keyPressedAtRef.current = event.timeStamp
      unlockSpeech()
      talk()
    } else if (event.key === 'Escape' && (isOpen || isTalking) && !event.defaultPrevented) {
      close()
    }
  })
  const onKeyUp = useEffectEvent((event) => {
    if (keyPressedAtRef.current === null || (event.code !== 'KeyV' && event.key !== 'Alt')) return
    if (event.timeStamp - keyPressedAtRef.current > HOLD_MS) finishSentence()
    keyPressedAtRef.current = null
  })

  useEffect(() => {
    const down = (event) => onKeyDown(event)
    const up = (event) => onKeyUp(event)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
    }
  }, [])

  // The microphone, the request and the voice never outlive the assistant
  useEffect(
    () => () => {
      sessionRef.current?.cancel()
      requestRef.current?.abort()
      clearTimeout(hideTimerRef.current)
      stopSpeaking()
    },
    [],
  )

  // In the top layer, so it opens over the chat too. It grows as an answer arrives, and stays beside the
  // sphere. Not a NativePopover, whose trigger toggles it: a click on the sphere means talk
  const placeOpenPanel = () => placePanel(panelRef.current, sphereRef.current)

  useLayoutEffect(() => {
    if (!isOpen) return undefined
    const panel = panelRef.current
    if (!panel.matches(':popover-open')) panel.showPopover()
    const settle = () => placePanel(panel, sphereRef.current)
    settle()
    const observer = new ResizeObserver(settle)
    observer.observe(panel)
    observer.observe(floatingColumn(sphereRef.current))
    return () => observer.disconnect()
  }, [isOpen])

  // Hupi links with relative paths; route them in-app instead of a reload
  const handleReplyClick = (event) => {
    const href = event.target.closest('a[href]')?.getAttribute('href')
    if (!href?.startsWith('/') || href.startsWith('//')) return
    event.preventDefault()
    router.push(href)
  }

  const isMuted = voiceReplies === 'off'

  return (
    // data-voice-home moves the chat pill out of the corner while the sphere is in it (ChatDock.module.scss)
    <div className={styles.voice} data-voice="" data-voice-home={isAway ? undefined : ''}>
      <VoiceSphere
        sphereRef={sphereRef}
        mood={mood}
        heard={heard}
        // Stops what it is doing first: a tap on a talking sphere asks for quiet, not for another turn
        onTap={mood === 'speaking' ? stopSpeaking : talk}
        onHold={startListening}
        onRelease={finishSentence}
        onCancel={close}
        onMove={placeOpenPanel}
      />

      <Rise show={isOpen} as="section" ref={panelRef} popover="manual" className={styles.voice__panel} aria-label={VOICE_NAME}>
        <header className={styles.voice__header}>
          <span className={styles.voice__title}>{isGuideOpen ? 'What can I say?' : TITLES[mood]}</span>
          <button
            type="button"
            className={styles.voice__icon}
            aria-label="What can I say?"
            title="What can I say?"
            aria-pressed={isGuideOpen}
            onClick={() => (isGuideOpen ? begin() : openGuide())}
          >
            <QuestionIcon size={16} />
          </button>
          <button
            type="button"
            className={styles.voice__icon}
            aria-label={isMuted ? 'Read answers aloud' : 'Mute spoken answers'}
            title={isMuted ? 'Read answers aloud' : 'Mute spoken answers'}
            onClick={() => {
              if (!isMuted) stopSpeaking()
              setVoiceReplies(isMuted ? 'on' : 'off')
            }}
          >
            {isMuted ? <SpeakerSlashIcon size={16} /> : <SpeakerHighIcon size={16} />}
          </button>
          <button type="button" className={styles.voice__icon} aria-label={`Close ${VOICE_NAME}`} onClick={close}>
            <XIcon size={16} />
          </button>
        </header>

        <div className={styles.voice__body}>
          {isGuideOpen ? (
            <VoiceGuide
              onTry={(text) => {
                unlockSpeech()
                handleText(text)
              }}
              onLeave={close}
            />
          ) : (
            <>
              {heard && (
                <p className={styles.voice__heard} dir="auto">
                  {heard}
                </p>
              )}

              {status && (
                <span className={styles.voice__status}>
                  <ThinkingOrb label={status} />
                  {status}
                </span>
              )}

              <div
                className={styles.voice__reply}
                dir="auto"
                aria-live="polite"
                onClick={handleReplyClick}
                dangerouslySetInnerHTML={{ __html: status ? '' : renderMarkdown(reply, { linkPostPaths: true }) }}
              />

              {!heard && (
                <p className={styles.voice__hint}>
                  Try “like this” or “what did I miss?”{' '}
                  <button type="button" className={styles.voice__more} onClick={openGuide}>
                    See all
                  </button>
                </p>
              )}

              {pendingQuestion && phase === 'idle' && (
                <button type="button" className={styles.voice__signIn} onClick={signIn}>
                  Sign in
                </button>
              )}
            </>
          )}
        </div>

        <form
          className={styles.voice__form}
          onSubmit={(event) => {
            event.preventDefault()
            if (!typed.trim()) return
            unlockSpeech()
            handleText(typed)
            setTyped('')
          }}
        >
          <input
            className={styles.voice__input}
            value={typed}
            maxLength={2000}
            placeholder="Or type it…"
            aria-label="Type a request"
            dir="auto"
            onChange={(event) => setTyped(event.target.value)}
          />
          <button type="submit" className={styles.voice__send} disabled={!typed.trim()} aria-label="Send">
            <ArrowUpIcon size={14} weight="bold" />
          </button>
        </form>
      </Rise>

      <span ref={cursorRef} popover="manual" className={styles.voice__cursor} aria-hidden="true">
        <CursorIcon size={28} weight="fill" />
      </span>

      {draft !== null && <NewPost text={draft} persistDraft={!draft} onClose={() => setDraft(null)} />}
    </div>
  )
}
