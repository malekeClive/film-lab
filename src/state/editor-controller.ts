import { Renderer } from '@/lib/engine/renderer'
import { computeHistogram } from '@/lib/engine/histogram'
import { exportFileName, exportImage, type ExportFormat } from '@/lib/export/export-image'
import { decodeImage, downscale, importImage } from '@/lib/image/decode'
import { describeError } from '@/lib/image/errors'
import { slugify } from '@/lib/recipes/schema'
import type { Recipe } from '@/lib/recipes/recipe'
import { FIT_VIEW, notify, selectActivePhoto, useEditor, type Photo } from './editor-store'
import { loadRecipes } from './recipe-library'
import { saveBlob } from './save-blob'
import { openStorage, remembered } from './storage'

/** Long edge of the preview source. Exports always use the original file. */
export const PREVIEW_LONG_EDGE = 2048
export const THUMBNAIL_LONG_EDGE = 512
/** The histogram reads pixels back from the GPU, so it waits for a pause. */
const HISTOGRAM_DELAY_MS = 80
const HISTOGRAM_LONG_EDGE = 1024

/**
 * Connects the store to the renderer. It owns everything that must be freed by
 * hand: bitmaps, object URLs and the GPU context. Only the active photo's
 * preview bitmap stays in memory; full-size decodes are closed after use.
 */
class EditorController {
  private renderer: Renderer | null = null
  private previewBitmap: ImageBitmap | null = null
  private loadToken = 0
  private frame = 0
  private recipeChanged = false
  private histogramTimer = 0
  private loading: Promise<void> | null = null

  attach(canvas: HTMLCanvasElement): () => void {
    try {
      this.renderer = new Renderer(canvas)
    } catch (error) {
      useEditor.setState({ renderError: describeError(error) })
      return () => {}
    }
    useEditor.setState({ renderError: null })

    const onLost = (event: Event) => {
      event.preventDefault() // allows the browser to restore the context
      useEditor.setState({ renderError: 'The graphics context was lost. Waiting for the browser to restore it.' })
    }
    const onRestored = () => {
      try {
        this.renderer?.restore()
        useEditor.setState({ renderError: null })
        this.uploadPreview()
      } catch (error) {
        useEditor.setState({ renderError: describeError(error) })
      }
    }
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    const unsubscribe = useEditor.subscribe((state, previous) => {
      if (state.view !== previous.view || state.split !== previous.split || state.compare !== previous.compare) {
        this.requestDraw()
      }
      if (state.recipe !== previous.recipe) {
        this.recipeChanged = true
        this.requestDraw()
      }
      if (state.histogramSource !== previous.histogramSource || (state.showHistogram && !previous.showHistogram)) {
        this.scheduleHistogram(0)
      }
    })
    if (this.previewBitmap) this.uploadPreview()

    return () => {
      unsubscribe()
      cancelAnimationFrame(this.frame)
      this.frame = 0
      clearTimeout(this.histogramTimer)
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      this.renderer?.dispose()
      this.renderer = null
    }
  }

  /** Restores the library. Safe to call more than once. */
  load(): Promise<void> {
    this.loading ??= (async () => {
      useEditor.setState({ busy: 'Opening library' })
      await loadRecipes()
      let photos: Photo[] = []
      try {
        photos = (await (await openStorage()).listPhotos()).map(({ id, name, file, info, thumbnail }) => ({
          id, name, file, info, thumbnail, thumbnailUrl: URL.createObjectURL(thumbnail),
        }))
      } catch {
        // loadRecipes has already reported that storage is unavailable.
      }
      useEditor.setState({ photos, busy: null })
      const first = photos.find(({ id }) => id === remembered.get('photo')) ?? photos[0]
      if (first) await this.selectPhoto(first.id)
    })()
    return this.loading
  }

  /** Grades a photo's thumbnail with the same program as the preview. */
  async renderThumbnail(photo: Photo, recipe: Recipe): Promise<ImageData> {
    if (!this.renderer) throw new Error('The renderer is not ready.')
    const { bitmap } = await decodeImage(photo.thumbnail)
    try {
      let image: ImageData | null = null
      await this.renderer.renderTiles(bitmap, recipe, THUMBNAIL_LONG_EDGE, (pixels, { width, height }) => {
        image = new ImageData(pixels, width, height)
      })
      return image!
    } finally {
      bitmap.close()
    }
  }

