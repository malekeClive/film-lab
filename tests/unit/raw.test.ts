import { describe, expect, test } from 'vitest'
import { inspectImage } from '@/lib/image/inspect'
import { extractEmbeddedJpeg, type RawType } from '@/lib/image/raw'
import {
  asciiEntry, exifSegment, jpegHeader, rafFile, rawFile, tiffBlock, withSegments, type RawDirectory,
} from '@/lib/testing/fixtures'

const big = jpegHeader(3000, 2000)
const small = jpegHeader(800, 600)
const DNG: RawDirectory['entries'] = [[0xc612, 1, [1, 4, 0, 0]]]
const turn = (orientation: number): NonNullable<RawDirectory['entries']>[number] => [0x0112, 3, [orientation]]
/** The same bytes with a lossless frame marker, as sensor data uses. */
const lossless = (jpeg: Uint8Array) => jpeg.map((byte, i) => (i === 3 ? 0xc3 : byte))

async function inspect(file: Uint8Array) {
  const found = extractEmbeddedJpeg(file)!
  return { type: found.type, ...(await inspectImage(found.jpeg)) }
}

const cameras: [RawType, Uint8Array][] = [
  ['NEF', rawFile([{ entries: [asciiEntry(0x010f, 'NIKON CORPORATION')], children: [{ jpeg: { data: big, as: 'pointer' } }, {}] }], { little: false })],
  ['ARW', rawFile([{ entries: [asciiEntry(0x010f, 'SONY')], jpeg: { data: small, as: 'pointer' } }, {}, { jpeg: { data: big, as: 'pointer' } }])],
  ['CR2', rawFile([{ entries: [[0x0103, 3, [6]]], jpeg: { data: big, as: 'strip' } }, { jpeg: { data: small, as: 'pointer' } }], { cr2: true })],
  ['DNG', rawFile([{ entries: DNG, children: [{ entries: [[0x0103, 3, [7]], [0x0106, 3, [6]]], jpeg: { data: big, as: 'strip' } }] }])],
  ['RAF', rafFile(big)],
]

test.each(cameras)('%s: finds the largest embedded JPEG', async (type, file) => {
  expect(await inspect(file)).toMatchObject({ type, format: 'jpeg', width: 3000, height: 2000, orientation: 1, warnings: [] })
})

test('never mistakes sensor data for a photo', async () => {
  const strip = (data: Uint8Array, photometric: number): RawDirectory => ({
    entries: [[0x0103, 3, [7]], [0x0106, 3, [photometric]]], jpeg: { data, as: 'strip' },
  })
  const file = rawFile([{
    entries: DNG,
    children: [strip(lossless(jpegHeader(6000, 4000)), 6), strip(jpegHeader(6000, 4000), 34892), strip(small, 6)],
  }])
  expect(await inspect(file)).toMatchObject({ width: 800, height: 600 })
})

describe('orientation', () => {
  const dng = (jpeg: Uint8Array, orientation: number) =>
    rawFile([{ entries: [...DNG!, turn(orientation)], jpeg: { data: jpeg, as: 'pointer' } }])

  test('comes from the RAW file when the JPEG has none', async () => {
    expect(await inspect(dng(big, 6))).toMatchObject({ orientation: 6, width: 2000, height: 3000 })
  })
  test('the JPEG\'s own value wins', async () => {
    expect(await inspect(dng(withSegments(big, exifSegment(tiffBlock(8))), 6))).toMatchObject({ orientation: 8 })
  })
  test('a JPEG that is already upright is not turned again', async () => {
    expect(await inspect(dng(jpegHeader(2000, 3000), 6))).toMatchObject({ orientation: 1, width: 2000, height: 3000 })
  })
})

test('keeps the warning about uncalibrated color', async () => {
  const { warnings } = await inspect(rafFile(withSegments(big, exifSegment(tiffBlock(1, { colorSpace: 0xffff })))))
  expect(warnings[0]).toContain('uncalibrated')
})

test('explains RAW files without a usable JPEG', () => {
  expect(() => extractEmbeddedJpeg(rawFile([{ entries: DNG }]))).toThrow('This DNG file has no embedded JPEG')
  expect(() => extractEmbeddedJpeg(rafFile(jpegHeader(160, 120)))).toThrow('usable size')
  expect(() => extractEmbeddedJpeg(rafFile(big).subarray(0, 170))).toThrow('usable size')
})

test('leaves other files alone, whatever their bytes', () => {
  for (const file of [big, new Uint8Array(), new Uint8Array(40), rawFile([{ jpeg: { data: big, as: 'pointer' } }])]) {
    expect(extractEmbeddedJpeg(file)).toBeNull()
  }
})

test('damaged directories end in a clear error or no match, never a hang', () => {
  for (const [, file] of cameras) {
    for (let cut = 0; cut < 400; cut++) {
      const damaged = file.slice()
      damaged[(cut * 7) % damaged.length] ^= 0xff
      for (const bytes of [damaged, file.subarray(0, cut)]) {
        try {
          extractEmbeddedJpeg(bytes)
        } catch (error) {
          expect((error as Error).name).toBe('FilmLabError')
        }
      }
    }
  }
})
