import { afterEach, beforeEach, expect, test } from 'vitest'
import { Renderer } from '@/lib/engine/renderer'
import { decodeImage } from '@/lib/image/decode'
import { STARTER_LOOKS } from '@/lib/recipes/looks'
import type { Recipe } from '@/lib/recipes/recipe'
import { parseRecipe, parseRecipeJson, serializeRecipe } from '@/lib/recipes/schema'
import { Database } from '@/lib/storage/database'
import { colorChart, compare, encodeImage } from '@/lib/testing/fixtures'

let name: string
let db: Database

beforeEach(async () => {
  name = `test-${crypto.randomUUID()}`
  db = await Database.open(name, STARTER_LOOKS)
})
afterEach(() => {
  db.close()
  indexedDB.deleteDatabase(name)
})

const reopen = async () => {
  db.close()
  db = await Database.open(name, STARTER_LOOKS)
}
const recipes = async () => (await db.listRecipes()).map(parseRecipe)

test('recipes survive a reopen; deleted starters do not come back', async () => {
  const edited: Recipe = { ...STARTER_LOOKS[0], contrast: 0.42, curves: { master: [[0, 0.1], [1, 0.9]] } }
  await db.putRecipe(edited)
  await db.deleteRecipe('vivid')
  await reopen()
  expect((await recipes()).map(({ id }) => id).sort()).toEqual(['quiet-35', 'sunday'])
  expect((await recipes()).find(({ id }) => id === 'quiet-35')).toEqual(edited)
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
