import { expect, test } from 'vitest'
import { FILM_LOOKS } from '@/lib/recipes/looks'
import {
  IDENTITY_RECIPE, isNeutral, NEUTRAL_BAND, NEUTRAL_CURVES, NEUTRAL_GRADING, NEUTRAL_MIXER, NEUTRAL_ZONE, type Recipe,
} from '@/lib/recipes/recipe'
import { parseRecipe, parseRecipeJson, sameRecipe, serializeRecipe, slugify } from '@/lib/recipes/schema'

test('shipped looks are valid, distinct and survive a JSON round trip exactly', () => {
  expect(new Set(FILM_LOOKS.map(({ id }) => id)).size).toBe(FILM_LOOKS.length)
  for (const look of FILM_LOOKS) {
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

/** A look as format 1 stored it. */
const v1 = {
  schemaVersion: 1, engineVersion: '0.2.0', id: 'old', name: 'Old', description: '',
  inputColorSpace: 'srgb', gradingDomain: 'srgb-encoded',
  exposureEV: 0.2, temperature: 0.1, tint: 0, contrast: -0.1, saturation: -0.3, highlights: 0, shadows: 0.1,
  curves: { master: [[0, 0.03], [1, 0.98]] }, effects: { grain: 0, halation: 0, bloom: 0, vignette: 0 },
}

test('format 1 keeps every value and gets neutral new fields', () => {
  const { schemaVersion: _s, engineVersion: _e, curves, ...kept } = v1
  const recipe = parseRecipe(v1)
  expect(recipe).toEqual({
    ...IDENTITY_RECIPE, ...kept, curves: { ...NEUTRAL_CURVES, ...curves }, mixer: NEUTRAL_MIXER, grading: NEUTRAL_GRADING,
  })
  expect(parseRecipeJson(serializeRecipe(recipe))).toEqual(recipe)
})

test('new color fields survive a JSON round trip exactly', () => {
  const recipe: Recipe = {
    ...IDENTITY_RECIPE,
    curves: { ...NEUTRAL_CURVES, blue: [[0, 0.1], [0.5, 0.5], [1, 0.9]] },
    mixer: { ...NEUTRAL_MIXER, blue: { hue: -0.2, saturation: -0.4, luminance: -0.31 } },
    grading: { ...NEUTRAL_GRADING, shadows: { hue: 215, amount: 0.25, luminance: 0.1 }, balance: -0.2 },
  }
  expect(isNeutral(recipe)).toBe(false)
  expect(parseRecipeJson(serializeRecipe(recipe))).toEqual(recipe)
})

test('field order does not matter for equality', () => {
  const [look] = FILM_LOOKS
  expect(sameRecipe(look, Object.fromEntries(Object.entries(look).reverse()) as unknown as typeof look)).toBe(true)
  expect(sameRecipe(look, { ...look, tint: 0.01 })).toBe(false)
})

const without = (key: string) => Object.fromEntries(Object.entries(IDENTITY_RECIPE).filter(([k]) => k !== key))

test.each<[string, unknown, string]>([
  ['a list', [], 'not a recipe'],
  ['null', null, 'not a recipe'],
  ['some other JSON', { hello: 1 }, 'schemaVersion is missing'],
  ['a newer format', { ...IDENTITY_RECIPE, schemaVersion: 3, hsl: [] }, 'format 3 is not supported'],
  ['a newer engine', { ...IDENTITY_RECIPE, engineVersion: '9.0.0' }, '9.0.0'],
  ['a missing value', without('contrast'), 'contrast'],
  ['a missing curve', without('curves'), 'curves'],
  ['a text number', { ...IDENTITY_RECIPE, tint: '0' }, 'tint'],
  ['out of range', { ...IDENTITY_RECIPE, exposureEV: 9 }, 'from -3 to 3'],
  ['shader code', { ...IDENTITY_RECIPE, shader: 'void main(){}' }, 'does not know: shader'],
  ['unknown curve', { ...IDENTITY_RECIPE, curves: { ...NEUTRAL_CURVES, luma: [] } }, 'luma'],
  ['a missing channel curve', { ...IDENTITY_RECIPE, curves: { master: [[0, 0], [1, 1]] } }, 'curves.red'],
  ['bad points', { ...IDENTITY_RECIPE, curves: { ...NEUTRAL_CURVES, master: [0, 1] } }, '[x, y]'],
  ['unordered points', { ...IDENTITY_RECIPE, curves: { ...NEUTRAL_CURVES, green: [[1, 0], [0, 1]] } }, 'curves.green: Curve point 2'],
  ['format 1 with newer fields', { ...v1, mixer: NEUTRAL_MIXER }, 'does not know: mixer'],
  ['format 1 with a red curve', { ...v1, curves: { ...v1.curves, red: [[0, 0], [1, 1]] } }, 'does not know: red'],
  ['format 1 from engine 0.3.0', { ...v1, engineVersion: '0.3.0' }, '0.3.0'],
  ['a missing mixer', without('mixer'), 'mixer'],
  ['a missing band', { ...IDENTITY_RECIPE, mixer: { ...NEUTRAL_MIXER, aqua: undefined } }, 'mixer.aqua'],
  ['an unknown band', { ...IDENTITY_RECIPE, mixer: { ...NEUTRAL_MIXER, teal: NEUTRAL_BAND } }, 'teal'],
  ['mixer out of range', { ...IDENTITY_RECIPE, mixer: { ...NEUTRAL_MIXER, red: { ...NEUTRAL_BAND, hue: 2 } } }, 'mixer.red.hue'],
  ['a missing grading value', { ...IDENTITY_RECIPE, grading: { ...NEUTRAL_GRADING, shadows: { hue: 0, amount: 0 } } }, 'grading.shadows.luminance'],
  ['negative amount', { ...IDENTITY_RECIPE, grading: { ...NEUTRAL_GRADING, midtones: { ...NEUTRAL_ZONE, amount: -1 } } }, 'grading.midtones.amount'],
  ['a missing balance', { ...IDENTITY_RECIPE, grading: { ...NEUTRAL_GRADING, balance: undefined } }, 'grading.balance'],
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
