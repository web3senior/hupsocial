'use client'

import { useCallback } from 'react'
import { BookmarkSimpleIcon as BookmarkIcon } from '@phosphor-icons/react'
import useSWR, { useSWRConfig } from 'swr'
import { useConnection } from 'wagmi'
import { useClientMounted } from '@/hooks/useClientMount'
import { toast } from '@/components/NextToast'
import { getPostById } from '@/lib/api'
import { getBookmarkFoldersKey, getSavedListKeys, updateSavedList } from '@/lib/savedPostsKey'
import { openConnect } from '@/lib/connectDialog'
import BookmarkMenu from './BookmarkMenu'
import DialogSheet from './DialogSheet'
import { MenuPopover } from './Menu'
import Tooltip from './Tooltip'

const foldersFetcher = async (url) => {
  const res = await fetch(url)
  const body = await res.json()
  if (!res.ok || !body.success) throw new Error(body.error || 'Failed to load folders')
  return body.data
}

const NOT_SAVED = { isBookmarked: false, folderId: null, isProcessing: false }

// "View" on a toast opens the list the post went into
const viewAction = (folder) => ({ href: folder ? `/saved?folder=${folder.id}` : '/saved', action: 'View' })

/**
 * Bookmark Interaction Component
 * Bookmarks are offchain-only (see Hup.sol notice), so this simply toggles a DB row — no wallet signature required.
 * Clicking the icon opens a menu (save/remove + folder picker) rather than toggling instantly, since a post can
 * optionally be filed into a single folder (post_bookmarks.folder_id).
 * @param {Object} props
 * @param {Object} props.post Core content model with network metadata.
 */
