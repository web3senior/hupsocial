'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import clsx from 'clsx'
import { MagicWandIcon, MusicNotesPlusIcon } from '@phosphor-icons/react'
import { lightClass, lightStyle } from '@/components/music/light'
import RecordDeck from '@/components/music/RecordDeck'
import { toast } from '@/components/NextToast'
import SegmentedControl from '@/components/ui/SegmentedControl'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { languageById, modelById, SONG_IDEA_MAX, SONG_MODELS, SONG_TITLE_MAX, SONG_WORDS_MAX, soundOf, styleById } from '@/config/music'
import { MUSIC_URL, toastError, useMine, useMusicSession } from '@/hooks/useMusic'
import { inDollars, whyNoSong } from '@/lib/music/allowance'
import { checkIdea, checkSong } from '@/lib/music/rules'
import { keepSongDraft, readSongDraft } from '@/lib/music/songDraft'
import { LANGUAGE_CHOICES, ownLanguage } from '../../_components/languages'
import MusicButton from '../../_components/MusicButton'
import { saySong } from '../../_components/MusicDoor'
import useChecked from '../../_components/useChecked'
import ModelField from './ModelField'
import PaySong from './PaySong'
import Singers from './Singers'
import styles from './Maker.module.scss'

const WRITERS = [
  { value: 'hup', label: 'Hup writes' },
  { value: 'own', label: 'My own words' },
  { value: 'none', label: 'No singing' },
]
const EMPTY = { idea: '', title: '', language: 'en', words: '', writer: 'hup', model: SONG_MODELS[0].id }
const nothing = () => {}
const standing = () => 0

/** What was being written before, unless its music model is gone by now. */
const readDraft = () => {
  const draft = readSongDraft()
  return { ...draft, model: modelById(draft?.model)?.id ?? EMPTY.model }
}

const check = (form) => checkSong({ ...form, words: form.writer === 'none' ? null : form.words })

/**
 * Makes a song: who sings it, its language and its words, written by Hup or by the person.
 * Nothing is made and nothing is paid before the last button, and what is written stays until then.
 */
