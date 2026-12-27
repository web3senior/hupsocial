'use client'

/**
 * @file components/intro/IntroEditorSheet.jsx
 * @description Where people make their intro: what it says, who says it and how the hologram looks,
 * with the hologram itself on top to try it. Saving is one signed message, no gas.
 */

import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import Link from 'next/link'
import useSWR from 'swr'
import { useConnection, useSignMessage } from 'wagmi'
import { LockSimpleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import DialogSheet from '@/components/ui/DialogSheet'
import TextField from '@/components/ui/TextField'
import {
  ACCENT_LIGHT,
  DEVICE_VOICE,
  INTRO_BASES,
  INTRO_LIGHTS,
  INTRO_MAX_LENGTH,
  INTRO_MAX_SECONDS,
  introLight,
  OWN_VOICE,
} from '@/config/intro'
import { usePreferredLanguage } from '@/hooks/usePreferredLanguage'
import { usePremium } from '@/hooks/usePremium'
import { normalizeAddress } from '@/lib/address'
import { requestAuthNonce } from '@/lib/api'
import { cleanIntroText, fingerprintOf, introMessage } from '@/lib/intro/claim'
import { draftIntro } from '@/lib/intro/draft'
import { recordedTake, textTake } from '@/lib/intro/take'
import { openSound } from '@/lib/mp3Encode'
import { serverNow } from '@/lib/serverClock'
import { speechLocaleFor } from '@/lib/voice/speech'
import IntroIdentity from './IntroIdentity'
import OwnVoice from './OwnVoice'
import { fetchSound, once, toMp3 } from './sound'
import styles from './IntroEditorSheet.module.scss'

const SPEECH_ENDPOINT = '/api/v1/users/intro/speech'
const secondsLong = new Intl.NumberFormat('en', { style: 'unit', unit: 'second', unitDisplay: 'long', maximumFractionDigits: 0 })
const languageOf = (locale) => locale.split('-')[0]

const readVoices = async (url) => {
  const { data } = await (await fetch(url)).json()
  return data.voices
}

const readAloudByHup = (text, voice) =>
  once(async () => {
    const sound = await fetchSound(SPEECH_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice }),
    })
    return openSound(await sound.arrayBuffer())
  })

/**
 * The hologram as visitors will see and hear it.
 * @param {Object} props Those of IntroIdentity, and:
 * @param {AudioBuffer} [props.sound] The person's recording.
 * @param {string} [props.hupVoice] The voice of Hup that reads it, if one does.
 */
function Preview({ profile, text, own, sound, hupVoice, ...rest }) {
  const load = useMemo(() => {
    if (own) return sound && (() => Promise.resolve(sound))
    return hupVoice && readAloudByHup(text, hupVoice)
  }, [own, sound, hupVoice, text])

  return (
    <IntroIdentity
      {...rest}
      className={styles.editor__preview}
      name={profile.name}
      picture={profile.profileImage}
      text={text}
      load={load}
      own={own}
      universal={profile.source === 'universal_profile'}
    >
      <p className={styles.editor__person}>{profile.name}</p>
      {profile.username && <p className={styles.editor__handle}>{`@${profile.username}`}</p>}
    </IntroIdentity>
  )
}

