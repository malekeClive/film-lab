import { afterEach, beforeEach, expect, test } from 'vitest'
import { createGrade, type Rgb } from '@/lib/engine/grade'
import { Renderer } from '@/lib/engine/renderer'
import { exportImage } from '@/lib/export/export-image'
import { decodeImage } from '@/lib/image/decode'
import {
  ADJUSTMENT_RANGES, IDENTITY_RECIPE, MIXER_BANDS, MIXER_KEYS, NEUTRAL_BAND, NEUTRAL_CURVES, type Recipe,
} from '@/lib/recipes/recipe'
import { colorChart, compare, encodeImage } from '@/lib/testing/fixtures'

let renderer: Renderer

beforeEach(() => {
  renderer = new Renderer(new OffscreenCanvas(64, 64))
})
afterEach(() => {
  renderer.dispose()
  renderer.gl.getExtension('WEBGL_lose_context')?.loseContext()
})

async function render(blob: Blob, recipe: Recipe) {
  const { bitmap, info } = await decodeImage(blob)
  renderer.setPreview(bitmap, info)
  bitmap.close()
  renderer.renderPreview(recipe)
  return renderer.readPreview()
}

/** Neighboring bands pull in opposite directions, which is the hardest case. */
const alternating = (first: number, keys: readonly string[]) =>
  Object.fromEntries(MIXER_BANDS.map((band, i) => [
    band,
    { ...NEUTRAL_BAND, ...Object.fromEntries(keys.map((key) => [key, i % 2 ? -first : first])) },
  ])) as Recipe['mixer']

const grading: Recipe['grading'] = {
  shadows: { hue: 200, amount: 0.6, luminance: 0.3 },
  midtones: { hue: 95, amount: 0.2, luminance: -0.2 },
  highlights: { hue: 40, amount: 0.7, luminance: -0.4 },
  balance: 0.3,
}
const redCurve: Recipe['curves'] = { ...NEUTRAL_CURVES, red: [[0, 0.1], [0.5, 0.42], [1, 0.9]] }

const mixed: Partial<Recipe> = {
  exposureEV: 0.7, temperature: 0.4, tint: -0.2, contrast: 0.35, highlights: -0.8, shadows: 0.5, saturation: 0.3,
  curves: {
    master: [[0, 0.06], [0.25, 0.2], [0.7, 0.78], [1, 0.95]],
    red: [[0, 0.02], [0.5, 0.54], [1, 1]],
    green: [[0, 0], [0.3, 0.27], [0.6, 0.63], [1, 0.97]],
    blue: [[0, 0.08], [1, 0.9]],
  },
  mixer: alternating(0.6, MIXER_KEYS),
  grading,
}
const cases: [string, Partial<Recipe>][] = [
  ...Object.entries(ADJUSTMENT_RANGES).flatMap(([key, [min, max]]): [string, Partial<Recipe>][] => [
    [`${key} ${min}`, { [key]: min }],
    [`${key} ${max}`, { [key]: max }],
  ]),
  ['master curve', { curves: { ...NEUTRAL_CURVES, master: mixed.curves!.master } }],
  ['red curve', { curves: redCurve }],
  ['green curve', { curves: { ...NEUTRAL_CURVES, green: redCurve.red } }],
  ['blue curve', { curves: { ...NEUTRAL_CURVES, blue: redCurve.red } }],
  ...MIXER_KEYS.flatMap((key): [string, Partial<Recipe>][] => [
    [`mixer ${key}, odd bands up`, { mixer: alternating(1, [key]) }],
    [`mixer ${key}, odd bands down`, { mixer: alternating(-1, [key]) }],
  ]),
  ['black and white mix', { saturation: -1, mixer: alternating(1, ['luminance']) }],
  ['grading', { grading }],
  ...[-1, 1].map((balance): [string, Partial<Recipe>] => [`grading, balance ${balance}`, {
    grading: {
      shadows: { hue: 240, amount: 1, luminance: balance },
      midtones: { hue: 120, amount: 1, luminance: -balance },
      highlights: { hue: 360, amount: 1, luminance: balance },
      balance,
    },
  }]),
  ['everything', mixed],
]

test.each(cases)('GPU matches the CPU reference and changes the image: %s', async (_name, patch) => {
  const recipe = { ...IDENTITY_RECIPE, ...patch }
  const chart = colorChart(256, 64)
  const out = await render(await encodeImage(chart), recipe)
  const grade = createGrade(recipe)
  const expected = new Uint8ClampedArray(chart.data.length)
  for (let i = 0; i < expected.length; i += 4) {
    const rgb = [0, 1, 2].map((c) => chart.data[i + c] / 255) as Rgb
    expected.set([...grade(rgb).map((v) => v * 255), 255], i)
  }
  expect(compare(out, chart.data).max).toBeGreaterThan(10)
  expect(compare(out, expected).max).toBeLessThanOrEqual(1)
})

test('graded export equals the preview, without seams', async () => {
  const recipe = { ...IDENTITY_RECIPE, ...mixed }
  const blob = await encodeImage(colorChart(301, 203))
  const preview = await render(blob, recipe)
  const exported = await exportImage(renderer, blob, recipe, 'png', undefined, 100)
  expect(compare(await render(exported.blob, IDENTITY_RECIPE), preview).max).toBe(0)
})

test('histogram samples are real pixels of the chosen side', async () => {
  const image = colorChart(256, 64)
  await render(await encodeImage(image), { ...IDENTITY_RECIPE, exposureEV: 3 })
  expect(compare(renderer.samplePreview('original', 4096), image.data).max).toBe(0)
  const codes = (data: Uint8ClampedArray) => new Set(new Uint32Array(data.buffer))
  const all = codes(renderer.readPreview())
  const sample = renderer.samplePreview('processed', 64)
  expect(sample.length).toBe(64 * 16 * 4)
  for (const code of codes(sample)) expect(all.has(code)).toBe(true)
})
