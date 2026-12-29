import { describe, expect, test } from 'vitest'
import { hueToRgb, linearToSrgb, srgbToLinear } from '@/lib/engine/color'
import { curveProblem, curveTangents, evaluateCurve } from '@/lib/engine/curve'
import { BAND_HUES, createGrade, type Rgb } from '@/lib/engine/grade'
import { computeHistogram } from '@/lib/engine/histogram'
import {
  ADJUSTMENT_RANGES, GRADING_ZONES, IDENTITY_RECIPE, MIXER_BANDS, MIXER_KEYS, NEUTRAL_BAND, NEUTRAL_CURVES, NEUTRAL_GRADING, NEUTRAL_MIXER,
  type AdjustmentKey, type BandAdjustment, type CurvePoint, type MixerBand, type Recipe,
} from '@/lib/recipes/recipe'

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

const luma = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const spread = (rgb: Rgb) => Math.max(...rgb) - Math.min(...rgb)
const distance = (a: Rgb, b: Rgb) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
/** A moderate color: channels from 0.25 to 0.75. */
const colorAt = (hue: number) => hueToRgb(hue).map((v) => 0.25 + 0.5 * v) as Rgb

test('a channel curve changes only its own channel, after the master curve', () => {
  const [r, g, b] = grade({ curves: { ...NEUTRAL_CURVES, master: [[0, 0], [1, 0.5]], blue: [[0, 0.2], [1, 1]] } })([0.4, 0.4, 0.4])
  expect([r, g]).toEqual([expect.closeTo(0.2, 9), expect.closeTo(0.2, 9)])
  expect(b).toBeCloseTo(0.2 + 0.8 * 0.2, 9)
})

describe('color mixer', () => {
  const mix = (band: MixerBand, patch: Partial<BandAdjustment>, rest: Partial<Recipe> = {}) =>
    grade({ ...rest, mixer: { ...NEUTRAL_MIXER, [band]: { ...NEUTRAL_BAND, ...patch } } })

  test.each(MIXER_BANDS)('%s changes its own color and leaves the other centers and gray alone', (band) => {
    for (const key of MIXER_KEYS) {
      for (const amount of [-1, 1]) {
        const run = mix(band, { [key]: amount })
        for (const other of MIXER_BANDS) {
          const color = colorAt(BAND_HUES[other])
          if (other === band) expect(distance(run(color), color)).toBeGreaterThan(0.03)
          else expect(distance(run(color), color)).toBeLessThan(1e-9)
        }
        expect(distance(run([0.4, 0.4, 0.4]), [0.4, 0.4, 0.4])).toBeLessThan(1e-9)
      }
    }
  })

  test('values do what their names say', () => {
    const sky = colorAt(240)
    expect(spread(mix('blue', { saturation: -1 })(sky))).toBeLessThan(1e-9)
    expect(luma(mix('blue', { saturation: -0.5 })(sky))).toBeCloseTo(luma(sky), 9)
    expect(luma(mix('blue', { luminance: -0.5 })(sky))).toBeLessThan(luma(sky))
    expect(distance(mix('green', { hue: 1 })(colorAt(120)), colorAt(150))).toBeLessThan(1e-9)
  })

  test('luminance steers a black and white conversion', () => {
    const bright = mix('red', { luminance: 1 }, { saturation: -1 })(colorAt(0))
    const dark = mix('red', { luminance: -1 }, { saturation: -1 })(colorAt(0))
    expect(spread(bright)).toBeLessThan(1e-9)
    expect(bright[0] - dark[0]).toBeGreaterThan(0.2)
  })

  test('has no visible steps around the hue circle or next to gray', () => {
    const mixer = Object.fromEntries(MIXER_BANDS.map((band, i) => {
      const v = i % 2 ? -1 : 1
      return [band, { hue: v, saturation: v, luminance: v }]
    })) as Recipe['mixer']
    const run = grade({ mixer })
    for (let i = 0; i < 3600; i++) expect(distance(run(colorAt(i / 10)), run(colorAt((i + 1) / 10)))).toBeLessThan(0.02)
    for (let hue = 0; hue < 360; hue += 5) {
      const almostGray = hueToRgb(hue).map((v) => 0.5 + 0.002 * v) as Rgb
      expect(distance(run(almostGray), almostGray)).toBeLessThan(0.01)
    }
  })
})

describe('color grading', () => {
  const zone = (hue: number, amount: number, luminance = 0) => ({ hue, amount, luminance })

  test('colors shadows and highlights, keeps luma, black and white', () => {
    const run = grade({ grading: { ...NEUTRAL_GRADING, shadows: zone(240, 0.5), highlights: zone(40, 0.5) } })
    const [dr, , db] = run([0.2, 0.2, 0.2])
    const [br, , bb] = run([0.8, 0.8, 0.8])
    expect(db).toBeGreaterThan(dr + 0.05)
    expect(br).toBeGreaterThan(bb + 0.05)
    for (const v of [0, 0.1, 0.5, 0.9, 1]) expect(luma(run([v, v, v]))).toBeCloseTo(v, 9)
    expect(spread(run([0, 0, 0]))).toBeLessThan(1e-9)
    expect(spread(run([1, 1, 1]))).toBeLessThan(1e-9)
  })

  test('balance moves the split', () => {
    const at = (balance: number) => {
      const [r, , b] = grade({ grading: { ...NEUTRAL_GRADING, shadows: zone(240, 0.5), highlights: zone(40, 0.5), balance } })([0.5, 0.5, 0.5])
      return r - b
    }
    expect(at(-1)).toBeLessThan(at(0))
    expect(at(0)).toBeLessThan(at(1))
  })

  test('luminance keeps gray neutral and tones in order at every extreme', () => {
    for (let corner = 0; corner < 8; corner++) {
      const zones = GRADING_ZONES.map((key, i) => [key, zone(0, 0, corner & (1 << i) ? 1 : -1)])
      const run = grade({ grading: { ...NEUTRAL_GRADING, ...Object.fromEntries(zones) } })
      let previous = -1
      for (let i = 0; i <= 255; i++) {
        const out = run([i / 255, i / 255, i / 255])
        expect(spread(out)).toBeLessThan(1e-9)
        expect(out[1]).toBeGreaterThanOrEqual(previous - 1e-9)
        previous = out[1]
      }
    }
  })
})

test('histogram counts channels, clipping and skips transparent pixels', () => {
  const result = computeHistogram([0, 10, 255, 255, 10, 10, 10, 255, 9, 9, 9, 0])
  expect(result.total).toBe(2)
  expect([result.r[0], result.r[10], result.g[10], result.b[255], result.r[9]]).toEqual([1, 1, 2, 1, 0])
  expect([result.clippedLow, result.clippedHigh]).toEqual([0.5, 0.5])
})
