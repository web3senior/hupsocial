'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { ImageIcon, XCircleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from '@/lib/launchpad/images'
import styles from './PicturePicker.module.scss'

/**
 * The coin's picture: pick a file, it is pinned to IPFS through
 * api/v1/upload, and the gateway URL goes into the draft. Raster only, under 5 MB.
 */
export default function PicturePicker({ value, disabled, onChange }) {
  const inputRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const { data: status } = useSWR('/api/v1/launchpad/upload', fetchData)
  const off = status && !status.enabled

  const pick = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!IMAGE_TYPES.includes(file.type)) return toast('Use a PNG, JPEG, WebP or GIF', 'error')
    if (file.size > MAX_IMAGE_BYTES) return toast('The picture must be under 5 MB', 'error')

    setUploading(true)
    try {
      const form = new FormData()
      form.append('file', file)
      const response = await fetch('/api/v1/launchpad/upload', { method: 'POST', body: form })
      const body = await response.json().catch(() => null)
      if (!body?.success) throw new Error(body?.error || 'The upload failed')
      onChange(body.data.url)
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className={styles.picker}>
      <button
        type="button"
        className={clsx(styles.picker__well, value && styles['picker__well--filled'])}
        disabled={disabled || uploading || off}
        onClick={() => inputRef.current?.click()}
        aria-label={value ? 'Replace the picture' : 'Add a picture'}
      >
        {uploading ? (
          <Spinner size={20} color="currentColor" label="Uploading" />
        ) : value ? (
          <img src={value} alt="" />
        ) : (
          <ImageIcon size={26} aria-hidden="true" />
        )}
      </button>

      <div className={styles.picker__text}>
        <strong>Picture</strong>
        <span>
          {off
            ? 'Uploads are off: set FILEBASE_IPFS_RPC_TOKEN or PINATA_JWT on the server.'
            : uploading
              ? 'Pinning to IPFS…'
              : 'PNG, JPEG, WebP or GIF, under 5 MB. Square looks best; it is pinned to IPFS.'}
        </span>
        {value && !disabled && (
          <button type="button" className={styles.picker__remove} onClick={() => onChange('')}>
            <XCircleIcon size={14} aria-hidden="true" /> Remove
          </button>
        )}
      </div>

      <input ref={inputRef} type="file" accept={IMAGE_TYPES.join(',')} hidden onChange={pick} />
    </div>
  )
}
