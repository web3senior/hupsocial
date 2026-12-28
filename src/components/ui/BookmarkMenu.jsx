'use client'

import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowLeftIcon, BookmarkSimpleIcon, FolderSimpleIcon, FolderSimplePlusIcon, MinusCircleIcon } from '@phosphor-icons/react'
import { Menu, MenuGroup, MenuItem } from './Menu'
import TextField from './TextField'
import styles from './BookmarkMenu.module.scss'

const MAX_NAME_LENGTH = 100
// Long enough to see the check land on the folder just picked
const CHECK_SHOWN_MS = 220

const countFormat = new Intl.NumberFormat()

/**
 * What a post's bookmark button opens: where the post is saved, or can be, and a small form of its
 * own for a new folder. Goes inside a MenuPopover, which mounts it anew each time it opens.
 * @param {boolean} props.isSaved
 * @param {number|null} props.folderId The folder the post is in, null for none.
 * @param {Array<{id: number, name: string, post_count: number}>} [props.folders]
 * @param {boolean} [props.hasFoldersError]
 * @param {(folder: Object|null) => void} props.onPick
 * @param {(name: string) => Promise<Object>} props.onCreate Makes the folder; throws with a message to show.
 * @param {() => void} props.onRemove
 * @param {() => void} props.close
 */
export default function BookmarkMenu({ isSaved, folderId, folders = [], hasFoldersError = false, onPick, onCreate, onRemove, close }) {
  const [isNaming, setIsNaming] = useState(false)
  const newFolderRef = useRef(null)
  const nameRef = useRef(null)

  const pick = (folder) => {
    onPick(folder)
    setTimeout(close, CHECK_SHOWN_MS)
  }

  // Inside the tap, or a phone does not bring up its keyboard
  const openForm = () => {
    flushSync(() => setIsNaming(true))
    nameRef.current?.focus()
  }

  const leaveForm = () => {
    flushSync(() => setIsNaming(false))
    newFolderRef.current?.focus()
  }

  if (isNaming) {
    return (
      <NewFolderForm
        nameRef={nameRef}
        onBack={leaveForm}
        onCreate={async (name) => {
          const folder = await onCreate(name)
          close()
          onPick(folder)
        }}
      />
    )
  }

  return (
    <Menu label={isSaved ? 'Saved post' : 'Save post'} onClose={close}>
      <MenuGroup label={isSaved ? 'Saved in' : 'Save to'}>
        <MenuItem icon={BookmarkSimpleIcon} checked={isSaved && !folderId} onClick={() => pick(null)}>
          Saved posts
        </MenuItem>
        {folders.map((folder) => (
          <MenuItem
            key={folder.id}
            icon={FolderSimpleIcon}
            checked={isSaved && folder.id === folderId}
            meta={countFormat.format(Number(folder.post_count) || 0)}
            title={folder.name}
            onClick={() => pick(folder)}
          >
            {folder.name}
          </MenuItem>
        ))}
        {hasFoldersError && <p className={styles.note}>Your folders could not be loaded.</p>}
      </MenuGroup>

      <MenuGroup>
        <MenuItem ref={newFolderRef} icon={FolderSimplePlusIcon} onClick={openForm}>
          New folder
        </MenuItem>
        {isSaved && (
          <MenuItem
            icon={MinusCircleIcon}
            danger
            onClick={() => {
              close()
              onRemove()
            }}
          >
            Remove from saved
          </MenuItem>
        )}
      </MenuGroup>
    </Menu>
  )
}

function NewFolderForm({ nameRef, onBack, onCreate }) {
  const [name, setName] = useState('')
  const [error, setError] = useState(null)
  const [isCreating, setIsCreating] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName || isCreating) return
    setIsCreating(true)
    try {
      await onCreate(trimmedName)
    } catch (err) {
      setError(err.message)
      setIsCreating(false)
    }
  }

  return (
    <form className={styles.form} aria-label="New folder" onSubmit={submit}>
      <header className={styles.form__header}>
        <button type="button" className={styles.form__back} onClick={onBack} aria-label="Back">
          <ArrowLeftIcon size={18} aria-hidden="true" />
        </button>
        <p className={styles.form__title}>New folder</p>
      </header>
      <TextField
        ref={nameRef}
        label="Folder name"
        value={name}
        error={error}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => {
          setName(event.target.value)
          setError(null)
        }}
      />
      <button type="submit" className={styles.form__submit} disabled={!name.trim() || isCreating}>
        {isCreating ? 'Creating…' : 'Create folder'}
      </button>
    </form>
  )
}
