'use client'

import { useEffect, useRef, useState } from 'react'
import { readCoverPosition } from '@/lib/coverPosition'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { normalizeIpfsUri, readImageSize } from '@/lib/lsp3'

/* What a picture may weigh, in MB.
 *
 * Animated GIFs are the only avatars that come anywhere near it (the biggest one in our own users
 * table is 13.6MB), and they are the reason there is a ceiling at all rather than a smaller one. Past
 * 32MB the media cache stops holding an original, so every rung of the avatar ladder re-downloads the
 * whole picture on every cold instance; this sits above the real GIFs and well below that cliff.
 *
 * A cover is served at one width and never animated in a 26px circle, so for it this is simply the
 * largest photograph anyone sensibly uploads for a 1200px strip. */
const MAX_MB = { avatar: 16, cover: 8 }
const NAMES = { avatar: 'profile picture', cover: 'cover' }

/** The check the composer runs before a post. The save refuses a flagged picture anyway, and hearing
 *  that after signing would cost a second signature. */
async function checkPicture(ref, kind, signal) {
  const verdict = await fetch('/api/moderation/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ images: [ref] }),
    signal,
  })
    .then((response) => response.json())
    .catch(() => null)
  if (verdict?.rejected) throw new Error(`That ${NAMES[kind]} can’t be used on Hup.`)
  if (verdict?.unreadable?.length) throw new Error(`That ${NAMES[kind]} could not be checked. Try again in a moment, or pick a PNG, JPEG, GIF or WebP.`)
}

/**
 * The picture and the cover while they are being edited. What was picked waits here and goes up with
 * the save, once: a save that is tried again does not upload the same file a second time.
 * @param {object} profile
 */
export default function usePictures(profile) {
  const [avatar, setAvatar] = useState({ src: profile.profileImage || null, file: null })
  const [cover, setCover] = useState({ src: profile.profileHeader || null, file: null })
  const [startPosition] = useState(() => readCoverPosition(profile.profileHeaderPosition))
  const [position, setPosition] = useState(startPosition)
  /* A stored cover whose bytes have died looks like none, but a picture nobody can load is not its
     owner asking for it to go. */
  const [isCoverBroken, setIsCoverBroken] = useState(false)
  const shownUrls = useRef({})
  const uploads = useRef(new WeakMap())

  /* Shown from an object URL and not as base64: an animated GIF is the heaviest avatar there is, and
     as text it would weigh a third more, in one attribute. It holds the file until it is given back. */
  const showFile = (kind, file) => {
    URL.revokeObjectURL(shownUrls.current[kind])
    shownUrls.current[kind] = file ? URL.createObjectURL(file) : undefined
    return shownUrls.current[kind] ?? null
  }

  useEffect(() => {
    const urls = shownUrls.current
    return () => Object.values(urls).forEach((url) => URL.revokeObjectURL(url))
  }, [])

  /** @returns {string} Why this file can't be used, or ''. */
  const pick = (kind, file) => {
    if (file.type && !file.type.startsWith('image/')) return 'That file is not a picture. Pick a PNG, JPEG, GIF or WebP.'
    if (file.size > MAX_MB[kind] * 1024 * 1024) return `That picture is too large. A ${NAMES[kind]} can be ${MAX_MB[kind]} MB at most.`
    const next = { src: showFile(kind, file), file }
    if (kind === 'avatar') setAvatar(next)
    else {
      setCover(next)
      setIsCoverBroken(false)
    }
    return ''
  }

  const removeCover = () => {
    setCover({ src: showFile('cover', null), file: null })
    setIsCoverBroken(false)
  }

  const isCoverRemoved = Boolean(profile.profileHeader) && !cover.src

  /**
   * Uploads what was picked.
   * @param {{ signal: AbortSignal, onProgress: (share: number) => void }} options
   * @returns {Promise<{ avatar?: { uri: string, size: object }, cover?: { uri: string, size: object } }>}
   */
  const upload = async ({ signal, onProgress }) => {
    const waiting = Object.entries({ avatar: avatar.file, cover: cover.file }).filter(([, file]) => file && !uploads.current.has(file))
    const total = waiting.reduce((sum, [, file]) => sum + file.size, 0)
    const sent = {}

    await Promise.all(
      waiting.map(async ([kind, file]) => {
        const report = (share) => {
          sent[kind] = share * file.size
          onProgress(Object.values(sent).reduce((sum, bytes) => sum + bytes, 0) / total)
        }
        // An LSP3 image entry has to say how large the picture is, which is read from the file itself
        const [uploaded, size] = await Promise.all([uploadFileToIPFS(file, { signal, onProgress: report }), readImageSize(file)])
        if (!uploaded) throw new Error(`Your ${NAMES[kind]} could not be uploaded. Try again.`)
        const uri = normalizeIpfsUri(uploaded)
        await checkPicture(uri, kind, signal)
        uploads.current.set(file, { uri, size })
      }),
    )

    return {
      avatar: avatar.file ? uploads.current.get(avatar.file) : undefined,
      cover: cover.file ? uploads.current.get(cover.file) : undefined,
    }
  }

  return {
    avatarSrc: avatar.src,
    coverSrc: isCoverBroken ? null : cover.src,
    hasCover: Boolean(cover.src),
    isCoverRemoved,
    position,
    setPosition,
    pick,
    removeCover,
    markCoverBroken: () => setIsCoverBroken(true),
    isChanged: Boolean(avatar.file || cover.file) || isCoverRemoved || (Boolean(cover.src) && position !== startPosition),
    upload,
  }
}