function Editor({ profile, titleId, onBusy, onDone }) {
  const { intro } = profile
  const formId = useId()
  const textRef = useRef(null)
  const language = usePreferredLanguage()
  const { address, chain } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const { isPremium: isMember } = usePremium()
  const isPremium = isMember || Boolean(profile.premium?.premium)
  const { data: voices = [] } = useSWR(SPEECH_ENDPOINT, readVoices, { revalidateOnFocus: false })

  const [typed, setTyped] = useState(() => intro?.text ?? draftIntro(profile))
  const [own, setOwn] = useState(intro?.voice === OWN_VOICE)
  const [voiceId, setVoiceId] = useState(intro?.voice)
  const [light, setLight] = useState(intro?.light ?? (isPremium && profile.accent ? ACCENT_LIGHT : INTRO_LIGHTS[0].id))
  const [base, setBase] = useState(intro?.base ?? INTRO_BASES[0].id)
  // { sound, take, text, file? }: the file is made when it is saved, unless it was saved before
  const [recording, setRecording] = useState(null)
  const [isRecording, setIsRecording] = useState(false)
  const [voiceProblem, setVoiceProblem] = useState(null)
  const [saving, setSaving] = useState(null)

  const text = cleanIntroText(typed)
  const seconds = useMemo(() => textTake(text).seconds, [text])
  const isTooLong = !own && Math.round(seconds) > INTRO_MAX_SECONDS

  const locale = intro?.text === text ? intro.locale : speechLocaleFor(text, language)
  const fitting = voices.filter(({ language: spoken }) => spoken === languageOf(locale))
  const hupVoice = (fitting.find(({ id }) => id === voiceId) ?? fitting[0])?.id

  // An intro in one's own voice comes back with its recording, so only the rest has to be changed
  const savedRecording = intro?.voice === OWN_VOICE ? intro.recording : null
  const savedText = intro?.text
  useEffect(() => {
    if (!savedRecording) return undefined
    let left = false
    const bringBack = async () => {
      const file = await fetchSound(savedRecording)
      const opened = await openSound(await file.arrayBuffer())
      if (!left) setRecording((made) => made ?? { sound: opened, take: recordedTake(savedText, opened), text: savedText, file })
    }
    bringBack().catch(() => !left && setVoiceProblem('Your recording did not load. Record it again to change your intro.'))
    return () => {
      left = true
    }
  }, [savedRecording, savedText])

  const keepSound = (made) => {
    const take = recordedTake(text, made)
    if (!take.hasVoice) return setVoiceProblem('No voice was heard. Check your microphone and record again.')
    setVoiceProblem(null)
    return setRecording({ sound: made, take, text })
  }

  /** @param {boolean} keep False takes the intro down. */
  const send = async (keep) => {
    setSaving(keep ? 'save' : 'remove')
    onBusy(true)
    try {
      let file = null
      if (keep && own) {
        file = recording.file ?? (await toMp3(recording.sound, recording.take.from, recording.take.seconds))
        setRecording({ ...recording, file })
      }
      const owner = normalizeAddress(address)
      const wanted = keep
        ? {
            text,
            voice: own ? OWN_VOICE : (hupVoice ?? DEVICE_VOICE),
            locale,
            light,
            base,
            ...(file && { fingerprint: await fingerprintOf(await file.arrayBuffer()) }),
          }
        : null
      const nonce = await requestAuthNonce(owner)
      if (!nonce) throw new Error('Could not start wallet verification')
      const claim = { address: owner, intro: wanted, nonce, issuedAt: serverNow(), chainId: chain?.id }
      const signature = await signMessageAsync({ account: address, message: introMessage(claim) })

      const form = new FormData()
      form.set('claim', JSON.stringify({ ...claim, signature }))
      if (file) form.set('recording', file, 'intro.mp3')
      const response = await fetch('/api/v1/users/intro', { method: 'POST', body: form })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.success) throw new Error(result?.error ?? 'Could not save your intro')
      onBusy(false)
      onDone(result.data)
    } catch (error) {
      toast(error.shortMessage || error.message || 'Could not save your intro', 'error')
      setSaving(null)
      onBusy(false)
    }
  }

  const submit = (event) => {
    event.preventDefault()
    if (saving || isRecording) return undefined
    if (!text || isTooLong) return textRef.current?.focus()
    if (own && !recording) return setVoiceProblem('Record your intro first.')
    return send(true)
  }

  const isChanged = own && recording && recording.text !== text
  const lights = [
    ...(profile.accent && (isPremium || light === ACCENT_LIGHT) ? [{ id: ACCENT_LIGHT, name: 'Your profile colour', value: profile.accent }] : []),
    ...INTRO_LIGHTS,
  ]

  return (
    <>
      <DialogSheet.Body className={styles.editor}>
        <Preview
          profile={profile}
          text={text}
          seconds={own ? recording?.take.seconds : undefined}
          locale={locale}
          own={own}
          sound={recording?.sound}
          hupVoice={hupVoice}
          light={introLight(light, profile.accent)}
          base={base}
          disabled={Boolean(saving) || isRecording || !text || isTooLong || (own && !recording)}
        />

        <form id={formId} className={styles.editor__form} aria-labelledby={titleId} onSubmit={submit} noValidate>
          <TextField
            ref={textRef}
            multiline
            rows={2}
            label="What it says"
            inputClassName={styles.editor__text}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            maxLength={INTRO_MAX_LENGTH}
            placeholder={`Hi, I am ${profile.name}…`}
            dir="auto"
            required
            disabled={Boolean(saving)}
            hint={isTooLong ? undefined : `About ${secondsLong.format(seconds)} of ${INTRO_MAX_SECONDS}`}
            error={isTooLong ? `About ${secondsLong.format(seconds)}. Make it ${INTRO_MAX_SECONDS} or less.` : undefined}
          />

          <fieldset className={styles.editor__group} disabled={Boolean(saving)}>
            <legend className={styles.editor__name}>Voice</legend>
            <div className={styles.editor__choices}>
              {[
                { mine: false, name: 'AI voice' },
                { mine: true, name: 'My own voice' },
              ].map(({ mine, name }) => (
                <label key={name} className={styles.editor__choice}>
                  <input type="radio" name="intro-voice" checked={own === mine} disabled={isRecording} onChange={() => setOwn(mine)} />
                  {name}
                </label>
              ))}
            </div>

            {own && (
              <OwnVoice
                recorded={Boolean(recording)}
                recording={isRecording}
                note={voiceProblem ?? (isChanged ? 'You changed the words. Record again so they match your voice.' : undefined)}
                onRecording={setIsRecording}
                onSound={keepSound}
              />
            )}
            {!own && fitting.length > 0 && (
              <div className={styles.editor__choices} role="group" aria-label="Which AI voice">
                {fitting.map(({ id, name }) => (
                  <label key={id} className={clsx(styles.editor__choice, styles['editor__choice--small'])}>
                    <input type="radio" name="intro-hup-voice" checked={hupVoice === id} onChange={() => setVoiceId(id)} />
                    {name}
                  </label>
                ))}
              </div>
            )}
            {!own && fitting.length === 0 && (
              <p className={styles.editor__note}>The device of whoever listens reads it, so it can sound a little different for everyone.</p>
            )}
          </fieldset>

          <fieldset className={styles.editor__group} disabled={Boolean(saving)}>
            <legend className={styles.editor__name}>Light</legend>
            <div className={styles.editor__choices}>
              {lights.map(({ id, name, value }) => (
                <label key={id} className={styles.editor__light} style={{ '--choice': value }} title={name}>
                  <input type="radio" name="intro-light" aria-label={name} checked={light === id} onChange={() => setLight(id)} />
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className={styles.editor__group} disabled={Boolean(saving)}>
            <legend className={styles.editor__name}>Base</legend>
            <div className={styles.editor__choices}>
              {INTRO_BASES.map(({ id, name, premium }) => {
                const isLocked = premium && !isPremium && intro?.base !== id
                return (
                  <label key={id} className={styles.editor__choice}>
                    <input type="radio" name="intro-base" checked={base === id} disabled={isLocked} onChange={() => setBase(id)} />
                    {name}
                    {isLocked && <LockSimpleIcon size={14} weight="bold" aria-hidden />}
                  </label>
                )
              })}
            </div>
            {!isPremium && (
              <p className={styles.editor__note}>
                Gold comes with <Link href="/premium">Hup Premium</Link>.
              </p>
            )}
          </fieldset>
        </form>
      </DialogSheet.Body>

      <DialogSheet.Footer>
        <div className={styles.editor__actions}>
          {intro && (
            <button
              type="button"
              className={clsx(styles.editor__button, styles['editor__button--danger'])}
              onClick={() => send(false)}
              disabled={Boolean(saving) || isRecording}
            >
              {saving === 'remove' ? 'Removing…' : 'Remove intro'}
            </button>
          )}
          <button
            type="submit"
            form={formId}
            className={clsx(styles.editor__button, styles['editor__button--primary'])}
            disabled={Boolean(saving) || isRecording}
          >
            {saving === 'save' && <Spinner size={16} label="Saving" />}
            {saving === 'save' ? 'Saving…' : 'Save intro'}
          </button>
        </div>
      </DialogSheet.Footer>
    </>
  )
}

/**
 * Opened through the ref: `open()`.
 * @param {Object} props
 * @param {Object} props.profile The signed-in person's own profile, from useProfile.
 * @param {(intro: Object | null) => void} props.onSaved The intro as it is now, null once removed.
 */
const IntroEditorSheet = forwardRef(function IntroEditorSheet({ profile, onSaved }, ref) {
  const dialogRef = useRef(null)
  const titleId = useId()
  // Counts the openings, so each one starts from what is saved. 0 while it is closed
  const [opening, setOpening] = useState(0)
  const [isBusy, setIsBusy] = useState(false)

  useImperativeHandle(
    ref,
    () => ({
      open: () => {
        setOpening((last) => last + 1)
        dialogRef.current?.open()
      },
    }),
    [],
  )

  const close = () => dialogRef.current?.close()

  const done = (intro) => {
    onSaved(intro)
    close()
    toast(intro ? 'Your intro is on your profile' : 'Your intro was removed', 'success')
  }

  return (
    <DialogSheet
      ref={dialogRef}
      className={styles.sheet}
      aria-labelledby={titleId}
      swipeDismiss={!isBusy}
      onCancel={(event) => {
        event.stopPropagation()
        if (isBusy) event.preventDefault()
      }}
      onClose={(event) => event.stopPropagation()}
      onExited={() => setOpening(0)}
    >
      <DialogSheet.Header
        title={<span id={titleId}>Your intro</span>}
        description="Your picture says it when someone presses play."
        onClose={isBusy ? undefined : close}
        bordered
      />
      {opening > 0 && <Editor key={opening} profile={profile} titleId={titleId} onBusy={setIsBusy} onDone={done} />}
    </DialogSheet>
  )
})

export default IntroEditorSheet