  requestDraw(): void {
    if (this.frame !== 0) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.drawNow()
    })
  }

  /** Draws in the current frame. Needed right after a resize clears the canvas. */
  drawNow(): void {
    if (!this.renderer || this.renderer.gl.isContextLost()) return
    const { view, split, compare, recipe } = useEditor.getState()
    if (this.recipeChanged && this.previewBitmap) {
      this.recipeChanged = false
      try {
        this.renderer.renderPreview(recipe)
      } catch (error) {
        useEditor.setState({ renderError: describeError(error) })
        return
      }
      if (useEditor.getState().histogramSource === 'processed') this.scheduleHistogram(HISTOGRAM_DELAY_MS)
    }
    this.renderer.draw(view, compare ? split : 0)
  }

  private scheduleHistogram(delay: number): void {
    clearTimeout(this.histogramTimer)
    this.histogramTimer = window.setTimeout(() => {
      const { histogramSource, showHistogram } = useEditor.getState()
      if (!showHistogram || !this.previewBitmap || !this.renderer || this.renderer.gl.isContextLost()) return
      useEditor.setState({ histogram: computeHistogram(this.renderer.samplePreview(histogramSource, HISTOGRAM_LONG_EDGE)) })
    }, delay)
  }

  /** Imports one file at a time, so only one full-size decode is in memory. */
  async importFiles(files: File[]): Promise<void> {
    if (files.length === 0) return
    if (useEditor.getState().busy) {
      notify('error', 'Film Lab is still working. Import these photos again when it finishes.')
      return
    }
    let firstId: string | null = null
    for (const [index, chosen] of files.entries()) {
      useEditor.setState({ busy: `Importing ${index + 1} of ${files.length}` })
      try {
        const { bitmap, info, file } = await importImage(chosen)
        let thumbnail: Blob
        try {
          thumbnail = await this.createThumbnail(bitmap)
        } finally {
          bitmap.close()
        }
        const id = crypto.randomUUID()
        useEditor.setState((state) => ({
          photos: [
            ...state.photos,
            { id, name: chosen.name, file, info, thumbnail, thumbnailUrl: URL.createObjectURL(thumbnail) },
          ],
        }))
        firstId ??= id
        try {
          await (await openStorage()).putPhoto({ id, name: chosen.name, file, info, thumbnail, addedAt: Date.now() })
        } catch (error) {
          notify('error', `${chosen.name} is open but was not stored, so a reload will remove it. ${describeError(error)}`)
        }
      } catch (error) {
        notify('error', `${chosen.name}: ${describeError(error)}`)
      }
    }
    useEditor.setState({ busy: null })
    if (firstId) await this.selectPhoto(firstId)
  }

  async selectPhoto(id: string): Promise<void> {
    const photo = useEditor.getState().photos.find((candidate) => candidate.id === id)
    if (!photo || (id === useEditor.getState().activeId && this.previewBitmap)) return
    const token = ++this.loadToken
    this.releasePreview()
    useEditor.setState({ activeId: id, view: FIT_VIEW, renderError: null })
    remembered.set('photo', id)
    try {
      const { bitmap } = await decodeImage(photo.file)
      let preview = bitmap
      try {
        const smaller = await downscale(bitmap, PREVIEW_LONG_EDGE)
        if (smaller) {
          bitmap.close()
          preview = smaller
        }
      } catch (error) {
        bitmap.close()
        throw error
      }
      if (token !== this.loadToken) {
        preview.close() // a newer selection won
        return
      }
      this.previewBitmap = preview
      this.uploadPreview()
    } catch (error) {
      if (token === this.loadToken) useEditor.setState({ renderError: describeError(error) })
    }
  }

  async removePhoto(id: string): Promise<void> {
    const { photos } = useEditor.getState()
    const index = photos.findIndex((photo) => photo.id === id)
    if (index < 0) return
    try {
      await (await openStorage()).deletePhoto(id)
    } catch (error) {
      notify('error', `${photos[index].name} may return after a reload. ${describeError(error)}`)
    }
    URL.revokeObjectURL(photos[index].thumbnailUrl)
    const remaining = useEditor.getState().photos.filter((photo) => photo.id !== id)
    useEditor.setState({ photos: remaining })
    if (id !== useEditor.getState().activeId) return
    this.loadToken++
    this.releasePreview()
    useEditor.setState({ activeId: null, renderError: null })
    const next = remaining[Math.min(index, remaining.length - 1)]
    if (next) await this.selectPhoto(next.id)
  }

  async exportActive(format: ExportFormat): Promise<void> {
    const state = useEditor.getState()
    const photo = selectActivePhoto(state)
    if (!photo || !this.renderer || state.exporting) return
    useEditor.setState({ exporting: true, busy: 'Exporting' })
    try {
      const result = await exportImage(this.renderer, photo.file, state.recipe, format, (fraction) =>
        useEditor.setState({ busy: `Exporting ${Math.round(fraction * 100)}%` }),
      )
      const name = exportFileName(photo.name, slugify(state.recipe.name), format)
      saveBlob(result.blob, name)
      notify('info', `Exported ${name} at ${result.width} × ${result.height}.`)
    } catch (error) {
      notify('error', `${photo.name} was not exported. ${describeError(error)}`)
    } finally {
      useEditor.setState({ exporting: false, busy: null })
      this.requestDraw()
    }
  }

  private uploadPreview(): void {
    const photo = selectActivePhoto(useEditor.getState())
    if (!this.renderer || !this.previewBitmap || !photo) return
    try {
      this.renderer.setPreview(this.previewBitmap, photo.info)
      this.renderer.renderPreview(useEditor.getState().recipe)
      this.recipeChanged = false
      const { width, height } = this.previewBitmap
      useEditor.setState({ previewSize: { width, height } })
      this.scheduleHistogram(0)
    } catch (error) {
      useEditor.setState({ renderError: describeError(error) })
    }
    this.requestDraw()
  }

  private releasePreview(): void {
    this.previewBitmap?.close()
    this.previewBitmap = null
    this.renderer?.clearPreview()
    useEditor.setState({ previewSize: null, histogram: null })
    this.requestDraw()
  }

  private async createThumbnail(bitmap: ImageBitmap): Promise<Blob> {
    const small = await downscale(bitmap, THUMBNAIL_LONG_EDGE)
    const source = small ?? bitmap
    const canvas = new OffscreenCanvas(source.width, source.height)
    canvas.getContext('2d')!.drawImage(source, 0, 0)
    small?.close()
    return canvas.convertToBlob({ type: 'image/png' })
  }
}

export const editor = new EditorController()
