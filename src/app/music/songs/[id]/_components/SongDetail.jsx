'use client'

import Link from 'next/link'
import clsx from 'clsx'
import { HandCoinsIcon, NotePencilIcon, PencilSimpleIcon, ShareNetworkIcon, SparkleIcon, StarIcon } from '@phosphor-icons/react'
import { editSong, featureSong, postAbout, tipArtist } from '@/components/music/askAbout'
import { lightClass, lightStyle } from '@/components/music/light'
import PlayButton from '@/components/music/PlayButton'
import SongHeart from '@/components/music/SongHeart'
import SongList from '@/components/music/SongList'
import SongMenu from '@/components/music/SongMenu'
import SongRecord from '@/components/music/SongRecord'
import SongWords from '@/components/music/SongWords'
import Profile from '@/components/Profile'
import { Share } from '@/components/ui/Share'
import { albumPath, artistPath, modelById, songPath } from '@/config/music'
import { SPOT } from '@/config/spots'
import { MUSIC_SPOTS, useMusicSession } from '@/hooks/useMusic'
import { SPOT_PRICE, spotDay, useSpotOffer } from '@/hooks/useSpots'
import { openPlayer, pressSong } from '@/lib/music/player'
import { useSongState } from '@/stores/useMusicStore'
import MusicButton from '../../../_components/MusicButton'
import styles from './SongDetail.module.scss'

const dayFormat = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const countFormat = new Intl.NumberFormat('en')

/**
 * One song: the record, its words, who made it, and more by the same artist.
 * @param {Object} props
 * @param {Object} props.song With its words.
 * @param {Object[]} props.more Other songs of the artist, which play on after it.
 */
export default function SongDetail({ song, more }) {
  const { wallet } = useMusicSession()
  const isOwn = wallet === song.owner
  const { isShut } = useSpotOffer(isOwn ? MUSIC_SPOTS : null)
  const state = useSongState(song.id)
  const model = modelById(song.model)
  const songs = [song, ...more]

  return (
    <article className={clsx(styles.song, lightClass)} style={lightStyle(song.id)}>
      <div className={styles.song__main}>
        <div className={styles.song__record}>
          <SongRecord song={song} songs={songs} onCover={openPlayer} priority>
            <div className={styles.song__about}>
              <h1>{song.title}</h1>
              <p>
                <Link href={artistPath(song.artist.id)}>
                  <bdi>{song.artist.name}</bdi>
                </Link>
                {song.album && (
                  <>
                    {' · '}
                    <Link href={albumPath(song.album.id)}>
                      <bdi>{song.album.title}</bdi>
                    </Link>
                  </>
                )}
              </p>
            </div>
          </SongRecord>
          <div className={styles.song__buttons}>
            <SongHeart song={song} counted className={styles.song__heart} />
            <PlayButton state={state} title={song.title} onPress={() => pressSong(song, songs)} size="large" />
            <SongMenu song={song} on="song" className={styles.song__more} />
          </div>
          {state === 'failed' && (
            <p className={styles.song__error} role="alert">
              This song could not be played. Press play to try again.
            </p>
          )}
        </div>

        <section className={styles.song__words} aria-labelledby="song-words">
          <h2 id="song-words">{song.words === null ? 'About the song' : 'Words'}</h2>
          <SongWords words={song.words} language={song.language} />
        </section>
      </div>

      <div className={styles.song__facts}>
        <div className={styles.song__made}>
          <span>Made by</span>
          <Profile creator={song.owner} variant="fullWithoutTime" />
        </div>
        <ul>
          {song.ai && (
            <li>
              <SparkleIcon size={14} weight="fill" aria-hidden="true" /> Made with AI{model && ` · ${model.name}`}
            </li>
          )}
          <li>
            {countFormat.format(song.plays)} {song.plays === 1 ? 'play' : 'plays'}
          </li>
          <li>Published {dayFormat.format(song.publishedAt * 1000)}</li>
          {isOwn && song.featuredUntil && (
            <li>
              <StarIcon size={14} weight="fill" aria-hidden="true" /> Featured until {spotDay(song.featuredUntil)}
            </li>
          )}
        </ul>
        <div className={styles.song__actions}>
          {isOwn ? (
            <>
              <MusicButton Icon={PencilSimpleIcon} onClick={() => editSong(song)}>
                Edit
              </MusicButton>
              {!isShut && (
                <MusicButton Icon={StarIcon} onClick={() => featureSong(song)}>
                  {song.featuredUntil ? `Feature ${SPOT.days} more days` : `Feature for ${SPOT_PRICE}`}
                </MusicButton>
              )}
            </>
          ) : (
            <MusicButton Icon={HandCoinsIcon} strong onClick={() => tipArtist(song.artist, song)}>
              Tip the artist
            </MusicButton>
          )}
          <MusicButton Icon={NotePencilIcon} onClick={() => postAbout(song)}>
            Post about it
          </MusicButton>
          <Share url={songPath(song.id)} title={`“${song.title}” by ${song.artist.name}`} copyLabel="Copy song link" copiedToast="Song link copied" trigger={<MusicButton Icon={ShareNetworkIcon}>Share</MusicButton>} />
        </div>
      </div>

      {more.length > 0 && (
        <section className={styles.song__others} aria-labelledby="song-others">
          <h2 id="song-others">More by {song.artist.name}</h2>
          <SongList songs={more} on="artist" />
        </section>
      )}
    </article>
  )
}
