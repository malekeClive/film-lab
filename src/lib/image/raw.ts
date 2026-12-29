import { FilmLabError } from './errors'
import { parseExif } from './exif'

/**
 * Camera RAW files usually carry a finished JPEG made by the camera. Film Lab
 * uses that JPEG; it never develops the sensor data itself.
 */

export type RawType = 'DNG' | 'RAF' | 'NEF' | 'ARW' | 'CR2'
export const RAW_EXTENSIONS = ['.dng', '.raf', '.nef', '.arw', '.cr2']

export interface EmbeddedJpeg {
  type: RawType
  /** A complete JPEG. Its first EXIF block holds the right orientation. */
  jpeg: Uint8Array<ArrayBuffer>
}

/** Anything smaller is only an icon for file lists. */
const MIN_LONG_EDGE = 640
const RAF_MAGIC = 'FUJIFILMCCD-RAW '

const TAG = {
  compression: 0x0103, photometric: 0x0106, make: 0x010f, stripOffsets: 0x0111, stripByteCounts: 0x0117,
  subIfds: 0x014a, jpegOffset: 0x0201, jpegLength: 0x0202, dngVersion: 0xc612,
} as const
/** Photometric values of sensor data: color filter array and linear RAW. */
const SENSOR_DATA = [32803, 34892]

interface Frame {
  width: number
  height: number
}

/** Frame size of a JPEG that browsers can show, or null. Sensor data is often lossless JPEG, which they cannot. */
function displayableFrame(jpeg: Uint8Array): Frame | null {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return null
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength)
  let offset = 2
  while (offset + 10 <= jpeg.length && jpeg[offset] === 0xff) {
    const marker = jpeg[offset + 1]
    if (marker === 0xff) {
      offset += 1 // fill byte
      continue
    }
    if (marker >= 0xc0 && marker <= 0xc2) {
      const channels = jpeg[offset + 9]
      if (jpeg[offset + 4] !== 8 || (channels !== 1 && channels !== 3)) return null
      return { width: view.getUint16(offset + 7), height: view.getUint16(offset + 5) }
    }
    if (marker === 0xc3 || marker === 0xda || marker === 0xd9) return null
    offset += 2 + view.getUint16(offset + 2)
  }
  return null
}

type Ifd = Map<number, number[]>

/** Reads every image directory of a TIFF file, sub-directories included. */
function readDirectories(bytes: Uint8Array, little: boolean): Ifd[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const wanted = new Set<number>(Object.values(TAG))
  const queue = [view.getUint32(4, little)]
  const seen = new Set<number>([0])
  const directories: Ifd[] = []
  while (queue.length > 0 && directories.length < 64) {
    const start = queue.shift()!
    if (seen.has(start) || start + 2 > bytes.length) continue
    seen.add(start)
    const ifd: Ifd = new Map()
    const count = view.getUint16(start, little)
    const end = start + 2 + count * 12
    if (end > bytes.length) continue // damaged directory; the others may be fine
    for (let entry = start + 2; entry < end; entry += 12) {
      const tag = view.getUint16(entry, little)
      if (!wanted.has(tag)) continue
      const type = view.getUint16(entry + 2, little)
      const size = type === 3 ? 2 : type === 4 || type === 13 ? 4 : 1
      const length = Math.min(view.getUint32(entry + 4, little), 256)
      const at = size * length <= 4 ? entry + 8 : view.getUint32(entry + 8, little)
      if (at + size * length > bytes.length) continue
      ifd.set(tag, Array.from({ length }, (_, i) =>
        size === 2 ? view.getUint16(at + i * 2, little) : size === 4 ? view.getUint32(at + i * 4, little) : bytes[at + i],
      ))
    }
    directories.push(ifd)
    queue.push(...(ifd.get(TAG.subIfds) ?? []))
    if (end + 4 <= bytes.length) queue.push(view.getUint32(end, little))
  }
  return directories
}

function tiffRawType(bytes: Uint8Array, directories: Ifd[]): RawType | null {
  if (directories.some((ifd) => ifd.has(TAG.dngVersion))) return 'DNG'
  if (bytes[8] === 0x43 && bytes[9] === 0x52) return 'CR2'
  const make = String.fromCharCode(...(directories[0]?.get(TAG.make) ?? [])).toUpperCase()
  if (make.startsWith('NIKON')) return 'NEF'
  return make.startsWith('SONY') ? 'ARW' : null
}

