import { expect, test } from 'vitest'
import { LOOK_BATCHES } from '@/lib/recipes/looks'
import { isNeutral } from '@/lib/recipes/recipe'
import { parseRecipeJson, serializeRecipe } from '@/lib/recipes/schema'

const files = import.meta.glob<string>('/recipes/**/*.json', { query: '?raw', import: 'default', eager: true })

test('there are recipe files to check', () => {
  expect(Object.keys(files).length).toBeGreaterThan(0)
})

test('ids and names are unique, starter looks included', () => {
  const looks = LOOK_BATCHES.flat()
  expect(new Set(looks.map(({ id }) => id)).size).toBe(looks.length)
  expect(new Set(looks.map(({ name }) => name)).size).toBe(looks.length)
})

test.each(Object.entries(files))('%s is importable and named after its id', (path, text) => {
  const recipe = parseRecipeJson(text)
  expect(path.split('/').at(-1)).toBe(`${recipe.id}.json`)
  expect(isNeutral(recipe)).toBe(false)
  expect(serializeRecipe(recipe)).toBe(text)
})
