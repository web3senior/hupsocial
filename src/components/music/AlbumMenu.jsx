'use client'

/**
 * @file components/music/AlbumMenu.jsx
 * @description What can be done with an album besides playing it.
 */

import { forwardRef } from 'react'
import { FlagIcon, LinkSimpleIcon, MicrophoneStageIcon, PencilSimpleIcon, PlaylistIcon, VinylRecordIcon } from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import { albumPath, artistPath } from '@/config/music'
import { readAlbumSongs, toastError, useMusicSession } from '@/hooks/useMusic'
import { queueSong } from '@/lib/music/player'
import { copyLink, editAlbum, reportAbout } from './askAbout'
import MusicMenu, { MenuGroup, MenuRow } from './MusicMenu'

function AlbumRows({ album, on, own }) {
  const { wallet } = useMusicSession()
  const isOut = album.songs > 0

  const queue = async () => {
    try {
      const songs = await readAlbumSongs(album.id)
      // With nothing in the player the first one plays at once, which needs no words
      const isWaiting = songs.map((song) => queueSong(song))[0]
      if (isWaiting) toast(`“${album.title}” is in the queue.`, 'success')
    } catch (error) {
      toastError(error)
    }
  }

  return (
    <>
      {isOut && (
        <>
          <MenuGroup>
            <MenuRow Icon={PlaylistIcon} label="Add to queue" onPress={queue} />
          </MenuGroup>
          <MenuGroup>
            {on !== 'album' && <MenuRow Icon={VinylRecordIcon} label="Go to album" href={albumPath(album.id)} />}
            {on !== 'artist' && <MenuRow Icon={MicrophoneStageIcon} label="Go to artist" href={artistPath(album.artist.id)} />}
          </MenuGroup>
          <MenuGroup>
            <MenuRow Icon={LinkSimpleIcon} label="Copy link" onPress={() => copyLink(albumPath(album.id), 'Album link copied.')} />
          </MenuGroup>
        </>
      )}
      <MenuGroup>
        {wallet === album.owner ? (
          <>
            <MenuRow Icon={PencilSimpleIcon} label="Edit" onPress={() => editAlbum(album)} />
            {own}
          </>
        ) : (
          <MenuRow Icon={FlagIcon} label="Report" danger onPress={() => reportAbout({ kind: 'album', subject: album.id, title: `Report “${album.title}”` })} />
        )}
      </MenuGroup>
    </>
  )
}

/**
 * @param {Object} props
 * @param {Object} props.album
 * @param {'album' | 'artist'} [props.on] The page this menu stands on, which needs no link to itself.
 * @param {React.ReactNode} [props.own] More lines, MenuRow each, for the one who made it.
 * @param {string} [props.placement]
 * @param {string} [props.className]
 */
const AlbumMenu = forwardRef(function AlbumMenu({ album, on, own, placement, className }, ref) {
  const { id, title, picture, artist } = album
  return (
    <MusicMenu ref={ref} title={title} line={`Album by ${artist.name}`} cover={{ id, cover: picture, artist }} placement={placement} className={className}>
      <AlbumRows album={album} on={on} own={own} />
    </MusicMenu>
  )
})

export default AlbumMenu
