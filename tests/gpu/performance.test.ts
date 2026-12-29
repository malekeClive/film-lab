import { afterEach, beforeEach, expect, test } from 'vitest'
import { Renderer } from '@/lib/engine/renderer'
import { exportImage } from '@/lib/export/export-image'
import { decodeImage, downscale } from '@/lib/image/decode'
import { IDENTITY_RECIPE } from '@/lib/recipes/recipe'
import { colorChart, encodeImage } from '@/lib/testing/fixtures'

let renderer: Renderer

beforeEach(() => {
  renderer = new Renderer(new OffscreenCanvas(64, 64))
})
afterEach(() => {
  renderer.dispose()
  renderer.gl.getExtension('WEBGL_lose_context')?.loseContext()
})

test('12 MP: full-resolution export, with timings', async () => {
  const chart = colorChart(4000, 3000)
  const blob = await encodeImage(chart, 'image/jpeg')
  const time = async <T,>(label: string, run: () => Promise<T>) => {
    const start = performance.now()
    const value = await run()
    console.log(`${label}: ${Math.round(performance.now() - start)} ms`)
    return value
  }
  const small = await time('decode + proxy', async () => {
    const { bitmap, info } = await decodeImage(blob)
    const proxy = await downscale(bitmap, 2048)
    bitmap.close()
    return { proxy: proxy!, info }
  })
  expect([small.proxy.width, small.proxy.height]).toEqual([2048, 1536])
  await time('preview upload + render + readback', async () => {
    renderer.setPreview(small.proxy, small.info)
    renderer.renderPreview(IDENTITY_RECIPE)
    renderer.readPreview()
  })
  const png = await time('PNG export', () => exportImage(renderer, blob, IDENTITY_RECIPE, 'png'))
  const jpeg = await time('JPEG export', () => exportImage(renderer, blob, IDENTITY_RECIPE, 'jpeg'))
  expect([png.width, png.height, jpeg.width, jpeg.height]).toEqual([4000, 3000, 4000, 3000])
})
