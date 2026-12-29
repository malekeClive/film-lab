import { fitWithin } from '../engine/viewport'
import { FilmLabError } from './errors'
import { inspectImage, type ImageInfo } from './inspect'
import { extractEmbeddedJpeg } from './raw'

/** Below this long edge, a JPEG taken from a RAW file gets a warning. */
const SMALL_EMBEDDED_EDGE = 2048

export interface DecodedImage {
  bitmap: ImageBitmap
  info: ImageInfo
}

/**
 * Decodes to an upright, straight-alpha RGBA8 bitmap holding sRGB-encoded
 * values. The caller owns the bitmap and must close() it.
 */
export async function decodeImage(blob: Blob): Promise<DecodedImage> {
  const info = await inspectImage(new Uint8Array(await blob.arrayBuffer()))

  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(blob, {
      imageOrientation: 'from-image',
      premultiplyAlpha: 'none',
      // sRGB values pass through untouched; anything else goes through the
      // browser's color management, which the user has been warned about.
      colorSpaceConversion: info.isSrgb ? 'none' : 'default',
    })
  } catch {
    throw new FilmLabError('The browser could not decode this image. It may be damaged or too large for available memory.')
  }

  if (bitmap.width !== info.width || bitmap.height !== info.height) {
    const got = `${bitmap.width} × ${bitmap.height}`
    bitmap.close()
    throw new FilmLabError(`Decoded size ${got} does not match the expected ${info.width} × ${info.height}. Orientation could not be applied safely.`)
  }
  return { bitmap, info }
}

/**
 * Decodes a newly chosen file. From a camera RAW file, `file` is the embedded
 * JPEG: that is what to keep, and what every later decode reads.
 */
export async function importImage(chosen: Blob): Promise<DecodedImage & { file: Blob }> {
  const raw = extractEmbeddedJpeg(new Uint8Array(await chosen.arrayBuffer()))
  if (!raw) return { ...(await decodeImage(chosen)), file: chosen }
  const file = new Blob([raw.jpeg], { type: 'image/jpeg' })
  const { bitmap, info } = await decodeImage(file)
  const warnings = [...info.warnings]
  if (Math.max(info.width, info.height) < SMALL_EMBEDDED_EDGE) {
    warnings.push(`The JPEG inside this ${raw.type} file is only ${info.width} × ${info.height}. Exports will have that size.`)
  }
  return { bitmap, info: { ...info, embeddedIn: raw.type, warnings }, file }
}

/** Returns a smaller copy, or null when the bitmap already fits. */
export async function downscale(bitmap: ImageBitmap, longEdge: number): Promise<ImageBitmap | null> {
  const size = fitWithin(bitmap.width, bitmap.height, longEdge)
  if (size.width === bitmap.width && size.height === bitmap.height) return null
  return createImageBitmap(bitmap, {
    resizeWidth: size.width,
    resizeHeight: size.height,
    resizeQuality: 'high',
    premultiplyAlpha: 'none',
    // A decoded wide-gamut bitmap can still carry its own color space. 'none'
    // here would drop that tag and leave unconverted values.
    colorSpaceConversion: 'default',
  })
}
