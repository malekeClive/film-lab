/** Synthetic image fixtures for tests. Nothing here ships in the app bundle. */

const bytesOf = (value: string) => Uint8Array.from(value, (c) => c.charCodeAt(0))

export function join(...parts: (Uint8Array | number[])[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(parts.flatMap((part) => [...part]))
}

const u16 = (v: number) => [(v >> 8) & 255, v & 255]
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]

export function tiffBlock(orientation: number, options: { little?: boolean; colorSpace?: number } = {}) {
  const { little = false, colorSpace } = options
  const s = (v: number) => (little ? u16(v).reverse() : u16(v))
  const l = (v: number) => (little ? u32(v).reverse() : u32(v))
  const entries = [[...s(0x0112), ...s(3), ...l(1), ...s(orientation), 0, 0]]
  if (colorSpace !== undefined) entries.push([...s(0x8769), ...s(4), ...l(1), ...l(8 + 2 + 24 + 4)])
  const main = [...(little ? bytesOf('II') : bytesOf('MM')), ...s(42), ...l(8), ...s(entries.length), ...entries.flat(), ...l(0)]
  const sub = colorSpace === undefined ? [] : [...s(1), ...s(0xa001), ...s(3), ...l(1), ...s(colorSpace), 0, 0, ...l(0)]
  return new Uint8Array([...main, ...sub])
}

const segment = (marker: number, payload: Uint8Array) => join([0xff, marker], u16(payload.length + 2), payload)

export const exifSegment = (tiff: Uint8Array) => segment(0xe1, join(bytesOf('Exif\0\0'), tiff))
export const iccSegment = (icc: Uint8Array, index = 1, count = 1) =>
  segment(0xe2, join(bytesOf('ICC_PROFILE\0'), [index, count], icc))

/** Inserts segments straight after SOI. */
export const withSegments = (jpeg: Uint8Array, ...segments: Uint8Array[]) =>
  join(jpeg.subarray(0, 2), ...segments, jpeg.subarray(2))

/** Header-only JPEG: enough for inspection, not for decoding. */
export const jpegHeader = (width: number, height: number, channels = 3, bitDepth = 8) =>
  join([0xff, 0xd8], segment(0xc0, new Uint8Array([bitDepth, ...u16(height), ...u16(width), channels])), [0xff, 0xda, 0, 2])

const pngChunk = (type: string, data: Uint8Array) => join(u32(data.length), bytesOf(type), data, [0, 0, 0, 0])

/** Header-only PNG with zeroed CRCs. */
export const pngHeader = (
  options: { width?: number; height?: number; bitDepth?: number; colorType?: number } = {},
  chunks: [type: string, data: Uint8Array][] = [],
) =>
  join(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk('IHDR', new Uint8Array([...u32(options.width ?? 4), ...u32(options.height ?? 3), options.bitDepth ?? 8, options.colorType ?? 2, 0, 0, 0])),
    ...chunks.map(([type, data]) => pngChunk(type, data)),
    pngChunk('IEND', new Uint8Array()),
  )

/** Matrix profile with a parametric sRGB-shaped curve or a plain gamma. */
export function iccProfile(options: { colorants: number[][]; gamma?: number; space?: string; name?: string }) {
  const { colorants, gamma, space = 'RGB ', name = 'Test profile' } = options
  const fixed = (v: number) => u32(Math.round(v * 65536))
  const curve =
    gamma === undefined
      ? join(bytesOf('para'), u32(0), u16(3), u16(0), ...[2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].map(fixed))
      : join(bytesOf('curv'), u32(0), u32(1), u16(Math.round(gamma * 256)))
  const tags: [string, Uint8Array][] = [
    ['desc', join(bytesOf('desc'), u32(0), u32(name.length + 1), bytesOf(name), [0])],
    ...colorants.map((xyz, i): [string, Uint8Array] => [`${'rgb'[i]}XYZ`, join(bytesOf('XYZ '), u32(0), ...xyz.map(fixed))]),
    ...['r', 'g', 'b'].map((c): [string, Uint8Array] => [`${c}TRC`, curve]),
  ]
  const header = new Uint8Array(128)
  header.set(bytesOf(space), 16)
  header.set(bytesOf('acsp'), 36)
  let offset = 132 + tags.length * 12
  const table: number[] = []
  for (const [tag, data] of tags) {
    table.push(...bytesOf(tag), ...u32(offset), ...u32(data.length))
    offset += data.length
  }
  return join(header, u32(tags.length), table, ...tags.map(([, data]) => data))
}

export const SRGB_XYZ = [[0.4361, 0.2225, 0.0139], [0.3851, 0.7169, 0.0971], [0.1431, 0.0606, 0.7141]]
export const P3_XYZ = [[0.5151, 0.2412, -0.0011], [0.292, 0.6922, 0.0419], [0.1571, 0.0666, 0.7841]]

/** Gray ramp of all 256 codes, RGB primaries ramps, then pseudo-random colors. */
export function colorChart(width: number, height: number): ImageData {
  const image = new ImageData(width, height)
  let seed = 0x2f6e2b1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const code = x & 255
      const band = y & 7
      if (band === 0) image.data.set([code, code, code], i)
      else if (band <= 3) image.data[i + band - 1] = code
      else {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        image.data.set([seed >>> 24, (seed >>> 16) & 255, (seed >>> 8) & 255], i)
      }
      image.data[i + 3] = 255
    }
  }
  return image
}

export async function encodeImage(
  image: ImageData,
  type: 'image/png' | 'image/jpeg' = 'image/png',
  colorSpace: PredefinedColorSpace = 'srgb',
): Promise<Blob> {
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d', { colorSpace })!.putImageData(image, 0, 0)
  return canvas.convertToBlob({ type, quality: 1 })
}

export function compare(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) throw new Error(`Length mismatch: ${a.length} vs ${b.length}`)
  let max = 0
  let differing = 0
  for (let i = 0; i < a.length; i++) {
    const delta = Math.abs(a[i] - b[i])
    if (delta > 0) differing++
    if (delta > max) max = delta
  }
  return { max, differing }
}
