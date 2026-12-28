// node --import ./src/tests/personal-vault/loader.mjs --test src/tests/saved/*.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { unstable_serialize as nameOfList } from 'swr/infinite'
import { getBookmarkFoldersKey, getSavedListKeys, getSavedPostsKey, updateSavedList } from '@/lib/savedPostsKey'

const ADDRESS = '0x1111111111111111111111111111111111111111'
const listOf = (folderId, query) => nameOfList((page) => getSavedPostsKey(page, ADDRESS, folderId, query))
const row = (id, folder_id = null, network_id = 42) => ({ id, network_id, folder_id })
const POST = { id: 7, network_id: 42 }

const pages = () => [
  { data: [row(1), row(7, 3)], meta: { total: 4, hasMore: true } },
  { data: [row(7, 3, 8453), row(9)], meta: { total: null, hasMore: false } },
]
const ids = (list) => list.map((page) => page.data.map((each) => `${each.network_id}:${each.id}`))

test('the lists are found under the names SWR gives them', () => {
  const lists = [listOf(null), listOf(3), listOf(3, 'cats')]
  const cache = new Map([...lists, getSavedPostsKey(0, ADDRESS, 3), getBookmarkFoldersKey(ADDRESS), '$inf$/api/v1/music?page=1'].map((key) => [key, {}]))
  assert.deepEqual(getSavedListKeys(cache), lists)
})

test('a removed post leaves every list, and the count follows', () => {
  for (const key of [listOf(null), listOf(3), listOf(3, 'cats')]) {
    const after = updateSavedList(pages(), key, POST)
    assert.deepEqual(ids(after), [['42:1'], ['8453:7', '42:9']])
    assert.deepEqual(after.map((page) => page.meta), [{ total: 3, hasMore: true }, { total: null, hasMore: false }])
  }
})

test('a moved post leaves the folder it was in and stays everywhere else', () => {
  assert.deepEqual(ids(updateSavedList(pages(), listOf(3), POST, 5)), [['42:1'], ['8453:7', '42:9']])
  assert.deepEqual(ids(updateSavedList(pages(), listOf(3), POST, null)), [['42:1'], ['8453:7', '42:9']])

  for (const [key, folderId] of [[listOf(null), 5], [listOf(null, 'cats'), null], [listOf(5), 5]]) {
    const after = updateSavedList(pages(), key, POST, folderId)
    assert.deepEqual(ids(after), ids(pages()))
    assert.equal(after[0].data[1].folder_id, folderId)
    assert.equal(after[1].data[0].folder_id, 3, 'the same number on another network is another post')
    assert.equal(after[0].meta.total, 4)
  }
})

test('a list without the post, or without anything yet, is left alone', () => {
  const list = pages()
  assert.equal(updateSavedList(list, listOf(null), { id: 99, network_id: 42 }), list)
  assert.equal(updateSavedList(undefined, listOf(null), POST), undefined)
})
