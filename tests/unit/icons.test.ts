import { expect, test } from 'vitest'
import { CUSTOM_ICON, recipeIcon } from '@/lib/recipes/icons'
import { LOOK_BATCHES } from '@/lib/recipes/looks'

test('every shipped look has its own icon', () => {
  const icons = LOOK_BATCHES.flat().map(({ id }) => recipeIcon(id))
  expect(new Set([...icons, CUSTOM_ICON]).size).toBe(icons.length + 1)
})

test('other recipes share the custom icon', () => {
  expect(CUSTOM_ICON).toBeTruthy()
  expect(recipeIcon('untitled')).toBe(CUSTOM_ICON)
  expect(recipeIcon(crypto.randomUUID())).toBe(CUSTOM_ICON)
})
