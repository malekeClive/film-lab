import type { Renderer } from '../engine/renderer'
import { decodeImage } from '../image/decode'
import { FilmLabError } from '../image/errors'
import { inspectImage } from '../image/inspect'
import type { Recipe } from '../recipes/recipe'

export type ExportFormat = 'png' | 'jpeg'

export const JPEG_QUALITY = 0.95
export const EXPORT_TILE_SIZE = 2048
/** Chrome refuses 2D canvases with a longer side than this. */
export const MAX_CANVAS_SIDE = 16384

export interface ExportResult {
  blob: Blob
  width: number
  height: number
}

/** Renders the original file at full resolution, or throws. It never downsizes. */
export async function exportImage(
  renderer: Renderer,
  file: Blob,
  recipe: Recipe,
  format: ExportFormat,
  onProgress?: (fraction: number) => void,
  tileSize = EXPORT_TILE_SIZE,
): Promise<ExportResult> {
  const { bitmap, info } = await decodeImage(file)
  const { width, height } = info
  let canvas: OffscreenCanvas | null = null
  try {
    if (Math.max(width, height) > MAX_CANVAS_SIDE) {
      throw new FilmLabError(`Cannot export ${width} × ${height}: the longest side must be ${MAX_CANVAS_SIDE} px or less.`)
    }
    canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { colorSpace: 'srgb' })
    if (!context) throw new FilmLabError(`Not enough memory to export ${width} × ${height}.`)

    await renderer.renderTiles(bitmap, recipe, tileSize, async (pixels, rect, progress) => {
      context.putImageData(new ImageData(pixels, rect.width, rect.height), rect.x, rect.y)
      onProgress?.(progress)
      await new Promise((resolve) => setTimeout(resolve)) // keep the UI responsive
    })
    bitmap.close()

    if (format === 'jpeg' && info.hasAlpha) {
      // JPEG has no alpha: place the image on white.
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = '#fff'
      context.fillRect(0, 0, width, height)
    }

    const type = `image/${format}`
    const blob = await canvas.convertToBlob({ type, quality: JPEG_QUALITY })
    if (blob.type !== type) throw new FilmLabError(`This browser cannot write ${format.toUpperCase()} files.`)

    // Check the file itself, not the canvas we asked for.
    const written = await inspectImage(new Uint8Array(await blob.arrayBuffer()))
    if (written.width !== width || written.height !== height) {
      throw new FilmLabError(`Export failed: the file is ${written.width} × ${written.height} instead of ${width} × ${height}.`)
    }
    return { blob, width, height }
  } finally {
    bitmap.close()
    if (canvas) canvas.width = canvas.height = 0 // release the pixel buffer now
  }
}

export function exportFileName(sourceName: string, recipeSlug: string, format: ExportFormat): string {
  const base = sourceName.replace(/\.[^.]+$/, '')
  return `${base}_${recipeSlug}.${format === 'jpeg' ? 'jpg' : 'png'}`
}