/** Where a directory may point to a JPEG, as offset and length. */
function jpegRange(ifd: Ifd): [offset: number, length: number] | null {
  const offset = ifd.get(TAG.jpegOffset)?.[0]
  const length = ifd.get(TAG.jpegLength)?.[0]
  if (offset && length) return [offset, length]
  const strips = ifd.get(TAG.stripOffsets)
  const counts = ifd.get(TAG.stripByteCounts)
  const isJpeg = [6, 7].includes(ifd.get(TAG.compression)?.[0] ?? 0)
  const isSensorData = SENSOR_DATA.includes(ifd.get(TAG.photometric)?.[0] ?? 0)
  return isJpeg && !isSensorData && strips?.length === 1 && counts?.length === 1 ? [strips[0], counts[0]] : null
}

/** Puts an EXIF block with these two values first. Browsers and Film Lab use the first block. */
function withExif(jpeg: Uint8Array, orientation: number, uncalibratedColor: boolean): Uint8Array<ArrayBuffer> {
  const exif = new Uint8Array(4 + 6 + 56)
  const view = new DataView(exif.buffer)
  view.setUint16(0, 0xffe1)
  view.setUint16(2, exif.length - 2)
  exif.set([0x45, 0x78, 0x69, 0x66], 4) // "Exif", then two zero bytes
  const entry = (at: number, tag: number, type: number, value: number) => {
    view.setUint16(at, tag)
    view.setUint16(at + 2, type)
    view.setUint32(at + 4, 1)
    if (type === 3) view.setUint16(at + 8, value)
    else view.setUint32(at + 8, value)
  }
  const tiff = 10
  view.setUint32(tiff, 0x4d4d002a)
  view.setUint32(tiff + 4, 8)
  view.setUint16(tiff + 8, 2)
  entry(tiff + 10, 0x0112, 3, orientation)
  entry(tiff + 22, 0x8769, 4, 38)
  view.setUint16(tiff + 38, 1)
  entry(tiff + 40, 0xa001, 3, uncalibratedColor ? 0xffff : 1)

  const out = new Uint8Array(jpeg.length + exif.length)
  out.set(jpeg.subarray(0, 2))
  out.set(exif, 2)
  out.set(jpeg.subarray(2), 2 + exif.length)
  return out
}

/** The EXIF block inside a JPEG, as a TIFF block. Empty when there is none. */
function exifOf(jpeg: Uint8Array): Uint8Array {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength)
  let offset = 2
  while (offset + 10 <= jpeg.length && jpeg[offset] === 0xff && jpeg[offset + 1] !== 0xda) {
    const length = view.getUint16(offset + 2)
    if (jpeg[offset + 1] === 0xe1 && view.getUint32(offset + 4) === 0x45786966) {
      return jpeg.subarray(offset + 10, offset + 2 + length)
    }
    offset += 2 + length
  }
  return new Uint8Array()
}

/**
 * Finds the largest JPEG inside a camera RAW file. Returns null when the file is
 * not one of the supported RAW types; throws when it is, but has no usable JPEG.
 */
export function extractEmbeddedJpeg(bytes: Uint8Array): EmbeddedJpeg | null {
  if (bytes.length < 16) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let type: RawType
  let ranges: [offset: number, length: number][]
  let container = { orientation: 1, uncalibratedColor: false }
  if (String.fromCharCode(...bytes.subarray(0, 16)) === RAF_MAGIC) {
    type = 'RAF'
    ranges = bytes.length >= 92 ? [[view.getUint32(84), view.getUint32(88)]] : []
  } else {
    const order = view.getUint16(0)
    const little = order === 0x4949
    if ((!little && order !== 0x4d4d) || view.getUint16(2, little) !== 42) return null
    const directories = readDirectories(bytes, little)
    const found = tiffRawType(bytes, directories)
    if (!found) return null
    type = found
    ranges = directories.map(jpegRange).filter((range) => range !== null)
    container = parseExif(bytes)
  }

  let best: { jpeg: Uint8Array; frame: Frame } | null = null
  for (const [offset, length] of ranges) {
    if (offset + length > bytes.length) continue
    const jpeg = bytes.subarray(offset, offset + length)
    const frame = displayableFrame(jpeg)
    if (frame && (!best || frame.width * frame.height > best.frame.width * best.frame.height)) best = { jpeg, frame }
  }
  if (!best || Math.max(best.frame.width, best.frame.height) < MIN_LONG_EDGE) {
    throw new FilmLabError(
      `This ${type} file has no embedded JPEG of a usable size. Export a JPEG from your RAW editor and import that.`,
    )
  }

  const own = parseExif(exifOf(best.jpeg))
  // Most embedded JPEGs lie the way the sensor does, and only the RAW file says
  // how to turn them. One that is already taller than wide was turned before.
  const alreadyTurned = container.orientation >= 5 && best.frame.height > best.frame.width
  const orientation = own.orientation !== 1 ? own.orientation : alreadyTurned ? 1 : container.orientation
  return {
    type,
    jpeg: withExif(best.jpeg, orientation, own.uncalibratedColor || container.uncalibratedColor),
  }
}
