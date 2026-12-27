'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { toast } from '@/components/NextToast'
import DialogSheet from '@/components/ui/DialogSheet'
import { MUSIC_URL, toastError, useMusicRefresh, useMusicSession } from '@/hooks/useMusic'
import { spotDay } from '@/hooks/useSpots'
import { closePlayer } from '@/lib/music/player'
import { currentSong } from '@/lib/music/queue'
import { useMusicStore } from '@/stores/useMusicStore'
import MusicButton from '../../_components/MusicButton'
import styles from './RemoveDialog.module.scss'

/** What is lost besides a song that has a paid spot. */
const lostSpot = ({ featuredUntil }) => (featuredUntil ? `Its featured spot, paid until ${spotDay(featuredUntil)}, goes with it. ` : '')

/**
 * Asks before a song, an album, or an artist with everything it has, goes for good. `openSong(song)`,
 * `openAlbum(album)`, `openArtist(artist, songs)`.
 */
const RemoveDialog = forwardRef(function RemoveDialog(_, ref) {
  const sheetRef = useRef(null)
  const { request } = useMusicSession()
  const refresh = useMusicRefresh()
  const [asked, setAsked] = useState(null)
  const [isRemoving, setIsRemoving] = useState(false)

  useImperativeHandle(ref, () => {
    const open = (next) => {
      setAsked(next)
      sheetRef.current?.open()
    }
    return {
      openSong: (song) =>
        open({
          name: song.title,
          url: `${MUSIC_URL}/songs/${song.id}`,
          isGone: ({ id }) => id === song.id,
          text: `${song.status === 'published' ? 'Nobody can hear it any more, and posts about it lose their record. ' : ''}${lostSpot(song)}This cannot be undone.`,
        }),
      openAlbum: (album) => open({ name: album.title, url: `${MUSIC_URL}/albums/${album.id}`, isGone: () => false, text: 'Its songs stay, only the album goes. This cannot be undone.' }),
      openArtist: (artist, songs) => {
        const count = songs.length
        const lost = [count > 0 && (count === 1 ? 'Its song goes with it.' : `Its ${count} songs and their albums go with it.`), songs.some(({ featuredUntil }) => featuredUntil) && 'So does a featured spot that is still paid for.']
        open({
          name: artist.name,
          url: `${MUSIC_URL}/artists/${artist.id}`,
          isGone: (song) => song.artist.id === artist.id,
          text: [...lost, 'This cannot be undone.'].filter(Boolean).join(' '),
        })
      },
    }
  })

  const close = () => sheetRef.current?.close()

  const remove = async () => {
    if (isRemoving) return
    setIsRemoving(true)
    try {
      await request(asked.url, { method: 'DELETE' })
      const playing = currentSong(useMusicStore.getState().queue)
      if (playing && asked.isGone(playing)) closePlayer()
      close()
      toast(`${asked.name} is deleted`, 'success')
      await refresh()
    } catch (error) {
      toastError(error)
    } finally {
      setIsRemoving(false)
    }
  }

  return (
    <DialogSheet ref={sheetRef} lightDismiss aria-label={`Delete ${asked?.name ?? ''}`}>
      <DialogSheet.Header title={`Delete ${asked?.name ?? ''}?`} />
      <DialogSheet.Body>
        <p className={styles.text}>{asked?.text}</p>
        <div className={styles.actions}>
          <MusicButton onClick={close}>Keep it</MusicButton>
          <MusicButton danger busy={isRemoving} onClick={remove}>
            Delete
          </MusicButton>
        </div>
      </DialogSheet.Body>
    </DialogSheet>
  )
})

export default RemoveDialog