export default function SongForm({ artists, allowance, artistId }) {
  const router = useRouter()
  const formRef = useRef(null)
  const ideaRef = useRef(null)
  const titleRef = useRef(null)
  const { request } = useMusicSession()
  const { refresh } = useMine()
  const { form, set, fill, field, values, problems, showProblems } = useChecked(() => ({ ...EMPTY, language: ownLanguage(), ...readDraft() }), check)
  const [singer, setSinger] = useState(() => artists.find(({ id }) => id === (artistId ?? readSongDraft()?.artistId))?.id ?? artists[0].id)
  const [ideaError, setIdeaError] = useState('')
  const [isWriting, setIsWriting] = useState(false)
  const [isMaking, setIsMaking] = useState(false)
  const [failure, setFailure] = useState('')
  // The song as it is being paid for
  const [paying, setPaying] = useState(null)
  const made = useRef(false)

  useEffect(() => {
    if (!made.current) keepSongDraft(form.idea || form.title || form.words ? { ...form, artistId: singer } : null)
  }, [form, singer])

  const artist = artists.find(({ id }) => id === singer) ?? artists[0]
  const language = languageById(form.language)
  const sings = form.writer !== 'none'
  // Hup's words are shown once there are some to read
  const hasWords = sings && (form.writer === 'own' || Boolean(form.words))
  const wordsLeft = SONG_WORDS_MAX - Array.from(form.words).length
  const closed = whyNoSong(allowance)
  const price = allowance.prices[form.model]
  const isPaid = allowance.paid > 0

  const chooseWriter = (writer) => {
    // The page keeps its height: a shorter one could scroll everything away from under the finger
    formRef.current.style.minBlockSize = `${formRef.current.offsetHeight}px`
    set('writer', writer)
  }

  const say = (error) => (error.status ? setFailure(error.message) : toastError(error))

  const write = async () => {
    if (isWriting) return
    const wish = checkIdea(form)
    setIdeaError(wish.problems?.idea ?? '')
    if (wish.problems) return ideaRef.current?.focus()
    setFailure('')
    setIsWriting(true)
    try {
      const written = await request(`${MUSIC_URL}/words`, { method: 'POST', body: { artistId: artist.id, ...wish.values } })
      if (!written) return
      fill({ title: written.title, words: written.words })
      requestAnimationFrame(() => titleRef.current?.focus())
    } catch (error) {
      if (error.problems?.idea) setIdeaError(error.problems.idea)
      else say(error)
    } finally {
      setIsWriting(false)
    }
  }

  const refuse = (error) => {
    if (error.problems) showProblems(formRef.current, error.problems)
    else say(error)
    // What can be made, what it costs or what is paid may have changed in the meantime
    if ([402, 403, 409].includes(error.status)) refresh()
  }

  const leaveFor = async (songId) => {
    made.current = true
    keepSongDraft(null)
    await refresh()
    router.push(`/music/yours?song=${songId}`)
  }

  const make = async (event) => {
    event.preventDefault()
    if (isMaking || isWriting) return
    // Return in the idea means: write it
    if (sings && !hasWords) return write()
    setFailure('')
    if (problems) return showProblems(formRef.current)
    if (!isPaid) return setPaying({ artist, values })

    setIsMaking(true)
    try {
      const song = await request(`${MUSIC_URL}/songs`, { method: 'POST', body: { artistId: artist.id, ...values } })
      if (!song) return
      await leaveFor(song.id)
    } catch (error) {
      refuse(error)
    } finally {
      setIsMaking(false)
    }
  }

  const paid = async (answer) => {
    // The form has nothing to show for it: the song goes on without this page
    if (!answer) {
      toast('Payment sent. Your song is started once Hup has seen it, at the latest when you open Music again.', 'info')
      return router.push('/music/yours')
    }
    if (answer.songId) return leaveFor(answer.songId)
    setFailure(saySong(answer))
    await refresh()
  }

  return (
    <div className={styles.maker}>
      <form ref={formRef} className={styles.maker__form} onSubmit={make} noValidate>
        <div className={clsx(styles.maker__stage, lightClass)} style={lightStyle()}>
          <div className={styles.maker__deck}>
            <RecordDeck song={{ title: values.title || 'Your song', artist }} out={Boolean(values.title)} playing={isMaking || isWriting} progress={0} read={standing} priority onPlay={nothing} onPause={nothing} onCover={nothing} onHold={nothing} onLetGo={nothing} />
          </div>
          <div>
            <p className={clsx(styles.maker__name, !values.title && styles['maker__name--empty'])}>{values.title || 'Your song'}</p>
            <p className={styles.maker__line}>{artist.name}</p>
            <p className={styles.maker__line}>{sings ? soundOf(artist) : `${styleById(artist.style).label}, no singing`}</p>
            <Link href={`/music/create?edit=${artist.id}&artist=${artist.id}`} className={styles.maker__change}>
              {sings ? 'Change voice' : 'Change style'}
            </Link>
          </div>
        </div>

        <div className={styles.maker__fields}>
          <header className={styles.maker__head}>
            <h1>Make a song</h1>
          </header>

          <Singers label="Who sings it" artists={artists} value={artist.id} onChange={setSinger} />

          <div className={styles.maker__part}>
            <p className={styles.maker__label}>Words</p>
            <SegmentedControl label="Who writes the words" options={WRITERS} value={form.writer} onChange={chooseWriter} fullWidth />

            {sings && <SelectField {...field('language')} label="Language" options={LANGUAGE_CHOICES} hint={language.sure ? undefined : `${language.name} is new to the singer, so some words may come out wrong.`} />}

            {form.writer === 'hup' && (
              <>
                <TextField
                  ref={ideaRef}
                  name="idea"
                  label="What is it about?"
                  placeholder="The first snow, seen from a night bus"
                  value={form.idea}
                  onChange={(event) => {
                    set('idea', event.target.value)
                    setIdeaError('')
                  }}
                  error={ideaError}
                  multiline
                  rows={3}
                  maxLength={SONG_IDEA_MAX}
                  dir="auto"
                  inputClassName={clsx(styles.maker__text, styles['maker__text--idea'])}
                />
                <MusicButton Icon={MagicWandIcon} strong={!hasWords} busy={isWriting} onClick={write}>
                  {isWriting ? 'Writing' : hasWords ? 'Write it again' : 'Write the words'}
                </MusicButton>
              </>
            )}
          </div>

          {(!sings || hasWords) && (
            <div className={styles.maker__part}>
              <TextField {...field('title')} ref={titleRef} label="Title" maxLength={SONG_TITLE_MAX} autoComplete="off" dir="auto" required />
              {sings && (
                <TextField
                  {...field('words')}
                  label="Words to sing"
                  hint={wordsLeft < 200 ? (wordsLeft < 0 ? `${-wordsLeft} letters too many` : `${wordsLeft} letters left`) : 'Change anything you like. [Verse] and [Chorus] are not sung, they tell the singer what comes.'}
                  multiline
                  rows={12}
                  dir="auto"
                  lang={form.language}
                  inputClassName={clsx(styles.maker__text, styles['maker__text--words'])}
                  required
                />
              )}
            </div>
          )}

          <ModelField value={form.model} onChange={(id) => set('model', id)} prices={allowance.prices} note={isPaid ? 'You have paid for this one already.' : 'You pay for each song you make. Writing the words is free.'} />

          {(failure || closed) && (
            <p className={styles.maker__error} role="alert">
              {failure || `${closed} Your words stay here.`}
            </p>
          )}
          {(!sings || hasWords) && (
            <div className={styles.maker__end}>
              <p className={styles.maker__note}>
                It takes about a minute, and only you hear it until you publish it.
              </p>
              <MusicButton type="submit" Icon={MusicNotesPlusIcon} strong busy={isMaking} disabled={Boolean(closed)}>
                {isMaking ? 'Starting' : isPaid ? 'Make the song' : `Make it for ${inDollars(price)}`}
              </MusicButton>
            </div>
          )}
        </div>
      </form>
      {paying && <PaySong song={paying} priceUsd={price} onPaid={paid} onRefused={refuse} onExited={() => setPaying(null)} />}
    </div>
  )
}
