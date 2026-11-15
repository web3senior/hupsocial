'use client'

import { useEffect, useRef, useState } from 'react'
import { useConnection, useSignMessage } from 'wagmi'
import clsx from 'clsx'
import { ArrowDownIcon, ArrowUpIcon, ImageSquareIcon, MicrophoneIcon, MusicNotesPlusIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import {
  RADIO_AUDIO_ACCEPT,
  RADIO_AUDIO_TYPES,
  RADIO_DESCRIPTION_MAX,
  RADIO_IMAGE_ACCEPT,
  RADIO_IMAGE_MAX_BYTES,
  RADIO_IMAGE_TYPES,
  RADIO_NAME_MAX,
  RADIO_SPEECH_MAX_CHARS,
  RADIO_STATION_MAX_BYTES,
  RADIO_STATION_MAX_TRACKS,
  RADIO_TRACK_MAX_BYTES,
  RADIO_TRACK_TITLE_MAX,
} from '@/config/radio'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { formatTrackDuration, freqLabel } from '@/lib/radio/shared'
import {
  addRadioTrack,
  audioMimeType,
  clearRadioToken,
  deleteRadioTrack,
  ensureRadioSession,
  fetchRadioVoices,
  readAudioDuration,
  readRadioToken,
  reorderRadioTracks,
  saveRadioStation,
  speakRadioText,
  updateRadioTrack,
} from '@/lib/radio/client'
import { useRadioStore } from '@/stores/useRadioStore'
import { toast } from '@/components/NextToast'
import { Spinner } from '@/components/Loading'
import DialogHeader from '@/components/ui/DialogHeader'
import NativeDialog from '@/components/ui/NativeDialog'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import styles from './RadioDialog.module.scss'

const megabytes = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const toMb = (bytes) => megabytes.format(bytes / (1024 * 1024))
const characters = new Intl.NumberFormat('en')
const languageNames = new Intl.DisplayNames(['en'], { type: 'language' })
const languageName = (code) => {
  try {
    return languageNames.of(code) || code
  } catch {
    return code
  }
}
// A voice clip is named after its opening words, cut at a word boundary
const clipTitle = (text) => {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  let title = ''
  for (const word of words.slice(0, 8)) {
    const next = title ? `${title} ${word}` : word
    if (next.length > RADIO_TRACK_TITLE_MAX) break
    title = next
  }
  return title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'Voice clip'
}
const isDeclined = (error) => /rejected|denied|cancel/i.test(error?.shortMessage || error?.message || '') || error?.code === 4001

/**
 * Where the owner configures what plays on their frequency: its name, note and logo, the on-air
 * switch, and the playlist — upload audio, give tracks covers, put them in order, remove them.
 * Files upload the way the drops page's do (lib/ipfs.js): the logo square and the drop area are
 * the upload controls themselves. Every change is behind a radio session the wallet signs for
 * once. Mount = open / unmount = close.
 *
 * @param {number} props.freq
 * @param {object} props.station
 * @param {object[]} props.tracks
 * @param {() => void} props.onClose
 */
export default function StationPanel({ freq, station: initialStation, tracks: initialTracks, onClose }) {
  const dialogRef = useRef(null)
  const fileRef = useRef(null)
  const coverRef = useRef(null)
  // The track a cover pick is for, held while the file chooser is open
  const coverTrackRef = useRef(null)
  const { address, chainId } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const bumpRevision = useRadioStore((state) => state.bumpRevision)

  const [token, setToken] = useState(() => readRadioToken(address))
  const [station, setStation] = useState(initialStation)
  const [tracks, setTracks] = useState(initialTracks)
  const [name, setName] = useState(initialStation.name)
  const [description, setDescription] = useState(initialStation.description)
  const [rights, setRights] = useState(false)
  const [busy, setBusy] = useState(null)
  const [dropping, setDropping] = useState(false)
  const [script, setScript] = useState('')
  // The server's installed voices; null while loading, empty when text to speech is not set up
  const [voices, setVoices] = useState(null)
  const [voice, setVoice] = useState('')
  // The last preview: its MP3, a playable URL for it, and the words and voice it was made from
  const [clip, setClip] = useState(null)

  const usedBytes = tracks.reduce((sum, track) => sum + track.sizeBytes, 0)
  const totalMs = tracks.reduce((sum, track) => sum + track.durationMs, 0)

  useEffect(() => {
    dialogRef.current?.open()
  }, [])

  useEffect(() => {
    let alive = true
    fetchRadioVoices()
      .then((data) => {
        if (!alive) return
        const list = data?.voices ?? []
        setVoices(list)
        setVoice((current) => current || list.find((entry) => entry.language.startsWith('en'))?.id || list[0]?.id || '')
      })
      .catch(() => alive && setVoices([]))
    return () => {
      alive = false
    }
  }, [])

  // Each preview's object URL is freed when it is replaced or the panel closes
  useEffect(() => () => clip && URL.revokeObjectURL(clip.url), [clip])

  const apply = (data) => {
    if (data?.station) setStation(data.station)
    if (data?.tracks) setTracks(data.tracks)
    bumpRevision()
  }

  /** Runs one management call, signing in first when needed and once more if the token lapsed. */
  const run = async (label, action) => {
    if (busy) return null
    setBusy(label)
    try {
      let session = token
      if (!session) {
        session = await ensureRadioSession(address, signMessageAsync, chainId)
        setToken(session)
      }
      try {
        return await action(session)
      } catch (error) {
        if (error.status !== 401) throw error
        clearRadioToken(address)
        session = await ensureRadioSession(address, signMessageAsync, chainId)
        setToken(session)
        return await action(session)
      }
    } catch (error) {
      if (!isDeclined(error)) toast(error.message || 'Something went wrong', 'error')
      return null
    } finally {
      setBusy(null)
    }
  }

  const signIn = () => run('Signing in…', async () => true)

  const save = async (patch) => {
    const data = await run('Saving…', (session) => saveRadioStation(session, freq, patch))
    if (data) {
      apply(data)
      toast('Station saved', 'success')
    }
  }

  const move = async (index, direction) => {
    const order = tracks.map((track) => track.id)
    const target = index + direction
    if (target < 0 || target >= order.length) return
    ;[order[index], order[target]] = [order[target], order[index]]
    const data = await run('Reordering…', (session) => reorderRadioTracks(session, freq, order))
    if (data) apply(data)
  }

  const remove = async (track) => {
    const data = await run(`Removing ${track.title}…`, (session) => deleteRadioTrack(session, freq, track.id))
    if (data) apply(data)
  }

  /** Uploads one audio file and adds it to the end of the playlist; null when it failed. */
  const addAudio = (file, label, title = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim()) =>
    run(`${label}…`, async (session) => {
      if (!RADIO_AUDIO_TYPES.includes(audioMimeType(file))) throw new Error(`${file.name} is not a supported audio file`)
      if (file.size > RADIO_TRACK_MAX_BYTES) throw new Error(`${file.name} is over ${toMb(RADIO_TRACK_MAX_BYTES)} MB`)
      const durationMs = await readAudioDuration(file)
      const uri = await uploadFileToIPFS(file, { address, onProgress: (share) => setBusy(`${label}… ${Math.round(share * 100)}%`) })
      return addRadioTrack(session, freq, { uri, title, durationMs, sizeBytes: file.size, rightsConfirmed: true })
    })

  const upload = async (files) => {
    if (!rights) {
      toast('Confirm you have the rights to broadcast this audio first', 'error')
      return
    }
    const list = [...files]
    let added = 0
    for (const [index, file] of list.entries()) {
      const data = await addAudio(file, list.length > 1 ? `Uploading ${index + 1} of ${list.length}` : 'Uploading')
      if (!data) break
      apply(data)
      added += 1
    }
    if (added) toast(added > 1 ? `${added} tracks added` : 'Track added', 'success')
    if (fileRef.current) fileRef.current.value = ''
  }

  const preview = async () => {
    const text = script.trim()
    if (!text) return
    const title = clipTitle(text)
    const file = await run('Reading it aloud…', (session) => speakRadioText(session, freq, { text, voice, title }))
    if (file) setClip({ file, url: URL.createObjectURL(file), text, voice, title })
  }

  // The owner wrote the words, so the clip needs no rights box of its own
  const addClip = async () => {
    if (!clip) return
    const data = await addAudio(clip.file, 'Adding voice clip', clip.title)
    if (!data) return
    apply(data)
    setClip(null)
    setScript('')
    toast('Voice clip added', 'success')
  }

  const clipIsCurrent = Boolean(clip) && clip.text === script.trim() && clip.voice === voice

  /** Uploads one image the drops page's way and returns its URI, for the logo or a track cover. */
  const uploadImage = async (file) => {
    if (!RADIO_IMAGE_TYPES.includes(file.type)) throw new Error('Use a PNG, JPEG, WebP or GIF image')
    if (file.size > RADIO_IMAGE_MAX_BYTES) throw new Error(`Images can be up to ${toMb(RADIO_IMAGE_MAX_BYTES)} MB`)
    return uploadFileToIPFS(file, { address })
  }

  const setLogo = async (file) => {
    const data = await run(file ? 'Uploading logo…' : 'Removing logo…', async (session) =>
      saveRadioStation(session, freq, { logoUri: file ? await uploadImage(file) : null }),
    )
    if (data) apply(data)
  }

  const setCover = async (track, file) => {
    const data = await run(file ? 'Uploading cover…' : 'Removing cover…', async (session) =>
      updateRadioTrack(session, freq, track.id, { coverUri: file ? await uploadImage(file) : null }),
    )
    if (data) apply(data)
    if (coverRef.current) coverRef.current.value = ''
  }

  const pickCover = (track) => {
    coverTrackRef.current = track
    coverRef.current?.click()
  }

  const onDrop = (event) => {
    event.preventDefault()
    setDropping(false)
    if (busy || !event.dataTransfer.files?.length) return
    upload([...event.dataTransfer.files])
  }

  const status = station.takenDown
    ? 'Taken down by Hup — audio is not playing'
    : station.status === 'grace'
      ? 'Your year has ended — renew to go back on air'
      : !station.ownerOnAir
        ? 'Switched off'
        : tracks.length
          ? 'On air'
          : 'Upload audio to go on air'

  return (
    <NativeDialog
      ref={dialogRef}
      className={styles.dialog}
      aria-label={`Manage ${freqLabel(freq)} FM`}
      lightDismiss={!busy}
      onClose={(event) => {
        event.stopPropagation()
        onClose?.()
      }}
    >
      <DialogHeader title={`Manage ${freqLabel(freq)} FM`} onCancel={() => dialogRef.current?.close()} cancelLabel="Done" compact />

      <div className={styles.dialog__body}>
        {!token ? (
          <div className={styles.dialog__section}>
            <p className={styles.dialog__lead}>Sign once with your wallet to manage this station. It costs nothing and sends no transaction.</p>
            <button type="button" className={styles.dialog__submit} onClick={signIn} disabled={Boolean(busy)}>
              {busy ? <Spinner size={16} label={busy} /> : 'Sign in to manage'}
            </button>
          </div>
        ) : (
          <>
            <section className={styles.dialog__section} aria-labelledby="radioStationSettings">
              <h3 id="radioStationSettings" className={styles.dialog__heading}>
                Station
              </h3>
              <div className={styles.dialog__row}>
                <span className={styles.dialog__status}>{status}</span>
                <ToggleSwitch
                  checked={station.ownerOnAir}
                  onChange={(event) => save({ onAir: event.target.checked })}
                  disabled={Boolean(busy)}
                  aria-label="On air"
                />
              </div>
              <div className={styles.dialog__logo}>
                <span className={styles['dialog__art-wrap']}>
                  <label className={clsx(styles.dialog__art, !station.logoUrl && styles['dialog__art--empty'])} title={station.logoUrl ? 'Change logo' : 'Upload logo'}>
                    {station.logoUrl ? <img src={station.logoUrl} alt="" /> : <ImageSquareIcon size={22} />}
                    <input
                      type="file"
                      accept={RADIO_IMAGE_ACCEPT}
                      hidden
                      disabled={Boolean(busy)}
                      aria-label={station.logoUrl ? 'Change the station logo' : 'Upload a station logo'}
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        event.target.value = ''
                        if (file) setLogo(file)
                      }}
                    />
                  </label>
                  {station.logoUrl && (
                    <button type="button" className={styles['dialog__art-remove']} onClick={() => setLogo(null)} disabled={Boolean(busy)} aria-label="Remove the station logo">
                      <XIcon size={12} weight="bold" />
                    </button>
                  )}
                </span>
                <div className={styles.dialog__field}>
                  <span className={styles.dialog__label}>Logo</span>
                  <span className={styles.dialog__hint}>
                    Tap the square to {station.logoUrl ? 'change it' : 'upload one'}. Shown on the radio&apos;s screen when a track has no cover.
                  </span>
                </div>
              </div>
              <div className={styles.dialog__field}>
                <label className={styles.dialog__label} htmlFor="radioStationName">
                  Name
                </label>
                <input
                  id="radioStationName"
                  className={styles.dialog__input}
                  value={name}
                  maxLength={RADIO_NAME_MAX}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Night Drive FM"
                  disabled={Boolean(busy)}
                />
              </div>
              <div className={styles.dialog__field}>
                <label className={styles.dialog__label} htmlFor="radioStationDescription">
                  About
                </label>
                <textarea
                  id="radioStationDescription"
                  className={styles.dialog__input}
                  rows={2}
                  value={description}
                  maxLength={RADIO_DESCRIPTION_MAX}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Lo-fi beats all night"
                  disabled={Boolean(busy)}
                />
              </div>
              <button
                type="button"
                className={styles.dialog__secondary}
                onClick={() => save({ name, description })}
                disabled={Boolean(busy) || (name === station.name && description === station.description)}
              >
                Save
              </button>
            </section>

            <section className={styles.dialog__section} aria-labelledby="radioStationPlaylist">
              <h3 id="radioStationPlaylist" className={styles.dialog__heading}>
                Playlist
                <span className={styles.dialog__hint}>
                  {tracks.length}/{RADIO_STATION_MAX_TRACKS} · {formatTrackDuration(totalMs)} · {toMb(usedBytes)} of {toMb(RADIO_STATION_MAX_BYTES)} MB
                </span>
              </h3>

              {tracks.length ? (
                <ol className={styles.dialog__tracks}>
                  {tracks.map((track, index) => (
                    <li key={track.id} className={styles.dialog__track}>
                      <button
                        type="button"
                        className={styles['dialog__track-cover']}
                        onClick={() => (track.coverUrl ? setCover(track, null) : pickCover(track))}
                        disabled={Boolean(busy)}
                        aria-label={track.coverUrl ? `Remove the cover of ${track.title}` : `Add a cover to ${track.title}`}
                        title={track.coverUrl ? 'Remove cover' : 'Add cover'}
                      >
                        {track.coverUrl ? <img src={track.coverUrl} alt="" /> : <ImageSquareIcon size={14} />}
                      </button>
                      <span className={styles['dialog__track-title']}>{track.title}</span>
                      <span className={styles.dialog__hint}>{formatTrackDuration(track.durationMs)}</span>
                      <span className={styles['dialog__track-actions']}>
                        <button type="button" onClick={() => move(index, -1)} disabled={Boolean(busy) || index === 0} aria-label={`Move ${track.title} up`}>
                          <ArrowUpIcon size={14} weight="bold" />
                        </button>
                        <button
                          type="button"
                          onClick={() => move(index, 1)}
                          disabled={Boolean(busy) || index === tracks.length - 1}
                          aria-label={`Move ${track.title} down`}
                        >
                          <ArrowDownIcon size={14} weight="bold" />
                        </button>
                        <button type="button" onClick={() => remove(track)} disabled={Boolean(busy)} aria-label={`Remove ${track.title}`}>
                          <TrashIcon size={14} weight="bold" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={styles.dialog__hint}>Nothing yet. Tracks play in order, then start again from the top.</p>
              )}

              <label className={styles.dialog__check}>
                <input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} disabled={Boolean(busy)} />
                <span>I own this audio or have the rights to broadcast it. Audio reported as infringing is taken off air.</span>
              </label>

              <input
                ref={coverRef}
                type="file"
                accept={RADIO_IMAGE_ACCEPT}
                hidden
                onChange={(event) => event.target.files?.[0] && coverTrackRef.current && setCover(coverTrackRef.current, event.target.files[0])}
              />
              <label
                className={clsx(styles.dialog__drop, dropping && styles['dialog__drop--over'], (!rights || busy) && styles['dialog__drop--off'])}
                onDragOver={(event) => {
                  event.preventDefault()
                  if (rights && !busy) setDropping(true)
                }}
                onDragLeave={() => setDropping(false)}
                onDrop={onDrop}
              >
                {busy ? <Spinner size={22} label={busy} /> : <MusicNotesPlusIcon size={26} weight="light" />}
                <strong>{busy || (rights ? 'Click or drop audio files' : 'Tick the box above to upload')}</strong>
                <span>MP3, M4A, AAC, OGG, WAV or FLAC · up to {toMb(RADIO_TRACK_MAX_BYTES)} MB each</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept={RADIO_AUDIO_ACCEPT}
                  multiple
                  hidden
                  disabled={!rights || Boolean(busy)}
                  onChange={(event) => {
                    const files = event.target.files ? [...event.target.files] : []
                    event.target.value = ''
                    if (files.length) upload(files)
                  }}
                />
              </label>
            </section>

            <section className={styles.dialog__section} aria-labelledby="radioStationVoice">
              <h3 id="radioStationVoice" className={styles.dialog__heading}>
                Voice
                <span className={styles.dialog__hint}>Type it, a voice reads it on air</span>
              </h3>
              {voices === null ? (
                <Spinner size={18} label="Loading voices…" />
              ) : !voices.length ? (
                <p className={styles.dialog__hint}>Text to speech is not set up on this server yet.</p>
              ) : (
                <>
                  <div className={styles.dialog__field}>
                    <label className={styles.dialog__label} htmlFor="radioStationScript">
                      What to say
                    </label>
                    <textarea
                      id="radioStationScript"
                      className={styles.dialog__input}
                      rows={4}
                      value={script}
                      maxLength={RADIO_SPEECH_MAX_CHARS}
                      onChange={(event) => setScript(event.target.value)}
                      placeholder="Welcome to Night Drive FM. Here is what is coming up tonight…"
                      disabled={Boolean(busy)}
                    />
                    <span className={clsx(styles.dialog__hint, styles['dialog__hint--end'])}>
                      {characters.format(script.length)}/{characters.format(RADIO_SPEECH_MAX_CHARS)}
                    </span>
                  </div>
                  <div className={styles.dialog__speech}>
                    <label className={styles['dialog__speech-voice']}>
                      <span className={styles.dialog__label}>Voice</span>
                      <select className={styles.dialog__input} value={voice} onChange={(event) => setVoice(event.target.value)} disabled={Boolean(busy)}>
                        {voices.map((option) => (
                          <option key={option.id} value={option.id}>
                            {languageName(option.language)} · {option.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className={styles.dialog__secondary} onClick={preview} disabled={Boolean(busy) || !script.trim() || clipIsCurrent}>
                      <MicrophoneIcon size={16} weight="fill" />
                      {clip && !clipIsCurrent ? 'Preview again' : 'Preview'}
                    </button>
                  </div>
                  {clip && (
                    <div className={styles['dialog__speech-clip']}>
                      <audio className={styles['dialog__speech-player']} src={clip.url} controls preload="auto" />
                      <button type="button" className={styles.dialog__submit} onClick={addClip} disabled={Boolean(busy) || !clipIsCurrent}>
                        Add to playlist
                      </button>
                    </div>
                  )}
                  {clip && !clipIsCurrent && <p className={styles.dialog__hint}>The text or voice changed since this preview. Preview again to add it.</p>}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </NativeDialog>
  )
}
