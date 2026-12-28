export const SAVED_POSTS_PAGE_SIZE = 20

export const getSavedPostsKey = (pageIndex, address, folderId, query) => {
  if (!address) return null

  const params = new URLSearchParams({
    wallet_address: address,
    page: String(pageIndex + 1),
    limit: String(SAVED_POSTS_PAGE_SIZE),
  })

  if (folderId) params.set('folder_id', String(folderId))
  if (query) params.set('q', query)

  return `/api/v1/networks/posts/bookmarked?${params.toString()}`
}

export const getBookmarkFoldersKey = (address) => {
  if (!address) return null

  return `/api/v1/networks/posts/bookmark-folders?${new URLSearchParams({ wallet_address: address }).toString()}`
}

/**
 * The saved lists SWR holds: everything, one folder, one search. Each is a useSWRInfinite entry,
 * and those are left out when `mutate` is given a function to match keys, so they are named here.
 */
export const getSavedListKeys = (cache) => [...cache.keys()].filter((key) => key.startsWith('$inf$') && key.includes('/networks/posts/bookmarked?'))

/**
 * A saved list after one of its posts was moved or removed: with the post's new folder on it, or
 * without the post when it no longer belongs there.
 * @param {Array<{data: Object[], meta?: Object}>} [pages] What SWR holds for the list.
 * @param {string} listKey One of getSavedListKeys.
 * @param {{id: number, network_id: number}} post
 * @param {number|null} [folderId] The folder it is in now, null for none. Left out, it is not saved any more.
 */
export const updateSavedList = (pages, listKey, post, folderId) => {
  const isPost = (row) => row.id === post.id && row.network_id === post.network_id
  if (!pages?.some((page) => page?.data?.some(isPost))) return pages

  const listFolder = new URLSearchParams(listKey.slice(listKey.indexOf('?'))).get('folder_id')
  const stays = folderId !== undefined && (!listFolder || listFolder === String(folderId))

  return pages.map((page) => {
    if (!page?.data) return page
    if (stays) return { ...page, data: page.data.map((row) => (isPost(row) ? { ...row, folder_id: folderId } : row)) }
    return {
      ...page,
      data: page.data.filter((row) => !isPost(row)),
      meta: page.meta?.total ? { ...page.meta, total: page.meta.total - 1 } : page.meta,
    }
  })
}
