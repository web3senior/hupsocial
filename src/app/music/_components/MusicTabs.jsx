'use client'

import { CompassIcon, HeartIcon, MicrophoneStageIcon, MusicNotesPlusIcon } from '@phosphor-icons/react'
import SectionTabs from '@/components/ui/SectionTabs'
import { useMayAdd } from './MusicDoor'
import MusicButton from './MusicButton'
import styles from './MusicTabs.module.scss'

const ICONS = { discover: CompassIcon, liked: HeartIcon, yours: MicrophoneStageIcon }

/** The line over the music pages: where to go, the page's own tools, and the way to a new song. */
export default function MusicTabs({ children }) {
  const mayAdd = useMayAdd()
  return (
    <SectionTabs section="music" width="large" icons={ICONS} className={styles.tabs}>
      {children}
      {mayAdd && (
        <MusicButton href="/music/create" Icon={MusicNotesPlusIcon} strong className={styles.tabs__make} aria-label="Add a song">
          <span>Add a song</span>
        </MusicButton>
      )}
    </SectionTabs>
  )
}
