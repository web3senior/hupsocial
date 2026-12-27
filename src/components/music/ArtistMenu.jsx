'use client'

/**
 * @file components/music/ArtistMenu.jsx
 * @description What can be done with an artist besides listening to it.
 */

import { FlagIcon, HandCoinsIcon, LinkSimpleIcon, MicrophoneStageIcon, PencilSimpleIcon } from '@phosphor-icons/react'
import { artistPath, styleById } from '@/config/music'
import { copyLink, reportAbout, showTips, tipArtist } from './askAbout'
import MusicMenu, { MenuGroup, MenuRow } from './MusicMenu'

/**
 * @param {Object} props
 * @param {Object} props.artist
 * @param {boolean} [props.isMine] The viewer made it.
 * @param {string} [props.placement]
 * @param {string} [props.className]
 */
export default function ArtistMenu({ artist, isMine = false, placement, className }) {
  return (
    <MusicMenu title={artist.name} line={styleById(artist.style).label} cover={{ artist }} round placement={placement} className={className}>
      <MenuGroup>
        {!isMine && <MenuRow Icon={HandCoinsIcon} label="Tip the artist" onPress={() => tipArtist(artist)} />}
        <MenuRow Icon={LinkSimpleIcon} label="Copy link" onPress={() => copyLink(artistPath(artist.id), 'Artist link copied.')} />
      </MenuGroup>
      {isMine ? (
        <MenuGroup>
          <MenuRow Icon={PencilSimpleIcon} label="Edit" href={`/music/create?edit=${artist.id}`} />
          <MenuRow Icon={HandCoinsIcon} label="Its tips" onPress={() => showTips(artist)} />
          <MenuRow Icon={MicrophoneStageIcon} label="Your music" href="/music/yours" />
        </MenuGroup>
      ) : (
        <MenuGroup>
          <MenuRow Icon={FlagIcon} label="Report" danger onPress={() => reportAbout({ kind: 'artist', subject: artist.id, title: `Report ${artist.name}` })} />
        </MenuGroup>
      )}
    </MusicMenu>
  )
}
