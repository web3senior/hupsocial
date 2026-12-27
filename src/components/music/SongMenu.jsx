'use client'

/**
 * @file components/music/SongMenu.jsx
 * @description What can be done with a song besides playing it.
 */

import { forwardRef } from 'react'
import { FlagIcon, HandCoinsIcon, HeartIcon, LinkSimpleIcon, MicrophoneStageIcon, MusicNotesIcon, NotePencilIcon, PencilSimpleIcon, PlaylistIcon, QueueIcon, StarIcon, VinylRecordIcon } from '@phosphor-icons/react'
import { toast } from '@/components/NextToast'
import { albumPath, artistPath, songPath } from '@/config/music'
import { SPOT } from '@/config/spots'
import { MUSIC_SPOTS, useMusicSession, useSongLike } from '@/hooks/useMusic'
import { SPOT_PRICE, useSpotOffer } from '@/hooks/useSpots'
import { queueSong, shutPlayer } from '@/lib/music/player'
import { copyLink, editSong, featureSong, postAbout, reportAbout, tipArtist } from './askAbout'
import MusicMenu, { MenuGroup, MenuRow } from './MusicMenu'

function SongRows({ song, on, own, unlisted }) {
  const { wallet } = useMusicSession()
  const { liked, toggle } = useSongLike(song)
  const isOwn = wallet === song.owner
  const { isShut } = useSpotOffer(isOwn && !unlisted ? MUSIC_SPOTS : null)
  const queue = (next) => {
    // With nothing in the player it plays at once, which needs no words
    if (queueSong(song, { next })) toast(next ? `“${song.title}” plays next.` : `“${song.title}” is in the queue.`, 'success')
  }

  return (
    <>
      <MenuGroup>
        <MenuRow Icon={QueueIcon} label="Play next" onPress={() => queue(true)} />
        <MenuRow Icon={PlaylistIcon} label="Add to queue" onPress={() => queue(false)} />
        {!unlisted && <MenuRow Icon={HeartIcon} label={liked ? 'Remove like' : 'Like'} on={liked} onPress={toggle} />}
      </MenuGroup>
      {!unlisted && (
        <>
          <MenuGroup>
            {on !== 'song' && <MenuRow Icon={MusicNotesIcon} label="Go to song" href={songPath(song.id)} />}
            {on !== 'album' && song.album && <MenuRow Icon={VinylRecordIcon} label="Go to album" href={albumPath(song.album.id)} />}
            {on !== 'artist' && <MenuRow Icon={MicrophoneStageIcon} label="Go to artist" href={artistPath(song.artist.id)} />}
          </MenuGroup>
          <MenuGroup>
            {!isOwn && <MenuRow Icon={HandCoinsIcon} label="Tip the artist" onPress={() => tipArtist(song.artist, song)} />}
            <MenuRow
              Icon={NotePencilIcon}
              label="Post about it"
              onPress={() => {
                shutPlayer()
                postAbout(song)
              }}
            />
            <MenuRow Icon={LinkSimpleIcon} label="Copy link" onPress={() => copyLink(songPath(song.id), 'Song link copied.')} />
          </MenuGroup>
        </>
      )}
      <MenuGroup>
        {isOwn ? (
          <>
            <MenuRow
              Icon={PencilSimpleIcon}
              label="Edit"
              onPress={() => {
                shutPlayer()
                editSong(song)
              }}
            />
            {!unlisted && !isShut && (
              <MenuRow
                Icon={StarIcon}
                label={song.featuredUntil ? `Feature ${SPOT.days} more days` : `Feature for ${SPOT_PRICE}`}
                onPress={() => {
                  shutPlayer()
                  featureSong(song)
                }}
              />
            )}
            {own}
          </>
        ) : (
          <MenuRow Icon={FlagIcon} label="Report" danger onPress={() => reportAbout({ kind: 'song', subject: song.id, title: `Report “${song.title}”` })} />
        )}
      </MenuGroup>
    </>
  )
}

/**
 * @param {Object} props
 * @param {Object} props.song
 * @param {'song' | 'album' | 'artist'} [props.on] The page this menu stands on, which needs no link to itself.
 * @param {React.ReactNode} [props.own] More lines, MenuRow each, for the one who made the song.
 * @param {boolean} [props.unlisted] The song is not out, so only its maker can do something with it.
 * @param {string} [props.placement]
 * @param {string} [props.className]
 */
const SongMenu = forwardRef(function SongMenu({ song, on, own, unlisted = false, placement, className }, ref) {
  return (
    <MusicMenu ref={ref} title={song.title} line={song.artist.name} cover={song} placement={placement} className={className}>
      <SongRows song={song} on={on} own={own} unlisted={unlisted} />
    </MusicMenu>
  )
})

export default SongMenu
