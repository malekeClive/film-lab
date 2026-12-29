import { afterEach, beforeEach, expect, test } from 'vitest'
import { Renderer } from '@/lib/engine/renderer'
import { exportImage } from '@/lib/export/export-image'
import { decodeImage, downscale } from '@/lib/image/decode'
import { IDENTITY_RECIPE } from '@/lib/recipes/recipe'
import { colorChart, compare, encodeImage } from '@/lib/testing/fixtures'

let renderer: Renderer

beforeEach(() => {
  renderer = new Renderer(new OffscreenCanvas(64, 64))
})
afterEach(() => {
  renderer.dispose()
  renderer.gl.getExtension('WEBGL_lose_context')?.loseContext()
})

async function preview(blob: Blob) {
  const { bitmap, info } = await decodeImage(blob)
  renderer.setPreview(bitmap, info)
  bitmap.close()
  renderer.renderPreview(IDENTITY_RECIPE)
  return renderer.readPreview()
}

const pixel = (data: ArrayLike<number>, width: number, x: number, y: number) =>
  Array.from({ length: 3 }, (_, c) => data[(y * width + x) * 4 + c])

test('tiled PNG export equals preview, with no seams', async () => {
  const chart = colorChart(301, 203)
  const blob = await encodeImage(chart)
  const fromPreview = await preview(blob)
  for (const tileSize of [64, 100, 2048]) {
    const exported = await exportImage(renderer, blob, IDENTITY_RECIPE, 'png', undefined, tileSize)
    const pixels = await preview(exported.blob)
    expect(compare(pixels, fromPreview).max).toBe(0)
    expect(compare(pixels, chart.data).max).toBe(0)
  }
})

test('JPEG export places transparency on white', async () => {
  const exported = await exportImage(renderer, await encodeImage(new ImageData(16, 16)), IDENTITY_RECIPE, 'jpeg')
  expect(exported.blob.type).toBe('image/jpeg')
  expect(pixel(await preview(exported.blob), 16, 8, 8)).toEqual([255, 255, 255])
})

test.each(['srgb', 'display-p3'] as const)('downscaled %s preview has the same color as the export', async (colorSpace) => {
  const color = [200, 100, 50, 255]
  const data = new Uint8ClampedArray(64 * 64 * 4).map((_, i) => color[i % 4])
  const blob = await encodeImage(new ImageData(data, 64, 64, { colorSpace }), 'image/png', colorSpace)

  const { bitmap, info } = await decodeImage(blob)
  const small = (await downscale(bitmap, 16))!
  bitmap.close()
  renderer.setPreview(small, info)
  small.close()
  renderer.renderPreview(IDENTITY_RECIPE)
  const previewPixel = [...renderer.readPreview().subarray(0, 4)]

  const exported = await exportImage(renderer, blob, IDENTITY_RECIPE, 'png')
  const exportPixel = [...(await preview(exported.blob)).subarray(0, 4)]
  console.log(colorSpace, { previewPixel, exportPixel })
  expect(compare(previewPixel, exportPixel).max).toBe(0)
  if (colorSpace === 'srgb') expect(previewPixel).toEqual(color)
})
