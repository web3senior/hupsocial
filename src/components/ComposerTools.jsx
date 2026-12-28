'use client'

import { useRef } from 'react'
import clsx from 'clsx'
import { CalendarDotsIcon, CheckIcon, GifIcon, ImageIcon, MicrophoneIcon, MonitorPlayIcon, PlusIcon, TextBIcon, TextItalicIcon } from '@phosphor-icons/react'
import EmojiPicker from '@/components/EmojiPicker'
import NativePopover from '@/components/ui/NativePopover'
import useToolbarFocus from '@/hooks/useToolbarFocus'
import styles from './ComposerTools.module.scss'

// A tap on a tool must not take the caret out of the text
const keepCaret = (event) => event.preventDefault()

function Tool({ icon: Icon, label, weight, className, ...rest }) {
  return (
    <button type="button" className={className} title={label} aria-label={label} onMouseDown={keepCaret} {...rest}>
      <Icon size={22} weight={weight} aria-hidden="true" />
    </button>
  )
}

/**
 * The composer's one tool row, docked under the text and acting on whichever part of a thread has
 * the caret. The + sits in the exact middle whatever stands on either side of it.
 * @param {Object} props
 * @param {boolean} props.disabled
 * @param {(kind: 'image'|'video'|'audio') => void} props.onFile
 * @param {() => void} props.onGif
 * @param {(tag: 'strong'|'em') => void} props.onFormat
 * @param {(text: string) => void} props.onEmoji
 * @param {Array<{key: string, icon: Function, label: string, hint: string, attached: boolean}>} props.attachOptions No + without any.
 * @param {(key: string) => void} props.onAttach
 * @param {string} [props.attachNote] A line above the attach options.
 * @param {() => void} [props.onSchedule] No calendar without it.
 * @param {boolean} [props.isScheduled]
 */
export default function ComposerTools({ disabled, onFile, onGif, onFormat, onEmoji, attachOptions, onAttach, attachNote, onSchedule, isScheduled }) {
  const barRef = useRef(null)
  useToolbarFocus(barRef)
  const hasAttach = attachOptions.length > 0

  return (
    <div ref={barRef} className={clsx(styles.tools, !hasAttach && styles['tools--plain'])} role="toolbar" focusgroup="toolbar wrap" aria-label="Post tools">
      <div className={styles.tools__group} role="group" aria-label="Media">
        <Tool icon={ImageIcon} label="Add image" onClick={() => onFile('image')} disabled={disabled} />
        <Tool icon={MonitorPlayIcon} label="Add video" onClick={() => onFile('video')} disabled={disabled} />
        <Tool icon={GifIcon} label="Add GIF" onClick={onGif} disabled={disabled} />
        <Tool icon={MicrophoneIcon} label="Add audio" onClick={() => onFile('audio')} disabled={disabled} />
      </div>

      {hasAttach && (
        <div className={styles.tools__middle}>
          <NativePopover
            placement="top"
            className={styles.attach}
            trigger={
              <button type="button" className={styles.tools__add} title="Attach" aria-label="Attach something to this post" onMouseDown={keepCaret} disabled={disabled}>
                <PlusIcon size={22} weight="bold" aria-hidden="true" />
              </button>
            }
          >
            {({ close }) => (
              <div focusgroup="none">
                {attachNote && <p className={styles.attach__note}>{attachNote}</p>}
                <ul className={styles.attach__grid}>
                  {attachOptions.map(({ key, icon: Icon, label, hint, attached }) => (
                    <li key={key}>
                      <button
                        type="button"
                        className={styles.option}
                        data-kind={key}
                        title={hint}
                        aria-disabled={attached || undefined}
                        onClick={() => {
                          if (attached) return
                          close()
                          onAttach(key)
                        }}
                      >
                        <span className={styles.option__icon}>
                          <Icon size={24} weight="duotone" aria-hidden="true" />
                          {attached && (
                            <span className={styles.option__check}>
                              <CheckIcon size={12} weight="bold" role="img" aria-label="Attached" />
                            </span>
                          )}
                        </span>
                        <span className={styles.option__label}>{label}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </NativePopover>
        </div>
      )}

      <div className={styles.tools__group} role="group" aria-label="Text and time">
        <Tool icon={TextBIcon} label="Bold" onClick={() => onFormat('strong')} disabled={disabled} />
        <Tool icon={TextItalicIcon} label="Italic" onClick={() => onFormat('em')} disabled={disabled} />
        <EmojiPicker onSelect={onEmoji} disabled={disabled} />
        {onSchedule && (
          <Tool
            icon={CalendarDotsIcon}
            weight={isScheduled ? 'fill' : 'regular'}
            label={isScheduled ? 'Change schedule' : 'Schedule'}
            className={clsx(isScheduled && styles['tools__tool--set'])}
            onClick={onSchedule}
            disabled={disabled}
          />
        )}
      </div>
    </div>
  )
}
