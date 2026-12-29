import { useEffect, useRef, useState } from 'react'
import { describeError } from '@/lib/image/errors'
import { editor } from '@/state/editor-controller'
import { useEditor } from '@/state/editor-store'

const UPDATE_DELAY_MS = 100

/** Every photo with the working recipe, rendered one after another. */
export function ContactSheet() {
  const photos = useEditor((state) => state.photos)
  const recipe = useEditor((state) => state.recipe)
  const contextError = useEditor((state) => state.renderError)
  const canvases = useRef(new Map<string, HTMLCanvasElement>())
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        for (const photo of photos) {
          const image = await editor.renderThumbnail(photo, recipe)
          if (cancelled) return
          const canvas = canvases.current.get(photo.id)
          if (!canvas) continue
          canvas.width = image.width
          canvas.height = image.height
          canvas.getContext('2d')!.putImageData(image, 0, 0)
        }
        setError(null)
      } catch (reason) {
        if (!cancelled) setError(describeError(reason))
      }
    }, UPDATE_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [photos, recipe, contextError])

  return (
    <section aria-label="All photos with this recipe" className="absolute inset-0 overflow-y-auto bg-stage p-4">
      {error && <p role="alert" className="pb-3 text-sm text-destructive">Some photos could not be rendered. {error}</p>}
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
        {photos.map((photo) => (
          <li key={photo.id}>
            <button
              type="button"
              className="block w-full rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4"
              onClick={() => {
                useEditor.setState({ showContactSheet: false })
                void editor.selectPhoto(photo.id)
              }}
            >
              <canvas
                ref={(element) => {
                  if (element) canvases.current.set(photo.id, element)
                  else canvases.current.delete(photo.id)
                }}
                className="block aspect-[4/3] w-full object-contain"
              />
              <span className="mt-1.5 block truncate text-xs text-muted-foreground">{photo.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
