import { FilmLabError } from './errors'
import { parseExif, type ExifInfo } from './exif'
import { identifyProfile, type ProfileInfo } from './icc'
import type { RawType } from './raw'

/** Upper bound on decoded pixels. 64 MP is 256 MB as RGBA8. See docs/DECISIONS.md. */
export const MAX_PIXELS = 64_000_000

export interface ImageInfo {
  format: 'jpeg' | 'png'
  /** The camera RAW type this JPEG was taken from. */
  embeddedIn?: RawType
  /** Size as shown, after EXIF orientation. */
  width: number
  height: number
  orientation: number
  hasAlpha: boolean
  /** True when stored values are already sRGB and must not be converted. */
  isSrgb: boolean
  colorLabel: string
  warnings: string[]
}

interface RawHeader {
  format: 'jpeg' | 'png'
  width: number
  height: number
  bitDepth: number
  channels: number
  hasAlpha: boolean
  exif: ExifInfo
  profile: ProfileInfo | null
  extraWarnings: string[]
}

const NO_EXIF: ExifInfo = { orientation: 1, uncalibratedColor: false }

const text = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end))

function identifyUnsupported(bytes: Uint8Array): string {
  const head = text(bytes, 0, 4)
  if (text(bytes, 4, 8) === 'ftyp') {
    if (text(bytes, 8, 12) === 'crx ') return 'Canon CR3'
    return text(bytes, 8, 12).startsWith('avi') ? 'AVIF' : 'HEIC/HEIF'
  }
  if (head === 'RIFF' && text(bytes, 8, 12) === 'WEBP') return 'WebP'
  if (head === 'GIF8') return 'GIF'
  if (head === 'II*\0' || head === 'MM\0*') return 'TIFF and this kind of camera RAW'
  if (head === 'IIRO' || head === 'IIRS' || head === 'IIU\0') return 'This kind of camera RAW'
  return ''
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

function readJpeg(bytes: Uint8Array): RawHeader {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const iccParts: { index: number; data: Uint8Array }[] = []
  let exif: ExifInfo | null = null
  let frame: { width: number; height: number; bitDepth: number; channels: number } | null = null
  let gainMap = false

  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) throw new FilmLabError('This JPEG is damaged: its header cannot be read.')
    const marker = bytes[offset + 1]
    if (marker === 0xff) {
      offset += 1 // fill byte
      continue
    }
    if (marker === 0xda || marker === 0xd9) break
    const length = view.getUint16(offset + 2)
    const start = offset + 4
    const end = offset + 2 + length

    const isFrame =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) {
      frame = {
        bitDepth: bytes[start],
        height: view.getUint16(start + 1),
        width: view.getUint16(start + 3),
        channels: bytes[start + 5],
      }
    } else if (marker === 0xe1 && text(bytes, start, start + 6) === 'Exif\0\0') {
      exif ??= parseExif(bytes.subarray(start + 6, end)) // like browsers, the first block wins
    } else if (marker === 0xe1 && text(bytes, start, start + 28) === 'http://ns.adobe.com/xap/1.0/') {
      gainMap ||= new TextDecoder().decode(bytes.subarray(start, end)).includes('hdr-gain-map')
    } else if (marker === 0xe2 && text(bytes, start, start + 12) === 'ICC_PROFILE\0') {
      iccParts.push({ index: bytes[start + 12], data: bytes.subarray(start + 14, end) })
    }
    offset = end
  }

  if (!frame) throw new FilmLabError('This JPEG is damaged: it has no image frame.')
  iccParts.sort((a, b) => a.index - b.index)
  return {
    format: 'jpeg',
    ...frame,
    hasAlpha: false,
    exif: exif ?? NO_EXIF,
    profile: iccParts.length ? identifyProfile(concat(iccParts.map((p) => p.data))) : null,
    extraWarnings: gainMap
      ? ['This photo carries an HDR gain map. Only its standard (SDR) image is used.']
      : [],
  }
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function readPng(bytes: Uint8Array): Promise<RawHeader> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const colorType = bytes[25]
  const header: RawHeader = {
    format: 'png',
    width: view.getUint32(16),
    height: view.getUint32(20),
    bitDepth: bytes[24],
    channels: colorType === 0 || colorType === 4 ? 1 : 3,
    hasAlpha: colorType === 4 || colorType === 6,
    exif: NO_EXIF,
    profile: null,
    extraWarnings: [],
  }

  let hasSrgbChunk = false
  let gamma = 0
  let cicp: ProfileInfo | null = null
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = text(bytes, offset + 4, offset + 8)
    const start = offset + 8
    const data = bytes.subarray(start, start + length)
    if (type === 'IEND') break
    if (type === 'tRNS') header.hasAlpha = true
    if (type === 'sRGB') hasSrgbChunk = true
    if (type === 'gAMA' && length === 4) gamma = view.getUint32(start)
    if (type === 'eXIf') header.exif = parseExif(data)
    if (type === 'acTL') header.extraWarnings.push('Animated PNG: only the first frame is used.')
    if (type === 'cICP') {
      const [primaries, transfer] = data
      if (transfer === 16 || transfer === 18) {
        throw new FilmLabError('HDR images (PQ or HLG) are not supported. Export an SDR sRGB copy and import that.')
      }
      cicp =
        primaries === 1 && transfer === 13
          ? { kind: 'srgb', description: 'sRGB' }
          : { kind: 'other-rgb', description: `CICP primaries ${primaries}, transfer ${transfer}` }
    }
    if (type === 'iCCP') {
      const nameEnd = data.indexOf(0)
      try {
        header.profile = identifyProfile(await inflate(data.subarray(nameEnd + 2)))
      } catch {
        header.profile = { kind: 'unknown', description: 'Unreadable profile' }
      }
    }
    offset = start + length + 4
  }

  // PNG precedence: cICP, then iCCP, then sRGB, then gAMA.
  header.profile = cicp ?? header.profile
  if (!header.profile && !hasSrgbChunk && gamma !== 0 && Math.abs(gamma - 45455) > 500) {
    header.profile = { kind: 'other-rgb', description: `PNG gamma ${(gamma / 100000).toFixed(3)}` }
  }
  return header
}

