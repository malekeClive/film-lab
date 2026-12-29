import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { linearToSrgb, srgbToLinear } from '@/lib/engine/color'
import { Renderer } from '@/lib/engine/renderer'
import { FULLSCREEN_VERTEX, TRANSFER_GLSL } from '@/lib/engine/shaders'
import { exportImage } from '@/lib/export/export-image'
import { decodeImage } from '@/lib/image/decode'
import { IDENTITY_RECIPE } from '@/lib/recipes/recipe'
import { colorChart, compare, encodeImage, exifSegment, tiffBlock, withSegments } from '@/lib/testing/fixtures'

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

test('GPU transfer functions match the CPU reference', () => {
  const { gl } = renderer
  expect(gl.getExtension('EXT_color_buffer_float')).not.toBeNull()
  const program = gl.createProgram()
  const fragment = `#version 300 es
precision highp float;
out vec4 o;
${TRANSFER_GLSL}
void main() {
  float v = floor(gl_FragCoord.x) / 255.0;
  o = vec4(srgbToLinear(vec3(v)).r, linearToSrgb(vec3(v)).r, 0.0, 1.0);
}`
  for (const [type, source] of [[gl.VERTEX_SHADER, FULLSCREEN_VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 256, 1)
  const texture = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  gl.viewport(0, 0, 256, 1)
  gl.useProgram(program)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  const out = new Float32Array(1024)
  gl.readPixels(0, 0, 256, 1, gl.RGBA, gl.FLOAT, out)

  let worst = 0
  for (let i = 0; i < 256; i++) {
    worst = Math.max(worst, Math.abs(out[i * 4] - srgbToLinear(i / 255)), Math.abs(out[i * 4 + 1] - linearToSrgb(i / 255)))
  }
  console.log(`transfer function max error: ${worst.toExponential(2)}`)
  expect(worst).toBeLessThan(1e-5)
})

test('identity preserves every code and gray stays neutral', async () => {
  const chart = colorChart(512, 64)
  const out = await preview(await encodeImage(chart))
  const result = compare(out, chart.data)
  console.log('identity', result)
  expect(result.max).toBe(0)
})

test('straight alpha passes through without touching color', async () => {
  const image = colorChart(256, 8)
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 128
  const blob = await encodeImage(image)
  const { bitmap } = await decodeImage(blob)
  const reference = new OffscreenCanvas(256, 8).getContext('2d')!
  reference.drawImage(bitmap, 0, 0)
  const out = await preview(blob)
  // The 2D canvas premultiplies, so the fixture itself is only good to 1 code.
  expect(compare(out, reference.getImageData(0, 0, 256, 8).data).max).toBeLessThanOrEqual(1)
})

describe('EXIF orientation', () => {
  // Stored corners: TL red, TR green, BL blue, BR white. Expected upright TL, TR, BL, BR.
  const [R, G, B, W] = ['R', 'G', 'B', 'W']
  const expected: Record<number, string[]> = {
    1: [R, G, B, W], 2: [G, R, W, B], 3: [W, B, G, R], 4: [B, W, R, G],
    5: [R, B, G, W], 6: [B, R, W, G], 7: [W, G, B, R], 8: [G, W, R, B],
  }
  const name = ([r, g, b]: number[]) => (r > 128 && g > 128 && b > 128 ? W : r > 128 ? R : g > 128 ? G : B)

  test.each([1, 2, 3, 4, 5, 6, 7, 8])('orientation %i in preview and export', async (orientation) => {
    const width = 64
    const height = 32
    const stored = new ImageData(width, height)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const color = y < 16 ? (x < 32 ? [255, 0, 0] : [0, 255, 0]) : x < 32 ? [0, 0, 255] : [255, 255, 255]
        stored.data.set([...color, 255], (y * width + x) * 4)
      }
    }
    const jpeg = new Uint8Array(await (await encodeImage(stored, 'image/jpeg')).arrayBuffer())
    const blob = new Blob([withSegments(jpeg, exifSegment(tiffBlock(orientation)))])
    const [w, h] = orientation >= 5 ? [height, width] : [width, height]
    const corners = (data: ArrayLike<number>) =>
      [[4, 4], [w - 5, 4], [4, h - 5], [w - 5, h - 5]].map(([x, y]) => name(pixel(data, w, x, y)))

    expect(corners(await preview(blob))).toEqual(expected[orientation])
    const exported = await exportImage(renderer, blob, IDENTITY_RECIPE, 'png')
    expect([exported.width, exported.height]).toEqual([w, h])
    expect(corners(await preview(exported.blob))).toEqual(expected[orientation])
  })
})

