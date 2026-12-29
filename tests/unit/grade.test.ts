import { describe, expect, test } from 'vitest'
import { linearToSrgb, srgbToLinear } from '@/lib/engine/color'
import { curveProblem, curveTangents, evaluateCurve } from '@/lib/engine/curve'
import { createGrade } from '@/lib/engine/grade'
import { computeHistogram } from '@/lib/engine/histogram'
import { ADJUSTMENT_RANGES, IDENTITY_RECIPE, type AdjustmentKey, type CurvePoint, type Recipe } from '@/lib/recipes/recipe'

const grade = (patch: Partial<Recipe>) => createGrade({ ...IDENTITY_RECIPE, ...patch })
const gray = (patch: Partial<Recipe>, v: number) => grade(patch)([v, v, v])[1]

describe('exposure and white balance', () => {
  test.each([1, -1])('%i EV scales linear light exactly', (ev) => {
    for (const linear of [0.01, 0.05, 0.18, 0.45]) {
      expect(srgbToLinear(gray({ exposureEV: ev }, linearToSrgb(linear)))).toBeCloseTo(linear * 2 ** ev, 9)
    }
  })
  test('warm raises red over blue, magenta lowers green, gray keeps luminance', () => {
    const [wr, , wb] = grade({ temperature: 0.5 })([0.5, 0.5, 0.5])
    expect(wr).toBeGreaterThan(wb)
    const [mr, mg, mb] = grade({ tint: 0.5 })([0.5, 0.5, 0.5])
    expect(mg).toBeLessThan(Math.min(mr, mb))
    const out = grade({ temperature: 0.7, tint: -0.4 })([0.4, 0.4, 0.4]).map(srgbToLinear)
    expect(0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2]).toBeCloseTo(srgbToLinear(0.4), 9)
  })
})

const toneKeys: AdjustmentKey[] = ['exposureEV', 'contrast', 'highlights', 'shadows', 'saturation']

test.each(toneKeys)('%s keeps gray neutral and tones in order over its whole range', (key) => {
  for (const amount of [ADJUSTMENT_RANGES[key][0], -0.5, 0.5, ADJUSTMENT_RANGES[key][1]]) {
    let previous = -1
    for (let i = 0; i <= 255; i++) {
      const [r, g, b] = grade({ [key]: amount })([i / 255, i / 255, i / 255])
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(1e-9)
      expect(g).toBeGreaterThanOrEqual(previous - 1e-9)
      previous = g
    }
  }
})

test('sliders act where their names say', () => {
  expect(gray({ shadows: 1 }, 0.2)).toBeGreaterThan(0.3)
  expect(gray({ shadows: 1 }, 0.9)).toBeCloseTo(0.9, 2)
  expect(gray({ highlights: -1 }, 0.9)).toBeLessThan(0.82)
  expect(gray({ highlights: -1 }, 0.4)).toBeCloseTo(0.4, 9)
  expect(gray({ contrast: 1 }, 0.25)).toBeCloseTo(0.125, 9)
  expect([0, 0.5, 1].map((v) => gray({ contrast: 1 }, v))).toEqual([0, 0.5, 1])
  const mono = grade({ saturation: -1 })([0.8, 0.3, 0.1])
  expect(Math.max(...mono) - Math.min(...mono)).toBeLessThan(1e-9)
})

test('highlights recovers tones that exposure pushed past white', () => {
  expect(gray({ exposureEV: 1 }, 0.8)).toBe(1)
  expect(gray({ exposureEV: 1 }, 0.9)).toBe(1)
  const a = gray({ exposureEV: 1, highlights: -1 }, 0.8)
  const b = gray({ exposureEV: 1, highlights: -1 }, 0.9)
  expect(a).toBeLessThan(b)
  expect(b).toBeLessThan(1)
})

describe('curve', () => {
  const run = (points: CurvePoint[], x: number) => evaluateCurve(points, curveTangents(points), x)

  test('passes through its points, holds its ends and never overshoots', () => {
    const points: CurvePoint[] = [[0.1, 0.05], [0.3, 0.1], [0.32, 0.8], [0.7, 0.8], [0.9, 1]]
    for (const [x, y] of points) expect(run(points, x)).toBeCloseTo(y, 9)
    expect(run(points, 0)).toBe(0.05)
    expect(run(points, 1)).toBe(1)
    let previous = 0
    for (let i = 0; i <= 1000; i++) {
      const y = run(points, i / 1000)
      expect(y).toBeGreaterThanOrEqual(previous - 1e-9)
      expect(y).toBeLessThanOrEqual(1 + 1e-9)
      previous = y
    }
  })
  test('two points make a straight line', () => {
    expect(run([[0, 0.2], [1, 0.8]], 0.25)).toBeCloseTo(0.35, 9)
  })
  test.each<[string, CurvePoint[], string]>([
    ['one point', [[0, 0]], '2 to 16'],
    ['out of order', [[0, 0], [0.5, 0.5], [0.4, 0.6]], 'point 3'],
    ['duplicate x', [[0, 0], [0, 1]], 'point 2'],
    ['out of range', [[0, 0], [1, 1.2]], 'point 2'],
    ['not a number', [[0, NaN], [1, 1]], 'point 1'],
  ])('rejects %s', (_name, points, message) => {
    expect(curveProblem(points)).toContain(message)
  })
})

test('histogram counts channels, clipping and skips transparent pixels', () => {
  const result = computeHistogram([0, 10, 255, 255, 10, 10, 10, 255, 9, 9, 9, 0])
  expect(result.total).toBe(2)
  expect([result.r[0], result.r[10], result.g[10], result.b[255], result.r[9]]).toEqual([1, 1, 2, 1, 0])
  expect([result.clippedLow, result.clippedHigh]).toEqual([0.5, 0.5])
})
