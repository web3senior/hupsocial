'use client'

import { Activity, useSyncExternalStore } from 'react'
import { useSearchParams } from 'next/navigation'
import { MagicWandIcon, MicrophoneStageIcon, UploadSimpleIcon } from '@phosphor-icons/react'
import { SongListWaiting } from '@/components/music/SongList'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { useMine } from '@/hooks/useMusic'
import { isOver, whyNoSong, whyNoUpload } from '@/lib/music/allowance'
import { onSongStart, songStarts } from '@/lib/music/songDraft'
import MusicButton from '../../_components/MusicButton'
import Nothing from '../../_components/Nothing'
import ArtistForm from './ArtistForm'
import SongForm from './SongForm'
import UploadForm from './UploadForm'
import useSongFile from './useSongFile'
import styles from './Maker.module.scss'

const NO_MORE = {
  studio: { title: 'The studio is not ready', href: '/music', way: 'Listen to music' },
  closed: { title: 'Not open yet', href: '/music', way: 'Listen to music' },
}

const WAYS = [
  { value: 'ai', label: 'Make it with AI', icon: MagicWandIcon, id: 'way-ai', panelId: 'way-ai-form' },
  { value: 'upload', label: 'Upload a file', icon: UploadSimpleIcon, id: 'way-upload', panelId: 'way-upload-form' },
]

function NoMore({ title, href, way, children }) {
  return (
    <Nothing
      Icon={MicrophoneStageIcon}
      title={title}
      action={
        <MusicButton href={href} strong>
          {way}
        </MusicButton>
      }
    >
      {children}
    </Nothing>
  )
}

/**
 * The ways to a song, side by side. What is filled in on one side is still there after a look at the other.
 * @param {Object} props
 * @param {Object[]} props.ways One of them, or both.
 * @param {string} props.first The one that is open when the address names none.
 * @param {React.ReactNode} props.songForm
 * @param {Object} props.upload What UploadForm takes.
 */
function Ways({ ways, first, songForm, upload }) {
  const address = useSearchParams()
  // Up here, where a look at the other side does not end its work
  const song = useSongFile()
  const { why } = upload.allowance.uploads
  const forms = {
    ai: songForm,
    upload: why ? (
      <NoMore title="No room for another one" href="/music/yours" way="See your music">
        {whyNoUpload(upload.allowance)}
      </NoMore>
    ) : (
      <UploadForm {...upload} song={song} />
    ),
  }
  if (ways.length === 1) return forms[ways[0].value]

  const way = ways.find(({ value }) => value === address.get('way'))?.value ?? first
  const goTo = (value) => window.history.replaceState(null, '', `?${new URLSearchParams({ ...Object.fromEntries(address), way: value })}`)
  return (
    <div className={styles.ways}>
      <SegmentedControl as="tabs" label="Where the song comes from" options={ways} value={way} onChange={goTo} fullWidth className={styles.ways__choice} />
      {ways.map(({ value, id, panelId }) => (
        <Activity key={value} mode={value === way ? 'visible' : 'hidden'}>
          <div id={panelId} role="tabpanel" aria-labelledby={id}>
            {forms[value]}
          </div>
        </Activity>
      ))}
    </div>
  )
}

/** The form that is next: an artist first, then its songs, made here or brought from elsewhere. */
export default function MusicMaker({ artist: wanted, edit }) {
  const { artists, allowance, isLoading, error, refresh } = useMine()
  const start = useSyncExternalStore(onSongStart, songStarts, () => 0)

  if (error) {
    return (
      <Nothing Icon={MicrophoneStageIcon} title="Your music did not load" action={<MusicButton onClick={() => refresh()}>Try again</MusicButton>}>
        {error.message}
      </Nothing>
    )
  }
  if (isLoading || !allowance) return <SongListWaiting rows={5} />

  const edited = edit && artists.find(({ id }) => id === Number(edit))
  if (edited) return <ArtistForm key={edited.id} artist={edited} forSong={Boolean(wanted)} />

  const noMore = isOver(allowance) && <NoMore {...NO_MORE[allowance.why]}>{whyNoSong(allowance)}</NoMore>
  // Full is not shut: whoever has songs from elsewhere here is told how to make room
  const takesUploads = [null, 'used'].includes(allowance.uploads.why)
  if (noMore && !takesUploads) return noMore

  if (!artists.length || (wanted === 'new' && artists.length < allowance.artistsAllowed)) return <ArtistForm key="new" isFirst={!artists.length} />
  const artistId = artists.find(({ id }) => id === Number(wanted))?.id
  return (
    <Ways
      // The admin can have songs uploaded only, or made only
      ways={WAYS.filter(({ value }) => (value === 'ai' ? !noMore : takesUploads))}
      first={noMore ? 'upload' : 'ai'}
      // It keeps what is written in the draft, so another start or another singer in the address loses nothing
      songForm={noMore || <SongForm key={`${start} ${wanted}`} artists={artists} allowance={allowance} artistId={artistId} />}
      upload={{ artists, allowance, artistId }}
    />
  )
}