/** Reads and validates headers. Throws FilmLabError for anything Film Lab must not render. */
export async function inspectImage(bytes: Uint8Array): Promise<ImageInfo> {
  let raw: RawHeader
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) raw = readJpeg(bytes)
    else if (text(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') raw = await readPng(bytes)
    else {
      const found = identifyUnsupported(bytes)
      throw new FilmLabError(
        found
          ? `${found} files are not supported. Convert the photo to JPEG or PNG first.`
          : 'This file is not a JPEG or PNG image, or a supported camera RAW file.',
      )
    }
  } catch (error) {
    if (error instanceof RangeError) throw new FilmLabError('This image is damaged or incomplete.')
    throw error
  }

  const { profile, exif } = raw
  if (!(raw.width > 0 && raw.height > 0)) throw new FilmLabError('This image is damaged: its size is zero.')
  if (raw.channels === 4 || profile?.kind === 'cmyk') {
    throw new FilmLabError('CMYK images are not supported. Convert the photo to sRGB first.')
  }
  if (raw.format === 'jpeg' && raw.bitDepth !== 8) {
    throw new FilmLabError(`${raw.bitDepth}-bit JPEGs are not supported. Use an 8-bit JPEG.`)
  }
  if (raw.width * raw.height > MAX_PIXELS) {
    const size = ((raw.width * raw.height) / 1e6).toFixed(1)
    throw new FilmLabError(
      `This image is ${size} MP (${raw.width} × ${raw.height}). The limit is ${MAX_PIXELS / 1e6} MP. Resize it and import again.`,
    )
  }

  const warnings = [...raw.extraWarnings]
  const isSrgb = !profile || profile.kind === 'srgb'
  if (!isSrgb) {
    warnings.push(
      `Color profile “${profile.description}” is not sRGB. The browser converted the photo to sRGB; colors outside sRGB are clipped.`,
    )
  } else if (!profile && exif.uncalibratedColor) {
    warnings.push(
      'The camera marked the color space as uncalibrated (often Adobe RGB) but embedded no profile. The photo is read as sRGB, so colors may be wrong.',
    )
  }
  if (raw.bitDepth === 16) warnings.push('16-bit PNG: reduced to 8 bits per channel on import.')

  const swapped = exif.orientation >= 5
  return {
    format: raw.format,
    width: swapped ? raw.height : raw.width,
    height: swapped ? raw.width : raw.height,
    orientation: exif.orientation,
    hasAlpha: raw.hasAlpha,
    isSrgb,
    colorLabel: profile ? profile.description : 'Untagged, read as sRGB',
    warnings,
  }
}
