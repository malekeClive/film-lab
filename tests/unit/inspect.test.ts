import { deflateSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { parseExif } from '@/lib/image/exif'
import { identifyProfile } from '@/lib/image/icc'
import { inspectImage } from '@/lib/image/inspect'
import {
  exifSegment, iccProfile, iccSegment, jpegHeader, join, P3_XYZ, pngHeader, SRGB_XYZ, tiffBlock, withSegments,
} from '@/lib/testing/fixtures'

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

describe('EXIF', () => {
  test.each([false, true])('reads both tags, little endian: %s', (little) => {
    expect(parseExif(tiffBlock(6, { little, colorSpace: 0xffff }))).toEqual({ orientation: 6, uncalibratedColor: true })
  })
  test('invalid or truncated data means upright', () => {
    expect(parseExif(tiffBlock(9)).orientation).toBe(1)
    expect(parseExif(tiffBlock(6).subarray(0, 12)).orientation).toBe(1)
    expect(parseExif(new Uint8Array()).orientation).toBe(1)
  })
})

describe('ICC', () => {
  test('judges by numbers, not name', () => {
    expect(identifyProfile(iccProfile({ colorants: SRGB_XYZ, name: 'c2' })).kind).toBe('srgb')
    expect(identifyProfile(iccProfile({ colorants: P3_XYZ, name: 'sRGB' })).kind).toBe('other-rgb')
    expect(identifyProfile(iccProfile({ colorants: SRGB_XYZ, gamma: 1.8 })).kind).toBe('other-rgb')
  })
  test('reads the curve form with offsets, as Chrome writes it', () => {
    expect(identifyProfile(iccProfile({ colorants: SRGB_XYZ, offsets: [0, 0] })).kind).toBe('srgb')
    expect(identifyProfile(iccProfile({ colorants: SRGB_XYZ, offsets: [0.05, 0.05] })).kind).toBe('other-rgb')
  })
  test('truncated profile is unknown', () => {
    expect(identifyProfile(iccProfile({ colorants: SRGB_XYZ }).subarray(0, 150)).kind).toBe('unknown')
  })
})

describe('inspectImage', () => {
  test('orientation 5 to 8 swaps the reported size', async () => {
    const info = await inspectImage(withSegments(jpegHeader(40, 30), exifSegment(tiffBlock(6))))
    expect(info).toMatchObject({ width: 30, height: 40, orientation: 6, isSrgb: true, warnings: [] })
  })

  test('the first of two EXIF blocks wins, as in browsers', async () => {
    const info = await inspectImage(withSegments(jpegHeader(40, 30), exifSegment(tiffBlock(6)), exifSegment(tiffBlock(1))))
    expect(info.orientation).toBe(6)
  })

  test('reassembles a split ICC profile and warns when it is not sRGB', async () => {
    const icc = iccProfile({ colorants: P3_XYZ, name: 'Display P3' })
    const info = await inspectImage(
      withSegments(jpegHeader(4, 4), iccSegment(icc.subarray(100), 2, 2), iccSegment(icc.subarray(0, 100), 1, 2)),
    )
    expect(info.isSrgb).toBe(false)
    expect(info.warnings[0]).toContain('Display P3')
  })

  test('PNG iCCP, gamma, 16-bit and alpha', async () => {
    const icc = deflateSync(iccProfile({ colorants: SRGB_XYZ, name: 'sRGB' }))
    const tagged = await inspectImage(pngHeader({ colorType: 6 }, [['iCCP', join(ascii('x\0\0'), icc)]]))
    expect(tagged).toMatchObject({ isSrgb: true, hasAlpha: true, warnings: [] })
    const gamma = await inspectImage(pngHeader({ bitDepth: 16 }, [['gAMA', new Uint8Array([0, 1, 0x86, 0xa0])]]))
    expect(gamma.isSrgb).toBe(false)
    expect(gamma.warnings).toHaveLength(2)
  })

  test('uncalibrated color without a profile warns', async () => {
    const info = await inspectImage(withSegments(jpegHeader(4, 4), exifSegment(tiffBlock(1, { colorSpace: 0xffff }))))
    expect(info.warnings[0]).toContain('uncalibrated')
  })

  test.each([
    ['HEIC', join([0, 0, 0, 24], ascii('ftypheic')), 'HEIC/HEIF'],
    ['text', ascii('hello, not an image'), 'not a JPEG or PNG'],
    ['empty', new Uint8Array(), 'not a JPEG or PNG'],
    ['CMYK', jpegHeader(4, 4, 4), 'CMYK'],
    ['12-bit JPEG', jpegHeader(4, 4, 3, 12), '12-bit'],
    ['HDR PNG', pngHeader({}, [['cICP', new Uint8Array([9, 16, 0, 1])]]), 'HDR'],
    ['oversized', jpegHeader(10000, 10000), 'limit is 64 MP'],
    ['truncated JPEG', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]), 'damaged'],
    ['truncated PNG', pngHeader().subarray(0, 14), 'damaged'],
  ])('rejects %s with a clear message', async (_name, bytes, message) => {
    await expect(inspectImage(bytes)).rejects.toThrow(message)
  })
})
