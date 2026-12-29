import { expect, test } from 'vitest'
import { STARTER_LOOKS } from '@/lib/recipes/looks'
import { IDENTITY_RECIPE, isNeutral } from '@/lib/recipes/recipe'
import { parseRecipe, parseRecipeJson, sameRecipe, serializeRecipe, slugify } from '@/lib/recipes/schema'

test('starter looks are valid, distinct and survive a JSON round trip exactly', () => {
  expect(new Set(STARTER_LOOKS.map(({ id }) => id)).size).toBe(3)
  for (const look of STARTER_LOOKS) {
    expect(isNeutral(look)).toBe(false)
    expect(parseRecipeJson(serializeRecipe(look))).toEqual(look)
  }
})

test('reads the example from the brief and moves it to the current engine', () => {
  const recipe = parseRecipeJson(`{
    "schemaVersion": 1, "engineVersion": "0.1.0", "id": "quiet-35", "name": "Quiet 35",
    "description": "Soft contrast, muted color", "inputColorSpace": "srgb", "gradingDomain": "srgb-encoded",
    "exposureEV": 0, "temperature": 0, "tint": 0, "contrast": 0, "saturation": 0, "highlights": 0, "shadows": 0,
    "curves": {"master": [[0,0],[1,1]]}, "effects": {"grain": 0, "halation": 0, "bloom": 0, "vignette": 0}
  }`)
  expect(recipe.engineVersion).toBe(IDENTITY_RECIPE.engineVersion)
  expect(isNeutral(recipe)).toBe(true)
})

test('field order does not matter for equality', () => {
  const [look] = STARTER_LOOKS
  expect(sameRecipe(look, Object.fromEntries(Object.entries(look).reverse()) as unknown as typeof look)).toBe(true)
  expect(sameRecipe(look, { ...look, tint: 0.01 })).toBe(false)
})

const without = (key: string) => Object.fromEntries(Object.entries(IDENTITY_RECIPE).filter(([k]) => k !== key))

test.each<[string, unknown, string]>([
  ['a list', [], 'not a recipe'],
  ['null', null, 'not a recipe'],
  ['some other JSON', { hello: 1 }, 'schemaVersion is missing'],
  ['a newer format', { ...IDENTITY_RECIPE, schemaVersion: 2, hsl: [] }, 'format 2 is not supported'],
  ['a newer engine', { ...IDENTITY_RECIPE, engineVersion: '9.0.0' }, '9.0.0'],
  ['a missing value', without('contrast'), 'contrast'],
  ['a missing curve', without('curves'), 'curves'],
  ['a text number', { ...IDENTITY_RECIPE, tint: '0' }, 'tint'],
  ['out of range', { ...IDENTITY_RECIPE, exposureEV: 9 }, 'from -3 to 3'],
  ['shader code', { ...IDENTITY_RECIPE, shader: 'void main(){}' }, 'does not know: shader'],
  ['unknown curve', { ...IDENTITY_RECIPE, curves: { master: [[0, 0], [1, 1]], red: [] } }, 'red'],
  ['bad points', { ...IDENTITY_RECIPE, curves: { master: [0, 1] } }, '[x, y]'],
  ['unordered points', { ...IDENTITY_RECIPE, curves: { master: [[1, 0], [0, 1]] } }, 'point 2'],
  ['effects in use', { ...IDENTITY_RECIPE, effects: { grain: 0.5, halation: 0, bloom: 0, vignette: 0 } }, 'grain'],
  ['blank name', { ...IDENTITY_RECIPE, name: '  ' }, 'name'],
  ['odd id', { ...IDENTITY_RECIPE, id: '../x' }, 'id may only'],
])('rejects %s', (_name, data, message) => {
  expect(() => parseRecipe(data)).toThrow(message)
})

test('rejects broken and huge files', () => {
  expect(() => parseRecipeJson('{"schemaVersion": 1,')).toThrow('not valid JSON')
  expect(() => parseRecipeJson(' '.repeat(200_000))).toThrow('too large')
})

test('slugify', () => {
  expect(['Quiet 35', '  Été / Noir! ', '夏', '***'].map(slugify)).toEqual(['quiet-35', 'ete-noir', '夏', 'recipe'])
})
