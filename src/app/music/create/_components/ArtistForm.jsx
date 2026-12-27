'use client'

import { useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import clsx from 'clsx'
import SongCover from '@/components/music/SongCover'
import { toast } from '@/components/NextToast'
import TextField from '@/components/ui/TextField'
import { ARTIST_BIO_MAX, ARTIST_NAME_MAX, artistPath, styleById, STYLES, TONES, VOICES } from '@/config/music'
import { MUSIC_URL, toastError, useMine, useMusicRefresh, useMusicSession } from '@/hooks/useMusic'
import { useProfile } from '@/hooks/useProfile'
import { checkArtist } from '@/lib/music/rules'
import { recipientFromInput } from '@/lib/recipientSearch'
import { extractIPFSCid } from '@/lib/storageHelper'
import MusicButton from '../../_components/MusicButton'
import PictureField, { usePicture } from '../../_components/PictureField'
import useChecked from '../../_components/useChecked'
import Choices from './Choices'
import TipsTo from './TipsTo'
import styles from './Maker.module.scss'

const EMPTY = { name: '', bio: '', picture: null, voice: 'female', tone: 'soft', style: 'pop', tipsTo: 'maker', wallet: recipientFromInput('') }
const labelOf = (choices, id) => choices.find((choice) => choice.id === id).label.toLowerCase()

const formOf = ({ name, bio, picture, voice, tone, style, wallet }) => ({
  name,
  bio: bio ?? '',
  picture,
  voice,
  tone,
  style,
  tipsTo: wallet ? 'artist' : 'maker',
  wallet: recipientFromInput(wallet ?? ''),
})

/** As Hup takes it: an artist without a wallet has its tips go to its maker. */
const checkForm = ({ tipsTo, wallet, ...form }) => checkArtist({ ...form, wallet: tipsTo === 'artist' ? (wallet.address ?? '') : null })

/**
 * Makes an artist, or changes one.
 * @param {Object} props
 * @param {Object} [props.artist] The one to change.
 * @param {boolean} [props.isFirst] The person has none yet.
 * @param {boolean} [props.forSong] The change was asked for while a song was being written, which goes on after it.
 */
export default function ArtistForm({ artist, isFirst = false, forSong = false }) {
  const router = useRouter()
  const way = useSearchParams().get('way')
  const formRef = useRef(null)
  const { wallet, request } = useMusicSession()
  const { refresh } = useMine()
  const refreshAll = useMusicRefresh()
  const { profile } = useProfile(wallet)
  const { form, set, field, errorOf, values, problems, showProblems } = useChecked(() => (artist ? formOf(artist) : EMPTY), checkForm)
  const picture = usePicture((uri) => set('picture', uri))
  const [isSaving, setIsSaving] = useState(false)
  const [failure, setFailure] = useState('')

  // Back to the song, on the side the person came from
  const toSong = (id) => `/music/create?${new URLSearchParams({ artist: id, ...(way && { way }) })}`

  const ownPicture = extractIPFSCid(profile?.profileImage)
  const ownUri = ownPicture && !ownPicture.includes('/') ? `ipfs://${ownPicture}` : null

  const save = async (event) => {
    event.preventDefault()
    if (isSaving || picture.isUploading) return
    setFailure('')
    if (problems) return showProblems(formRef.current)

    setIsSaving(true)
    try {
      const saved = await request(artist ? `${MUSIC_URL}/artists/${artist.id}` : `${MUSIC_URL}/artists`, { method: artist ? 'PATCH' : 'POST', body: values })
      if (!saved) return
      if (artist) {
        toast('Saved', 'success')
        await refreshAll()
        if (forSong) router.replace(toSong(artist.id))
        else router.push(artistPath(artist.id))
      } else {
        toast(`${saved.name} is ready`, 'success')
        // The next form is for its first song, and it waits for the list that has the artist in it
        await refresh()
        router.replace(toSong(saved.id))
      }
    } catch (error) {
      if (error.problems) showProblems(formRef.current, error.problems)
      else if (error.status) setFailure(error.message)
      else toastError(error)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className={styles.maker}>
      <form ref={formRef} className={styles.maker__form} onSubmit={save} noValidate>
        <div className={styles.maker__stage}>
          <PictureField
            picture={picture}
            label={form.picture ? 'Change the picture' : 'Add a picture'}
            error={errorOf('picture')}
            round
            actions={
              <>
                {ownUri && form.picture !== ownUri && (
                  <button type="button" onClick={() => set('picture', ownUri)}>
                    Use my profile picture
                  </button>
                )}
                {form.picture && (
                  <button type="button" onClick={() => set('picture', null)}>
                    Remove picture
                  </button>
                )}
              </>
            }
          >
            <SongCover song={{ artist: { name: values.name || '♪', picture: form.picture } }} large eager />
          </PictureField>
          <div>
            <p className={clsx(styles.maker__name, !values.name && styles['maker__name--empty'])}>{values.name || 'Your artist'}</p>
            <p className={styles.maker__line}>
              {styleById(form.style).label}, {labelOf(TONES, form.tone)} {labelOf(VOICES, form.voice)} voice
            </p>
          </div>
        </div>

        <div className={styles.maker__fields}>
          <header className={styles.maker__head}>
            <h1>{artist ? `Edit ${artist.name}` : isFirst ? 'First, make your artist' : 'Make another artist'}</h1>
            <p>{artist ? 'Songs that are already made keep the voice they have.' : 'Your songs go under its name. The voice is for the ones you make with AI.'}</p>
          </header>

          <TextField {...field('name')} label="Name" hint="Not the name of a real singer or band." maxLength={ARTIST_NAME_MAX} autoComplete="off" required />
          <Choices label="Voice" name="voice" choices={VOICES} value={form.voice} onChange={(id) => set('voice', id)} error={errorOf('voice')} />
          <Choices label="How it sounds" name="tone" choices={TONES} value={form.tone} onChange={(id) => set('tone', id)} error={errorOf('tone')} />
          <Choices label="Style" name="style" choices={STYLES} value={form.style} onChange={(id) => set('style', id)} error={errorOf('style')} />
          <TextField {...field('bio')} label="About the artist (optional)" multiline rows={2} maxLength={ARTIST_BIO_MAX} inputClassName={styles.maker__text} />
          <TipsTo owner={artist?.owner ?? wallet} value={form.tipsTo} onChange={(to) => set('tipsTo', to)} wallet={form.wallet} onWallet={(entered) => set('wallet', entered)} error={errorOf('wallet')} />

          {failure && (
            <p className={styles.maker__error} role="alert">
              {failure}
            </p>
          )}
          <div className={styles.maker__end}>
            <p className={styles.maker__note}>Everyone on Hup sees that you made this artist, and which of its songs are made with AI.</p>
            {artist && <MusicButton href={forSong ? toSong(artist.id) : '/music/yours'}>Cancel</MusicButton>}
            <MusicButton type="submit" strong busy={isSaving}>
              {artist ? 'Save' : 'Make artist'}
            </MusicButton>
          </div>
        </div>
      </form>
    </div>
  )
}