test('Display P3 is converted to sRGB, with a warning', async () => {
  const image = new ImageData(new Uint8ClampedArray([200, 100, 50, 255]), 1, 1, { colorSpace: 'display-p3' })
  const blob = await encodeImage(image, 'image/png', 'display-p3')
  const { bitmap, info } = await decodeImage(blob)
  bitmap.close()
  expect(info.isSrgb).toBe(false)
  expect(info.warnings).toHaveLength(1)

  const [r, g, b] = [200, 100, 50].map((v) => srgbToLinear(v / 255))
  const expected = [
    1.2249401 * r - 0.2249402 * g,
    -0.0420569 * r + 1.0420571 * g,
    -0.0196376 * r - 0.0786361 * g + 1.0982735 * b,
  ].map((v) => Math.round(linearToSrgb(Math.min(1, Math.max(0, v))) * 255))
  const actual = pixel(await preview(blob), 1, 0, 0)
  console.log('P3 to sRGB', { expected, actual })
  expect(compare(actual, expected).max).toBeLessThanOrEqual(2)
})

test('split draws original and processed with the same framing', async () => {
  const chart = colorChart(64, 64)
  await preview(await encodeImage(chart))
  const { gl } = renderer
  const grab = (split: number) => {
    renderer.draw({ zoom: 1, center: { x: 32, y: 32 } }, split)
    const out = new Uint8Array(64 * 64 * 4)
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, out)
    return out
  }
  const original = grab(1)
  expect(compare(grab(0), original).max).toBe(0)
  expect(compare(grab(0.5), original).max).toBe(0)
  // Canvas rows are bottom-up; row 63 is the top of the image.
  expect(pixel(original, 64, 10, 63)).toEqual(pixel(chart.data, 64, 10, 0))
})

test('repeated imports and exports free every GPU object', async () => {
  const { gl } = renderer
  let live = 0
  for (const kind of ['Texture', 'Framebuffer'] as const) {
    const create = gl[`create${kind}`].bind(gl) as () => never
    const remove = gl[`delete${kind}`].bind(gl) as (object: unknown) => void
    Object.assign(gl, {
      [`create${kind}`]: () => (live++, create()),
      [`delete${kind}`]: (object: unknown) => (object && live--, remove(object)),
    })
  }
  const blob = await encodeImage(colorChart(200, 100))
  for (let i = 0; i < 10; i++) {
    await preview(blob)
    await exportImage(renderer, blob, IDENTITY_RECIPE, 'png', undefined, 64)
  }
  expect(live).toBe(4) // the current preview: two textures and two framebuffers
  renderer.clearPreview()
  expect(live).toBe(0)
})

test('recovers after context loss, and export reports the loss', async () => {
  const blob = await encodeImage(colorChart(64, 64))
  const before = await preview(blob)
  const lose = renderer.gl.getExtension('WEBGL_lose_context')!
  const event = (type: string) => new Promise((resolve) => renderer.canvas.addEventListener(type, (e) => (e.preventDefault(), resolve(e)), { once: true }))

  const lost = event('webglcontextlost')
  lose.loseContext()
  await lost
  await expect(exportImage(renderer, blob, IDENTITY_RECIPE, 'png')).rejects.toThrow('graphics context was lost')

  const restored = event('webglcontextrestored')
  lose.restoreContext()
  await restored
  renderer.restore()
  expect(compare(await preview(blob), before).max).toBe(0)
})
