import { afterEach, beforeEach, expect, test } from 'vitest'
import { Renderer } from '@/lib/engine/renderer'
import { decodeImage } from '@/lib/image/decode'
import { CAMERA_LOOKS, FILM_LOOKS, LOOK_BATCHES, RETIRED_LOOKS } from '@/lib/recipes/looks'
import { NEUTRAL_CURVES, type Recipe } from '@/lib/recipes/recipe'
import { parseRecipe, parseRecipeJson, serializeRecipe } from '@/lib/recipes/schema'
import { Database } from '@/lib/storage/database'
import { colorChart, compare, encodeImage } from '@/lib/testing/fixtures'

/** Three looks to fill a test library with. */
const STARTER_LOOKS = ['quiet-35', 'sunday', 'vivid'].map((id) => RETIRED_LOOKS.find((look) => look.id === id)!)

let name: string
let db: Database

beforeEach(async () => {
  name = `test-${crypto.randomUUID()}`
  db = await Database.open(name, [STARTER_LOOKS])
})
afterEach(() => {
  db.close()
  indexedDB.deleteDatabase(name)
})

const reopen = async () => {
  db.close()
  db = await Database.open(name, [STARTER_LOOKS])
}
const recipes = async () => (await db.listRecipes()).map(parseRecipe)

test('recipes survive a reopen; deleted starters do not come back', async () => {
  const edited: Recipe = { ...STARTER_LOOKS[0], contrast: 0.42, curves: { ...NEUTRAL_CURVES, master: [[0, 0.1], [1, 0.9]] } }
  await db.putRecipe(edited)
  await db.deleteRecipe('vivid')
  await reopen()
  expect((await recipes()).map(({ id }) => id).sort()).toEqual(['quiet-35', 'sunday'])
  expect((await recipes()).find(({ id }) => id === 'quiet-35')).toEqual(edited)
})

/** A library as an earlier version of the app left it. */
async function oldLibrary(version: number, stored: unknown[]) {
  const old = `test-${crypto.randomUUID()}`
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(old, version)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('photos', { keyPath: 'id' }).put({ id: 'p', addedAt: 1 })
      const store = request.result.createObjectStore('recipes', { keyPath: 'id' })
      for (const recipe of stored) store.put(recipe)
    }
    request.onsuccess = () => (request.result.close(), resolve())
    request.onerror = () => reject(request.error)
  })
  return old
}
const idsOf = (looks: readonly unknown[]) => looks.map((look) => (look as Recipe).id).sort()

test.each([1, 2, 3])('upgrading version %i removes untouched old looks and keeps the user\'s work', async (version) => {
  const edited = { ...RETIRED_LOOKS[0], contrast: 0.5 }
  const renamed = { ...RETIRED_LOOKS[1], name: 'Mine now' }
  const own = { ...RETIRED_LOOKS[2], id: 'own', name: 'Own look' }
  // The first version stored looks in format 1.
  const { mixer: _m, grading: _g, ...rest } = STARTER_LOOKS[0]
  const format1 = { ...rest, schemaVersion: 1, engineVersion: '0.2.0', curves: { master: rest.curves.master } }
  const editedFilm = { ...FILM_LOOKS[0], tint: 0.2 }
  const oldFilm = version === 3 ? [editedFilm, FILM_LOOKS[1]] : [] // the user deleted the rest
  const old = await oldLibrary(version, [...RETIRED_LOOKS.slice(2), edited, renamed, own, format1, ...oldFilm])

  let library = await Database.open(old, LOOK_BATCHES, RETIRED_LOOKS)
  const stored = await library.listRecipes()
  const film = version === 3 ? oldFilm : FILM_LOOKS
  expect(idsOf(stored)).toEqual(idsOf([edited, renamed, own, ...film, ...CAMERA_LOOKS]))
  for (const kept of [edited, renamed, own, ...oldFilm]) expect(stored).toContainEqual(kept)
  expect(await library.listPhotos()).toEqual([{ id: 'p', addedAt: 1 }])

  await library.deleteRecipe(CAMERA_LOOKS[0].id)
  library.close()
  library = await Database.open(old, LOOK_BATCHES, RETIRED_LOOKS)
  expect(await library.listRecipes()).toHaveLength(stored.length - 1)
  library.close()
  indexedDB.deleteDatabase(old)
})

test('a new library gets only the current looks', async () => {
  const fresh = `test-${crypto.randomUUID()}`
  const library = await Database.open(fresh, LOOK_BATCHES, RETIRED_LOOKS)
  expect(idsOf(await library.listRecipes())).toEqual(idsOf([...FILM_LOOKS, ...CAMERA_LOOKS]))
  library.close()
  indexedDB.deleteDatabase(fresh)
})

test('photos are stored byte for byte, in import order', async () => {
  const file = await encodeImage(colorChart(64, 32), 'image/jpeg')
  const { bitmap, info } = await decodeImage(file)
  bitmap.close()
  await db.putPhoto({ id: 'b', name: 'second.jpg', file, info, thumbnail: file, addedAt: 2 })
  await db.putPhoto({ id: 'a', name: 'first.jpg', file, info, thumbnail: file, addedAt: 1 })
  await reopen()
  const photos = await db.listPhotos()
  expect(photos.map((photo) => photo.name)).toEqual(['first.jpg', 'second.jpg'])
  expect(photos[0].info).toEqual(info)
  expect(compare(new Uint8Array(await photos[0].file.arrayBuffer()), new Uint8Array(await file.arrayBuffer())).max).toBe(0)
  await db.deletePhoto('a')
  expect(await db.listPhotos()).toHaveLength(1)
  expect(await recipes()).toHaveLength(3)
})

test('a recipe renders identically after JSON export and import', async () => {
  const renderer = new Renderer(new OffscreenCanvas(8, 8))
  const { bitmap, info } = await decodeImage(await encodeImage(colorChart(256, 64)))
  renderer.setPreview(bitmap, info)
  bitmap.close()
  const outputs = STARTER_LOOKS.map((look) => {
    renderer.renderPreview(look)
    const before = renderer.readPreview()
    renderer.renderPreview(parseRecipeJson(serializeRecipe(look)))
    expect(compare(renderer.readPreview(), before).max).toBe(0)
    return before
  })
  expect(compare(outputs[0], outputs[1]).max).toBeGreaterThan(10)
  expect(compare(outputs[1], outputs[2]).max).toBeGreaterThan(10)
  renderer.dispose()
})
