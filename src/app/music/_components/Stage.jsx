import clsx from 'clsx'
import { PencilSimpleIcon } from '@phosphor-icons/react'
import { lightClass, lightStyle } from '@/components/music/light'
import SongCover from '@/components/music/SongCover'
import MusicButton from './MusicButton'
import styles from './Stage.module.scss'

/** Classes for what stands on a stage: the big play button, other buttons, and those with only a sign. */
export const onStage = { play: styles.play, button: styles.button, tool: styles.tool, brief: styles.brief }

/**
 * For the one who made what the stage is about, in its corner.
 * @param {Object} props
 * @param {string} props.name What it is that can be edited.
 * @param {string} [props.href]
 * @param {() => void} [props.onClick]
 */
export function StageEdit({ name, ...rest }) {
  return (
    <MusicButton Icon={PencilSimpleIcon} aria-label={`Edit ${name}`} className={clsx(styles.button, styles.edit)} {...rest}>
      <span className={styles.edit__word}>Edit</span>
    </MusicButton>
  )
}

/**
 * The top of a music page. It keeps its dark in both themes, goes to the edges of the card, and is lit
 * by the picture of what it is about.
 * @param {Object} props
 * @param {Object} [props.song] Whose picture and colours light it, as SongCover takes it.
 * @param {Object} [props.light] Other colours for it, `--glow` and `--accent`.
 * @param {React.ReactNode} props.side What stands beside the words: a record, a face.
 * @param {boolean} [props.record] It is a record, on the far side of the words.
 * @param {React.ReactNode} props.kind A line over the title: what this is.
 * @param {React.ReactNode} props.title
 * @param {'h1' | 'h2'} [props.heading]
 * @param {React.ReactNode} props.facts The line under it.
 * @param {React.ReactNode} [props.edit] A StageEdit, for its owner.
 * @param {React.ReactNode} props.children What to do with it.
 */
export default function Stage({ song, light = lightStyle(song?.id), side, record = false, kind, title, heading: Heading = 'h2', facts, edit, children, ...rest }) {
  return (
    <header className={clsx(styles.stage, lightClass)} style={light} {...rest}>
      {song && <SongCover song={song} eager className={styles.stage__back} />}
      <div className={clsx(styles.stage__set, record && styles['stage__set--record'])}>
        <div className={styles.stage__side}>{side}</div>
        <div className={styles.stage__words}>
          <p className={styles.stage__kind}>{kind}</p>
          <Heading className={styles.stage__title}>{title}</Heading>
          <p className={styles.stage__facts}>{facts}</p>
          <div className={styles.stage__actions}>{children}</div>
        </div>
      </div>
      {edit}
    </header>
  )
}
