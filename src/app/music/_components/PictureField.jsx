'use client'

/**
 * @file app/music/_components/PictureField.jsx
 * @description The picture of an artist, a song or an album in its form: a press on it, or a file
 * dropped on it, puts in another one.
 */

import { useState } from 'react'
import clsx from 'clsx'
import { CameraIcon } from '@phosphor-icons/react'
import useImageUpload from '@/app/communities/_components/useImageUpload'
import { Spinner } from '@/components/Loading'
import { PICTURE_MAX_BYTES, PICTURE_TYPES } from '@/config/music'
import styles from './PictureField.module.scss'

/**
 * Takes a picture, checks and uploads it.
 * @param {(uri: string) => void} onUploaded
 */
export function usePicture(onUploaded) {
  const { upload, isUploading, uploadError } = useImageUpload(onUploaded)
  const [refusal, setRefusal] = useState('')

  const pick = (file) => {
    const isKnown = PICTURE_TYPES.includes(file.type)
    if (!isKnown) setRefusal('Pick a PNG, JPEG or WebP picture.')
    else if (file.size > PICTURE_MAX_BYTES) setRefusal(`Pick a picture under ${PICTURE_MAX_BYTES / 1024 / 1024} MB.`)
    else {
      setRefusal('')
      upload(file)
    }
  }

  return { pick, isUploading, trouble: refusal || uploadError }
}

/**
 * @param {Object} props
 * @param {ReturnType<typeof usePicture>} props.picture
 * @param {string} props.label What a press does, for people who do not see it.
 * @param {string} [props.error] What the form found wrong with it.
 * @param {boolean} [props.round] A face.
 * @param {React.ReactNode} props.children What it looks like now.
 * @param {React.ReactNode} [props.actions] Buttons under it.
 */
export default function PictureField({ picture, label, error, round = false, children, actions }) {
  const { pick, isUploading, trouble } = picture
  return (
    <div className={styles.picture}>
      <label className={clsx(styles.picture__box, round && styles['picture__box--round'], isUploading && styles['picture__box--busy'])}>
        {children}
        <span className={styles.picture__badge} aria-hidden="true">
          {isUploading ? <Spinner size={18} color="currentColor" /> : <CameraIcon size={18} weight="bold" />}
        </span>
        <input
          type="file"
          name="picture"
          aria-label={label}
          accept={PICTURE_TYPES.join(',')}
          onChange={(event) => {
            const [file] = event.target.files
            // Picking the same picture again after an error has to count as a new pick
            event.target.value = ''
            if (file && !isUploading) pick(file)
          }}
        />
      </label>
      {actions && <div className={styles.picture__actions}>{actions}</div>}
      {(trouble || error) && (
        <p className={styles.picture__error} role="alert">
          {trouble || error}
        </p>
      )}
    </div>
  )
}
