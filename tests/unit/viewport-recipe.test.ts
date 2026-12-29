import { expect, test } from 'vitest'
import { fitScale, resolveView, zoomAt } from '@/lib/engine/viewport'
import { exportFileName } from '@/lib/export/export-image'
import { assertRenderable, IDENTITY_RECIPE, type Recipe } from '@/lib/recipes/recipe'

const canvas = { width: 800, height: 600 }
const image = { width: 4000, height: 3000 }

test('fit shows the whole image and never enlarges', () => {
  expect(fitScale(canvas, image)).toBe(0.2)
  expect(fitScale(canvas, { width: 100, height: 100 })).toBe(1)
})

test('panning stops at the image edge', () => {
  expect(resolveView({ zoom: 1, center: { x: -500, y: 9999 } }, canvas, image).center).toEqual({ x: 400, y: 2700 })
})

test('zooming keeps the point under the cursor', () => {
  const anchor = { x: 500, y: 250 }
  const before = resolveView({ zoom: 1, center: { x: 2000, y: 1500 } }, canvas, image)
  const after = zoomAt({ zoom: 1, center: { x: 2000, y: 1500 } }, 2, anchor, canvas, image)
  const at = (scale: number, center: { x: number; y: number }) => center.x + (anchor.x - 400) / scale
  expect(at(2, after.center)).toBeCloseTo(at(before.scale, before.center), 9)
})

test('the engine refuses values it would ignore or misrender', () => {
  const check = (patch: Partial<Recipe>) => () => assertRenderable({ ...IDENTITY_RECIPE, ...patch })
  expect(check({})).not.toThrow()
  expect(check({ exposureEV: 4 })).toThrow('exposureEV')
  expect(check({ tint: NaN })).toThrow('tint')
  expect(check({ curves: { master: [[0, 0]] } })).toThrow('2 to 16')
  expect(check({ effects: { ...IDENTITY_RECIPE.effects, grain: 0.2 } })).toThrow('grain')
})

test('export file name', () => {
  expect(exportFileName('IMG.2024.JPG', 'identity', 'jpeg')).toBe('IMG.2024_identity.jpg')
})