export const Bookmark = ({ post, variant = 'icon', onAction }) => {
  const isMounted = useClientMounted()
  const { address, isConnected } = useConnection()
  const { cache, mutate: mutateGlobal } = useSWRConfig()

  const cacheKey = post?.id ? `posts/${post.network_id}/${post.id}/${address || 'anonymous'}/bookmarks` : null

  const fetcher = async () => {
    try {
      const res = await getPostById(post.network_id, post.id, address)
      // A post deleted since this card was drawn has no fresh row: the card keeps its own
      const freshPost = (Array.isArray(res?.data) ? res.data[0] : res?.data) ?? post

      return {
        isBookmarked: freshPost.is_bookmarked === true || freshPost.is_bookmarked === 1,
        folderId: freshPost.folder_id ?? null,
        isProcessing: false,
      }
    } catch (error) {
      console.error('Failed to sync bookmark state via API:', error)
      return {
        isBookmarked: post.is_bookmarked === 1 || post.is_bookmarked === true,
        folderId: post.folder_id ?? null,
        isProcessing: false,
      }
    }
  }

  const { data: interactionState, mutate } = useSWR(cacheKey, fetcher, {
    fallbackData: {
      isBookmarked: post.is_bookmarked === 1 || post.is_bookmarked === true,
      folderId: post.folder_id ?? null,
      isProcessing: false,
    },
    // The feed row already carries is_bookmarked/folder_id; without this
    // flag every mounted card refetches its own post row on page load.
    // Bookmark actions revalidate explicitly via mutate().
    revalidateOnMount: false,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
  })

  const foldersKey = isConnected ? getBookmarkFoldersKey(address) : null
  const { data: folders, error: foldersError, mutate: mutateFolders } = useSWR(foldersKey, foldersFetcher)

  // The saved page may be what is on screen. Without a folder id the post leaves it.
  const updateSavedLists = (folderId) => {
    for (const key of getSavedListKeys(cache)) {
      mutateGlobal(key, (pages) => updateSavedList(pages, key, post, folderId), { revalidate: folderId !== undefined })
    }
  }

  /* `previousData` is what a failure goes back to. Undo passes its own: by then the state this
     closure holds is from before the post was removed. */
  const saveBookmark = async (folder = null, previousData = interactionState) => {
    const folderId = folder?.id ?? null

    try {
      mutate({ isBookmarked: true, folderId, isProcessing: true }, { revalidate: false })

      const res = await fetch(`/api/v1/networks/${post.network_id}/${post.id}/bookmark`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wallet_address: address, folder_id: folderId }),
      })
      const body = await res.json()
      if (!res.ok || !body.success) throw new Error(body.error || 'Failed to save post')

      mutate((prev) => ({ ...prev, isProcessing: false }), { revalidate: true })
      updateSavedLists(folderId)
      mutateFolders()
      toast(folder?.name ? `Saved to ${folder.name}` : 'Post saved', 'success', viewAction(folder))
    } catch (err) {
      console.error('Save failed:', err)
      toast(err.message || 'Failed to save post.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  const removeBookmark = async () => {
    if (interactionState.isProcessing) return
    const previousData = interactionState
    const previousFolder = previousData.folderId ? (folders?.find((folder) => folder.id === previousData.folderId) ?? { id: previousData.folderId }) : null

    try {
      mutate(
        { isBookmarked: false, folderId: null, isProcessing: true },
        { revalidate: false }
      )

      const params = new URLSearchParams({ wallet_address: address })
      const res = await fetch(`/api/v1/networks/${post.network_id}/${post.id}/bookmark?${params.toString()}`, {
        method: 'DELETE',
      })
      const body = await res.json()
      if (!res.ok || !body.success) throw new Error(body.error || 'Failed to remove saved post')

      mutate((prev) => ({ ...prev, isProcessing: false }), { revalidate: true })
      updateSavedLists()
      mutateFolders()
      toast('Removed from saved posts', 'success', { action: 'Undo', onAction: () => saveBookmark(previousFolder, NOT_SAVED) })
    } catch (err) {
      console.error('Remove save failed:', err)
      toast(err.message || 'Failed to remove saved post.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  const moveToFolder = async (folder) => {
    if (interactionState.isProcessing) return
    if (!interactionState.isBookmarked) {
      await saveBookmark(folder)
      return
    }

    const folderId = folder?.id ?? null
    if (folderId === interactionState.folderId) return

    const previousData = interactionState

    try {
      mutate({ ...previousData, folderId, isProcessing: true }, { revalidate: false })

      const res = await fetch(`/api/v1/networks/${post.network_id}/${post.id}/bookmark`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wallet_address: address, folder_id: folderId }),
      })
      const body = await res.json()
      if (!res.ok || !body.success) throw new Error(body.error || 'Failed to move saved post')

      mutate((prev) => ({ ...prev, isProcessing: false }), { revalidate: true })
      updateSavedLists(folderId)
      mutateFolders()
      toast(`Moved to ${folder?.name ?? 'Saved posts'}`, 'success', viewAction(folder))
    } catch (err) {
      console.error('Move failed:', err)
      toast(err.message || 'Failed to move saved post.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  const createFolder = async (name) => {
    const res = await fetch('/api/v1/networks/posts/bookmark-folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wallet_address: address, name }),
    })
    const body = await res.json()
    if (!res.ok || !body.success) throw new Error(body.error || 'Failed to create folder')

    mutateFolders((prev) => [...(prev || []), body.data], { revalidate: false })
    return body.data
  }

  const handleBeforeToggle = useCallback(
    (event) => {
      if (event.newState !== 'open' || isConnected) return
      event.preventDefault()
      if (!openConnect()) toast('Please connect wallet', 'error')
    },
    [isConnected]
  )

  const isLoading = interactionState.isProcessing
  const iconWeight = interactionState.isBookmarked ? 'fill' : 'regular'

  const savedOn = post?.bookmarked_at
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(post.bookmarked_at))
    : null

  const ownLabel = savedOn ? `Saved on ${savedOn}` : interactionState.isBookmarked ? 'Saved' : 'Save'

  if (!isMounted) return null

  if (variant === 'menu') {
    return (
      <DialogSheet.Row
        name={interactionState.isBookmarked ? 'Remove from saved' : 'Save'}
        meta={<BookmarkIcon width={22} height={22} weight={iconWeight} />}
        disabled={isLoading}
        onClick={async (event) => {
          event.stopPropagation()
          if (!isConnected) {
            onAction?.()
            if (!openConnect()) toast('Please connect wallet', 'error')
            return
          }
          if (interactionState.isBookmarked) {
            await removeBookmark()
          } else {
            await saveBookmark()
          }
          onAction?.()
        }}
      />
    )
  }

  return (
    <MenuPopover
      placement="bottom-end"
      onBeforeToggle={handleBeforeToggle}
      trigger={
        <Tooltip content={ownLabel} placement="bottom" size="compact" hoverOnly>
          <button
            data-action="bookmark"
            data-saved={interactionState.isBookmarked ? 'true' : undefined}
            aria-label={interactionState.isBookmarked ? 'Manage saved post' : 'Save post'}
          >
            <BookmarkIcon width={17} height={17} weight={iconWeight} />
          </button>
        </Tooltip>
      }
    >
      {({ close }) => (
        <BookmarkMenu
          close={close}
          isSaved={interactionState.isBookmarked}
          folderId={interactionState.folderId}
          folders={folders}
          hasFoldersError={Boolean(foldersError) && !folders}
          onPick={moveToFolder}
          onCreate={createFolder}
          onRemove={removeBookmark}
        />
      )}
    </MenuPopover>
  )
}

export default Bookmark
