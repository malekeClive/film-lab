import { cn } from 'cn'
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { resolveView, zoomAt } from '@/lib/engine/viewport'
import { editor } from '@/state/editor-controller'
import { selectActivePhoto, useEditor } from '@/state/editor-store'
import { ContactSheet } from './ContactSheet'
import { HistogramOverlay } from './HistogramOverlay'
import { ImportButton } from './ImportButton'
import { useCanvasSize } from './view-scale'

const clampSplit = (value: number) => Math.min(1, Math.max(0, value))

export function PreviewStage() {
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ready = useEditor((state) => state.previewSize !== null)
  const compare = useEditor((state) => state.compare)
  const renderError = useEditor((state) => state.renderError)
  const split = useEditor((state) => state.split)
  const showContactSheet = useEditor((state) => state.showContactSheet)
  const opening = useEditor((state) => state.busy !== null)
  const photo = useEditor(selectActivePhoto)

  useEffect(() => editor.attach(canvas.current!), [])

  useEffect(() => {
    const element = canvas.current!
    const observer = new ResizeObserver(([entry]) => {
      const box = entry.devicePixelContentBoxSize?.[0]
      const width = box?.inlineSize ?? Math.round(entry.contentRect.width * devicePixelRatio)
      const height = box?.blockSize ?? Math.round(entry.contentRect.height * devicePixelRatio)
      if (width === 0 || height === 0) return
      element.width = width
      element.height = height
      useCanvasSize.setState({ width, height })
      editor.drawNow()
    })
    try {
      observer.observe(element, { box: 'device-pixel-content-box' })
    } catch {
      observer.observe(element) // Safari has no device-pixel box
    }
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const element = canvas.current!
    // React attaches wheel listeners as passive, which cannot stop page zoom.
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const { view, previewSize } = useEditor.getState()
      const image = selectActivePhoto(useEditor.getState())?.info
      if (!image || !previewSize) return
      const box = element.getBoundingClientRect()
      const ratio = element.width / box.width
      const anchor = { x: (event.clientX - box.left) * ratio, y: (event.clientY - box.top) * ratio }
      const { scale } = resolveView(view, element, image)
      const speed = event.ctrlKey ? 0.01 : 0.002 // pinch sends small ctrl+wheel deltas
      useEditor.setState({ view: zoomAt(view, scale * Math.exp(-event.deltaY * speed), anchor, element, image) })
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  const pan = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId) || !photo) return
    const { view } = useEditor.getState()
    if (view.zoom === 'fit') return
    const element = event.currentTarget
    const { scale, center } = resolveView(view, element, photo.info)
    const perPixel = element.width / element.clientWidth / scale
    const moved = {
      zoom: view.zoom,
      center: { x: center.x - event.movementX * perPixel, y: center.y - event.movementY * perPixel },
    }
    useEditor.setState({ view: { zoom: view.zoom, center: resolveView(moved, element, photo.info).center } })
  }

  const dragSplit = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const box = stage.current!.getBoundingClientRect()
    useEditor.setState({ split: clampSplit((event.clientX - box.left) / box.width) })
  }

  const moveSplit = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 0.1 : 0.01
    const next = { ArrowLeft: split - step, ArrowRight: split + step, Home: 0, End: 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    useEditor.setState({ split: clampSplit(next) })
  }

  return (
    <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden bg-stage">
      <canvas
        ref={canvas}
        role="img"
        aria-label={photo ? `Preview of ${photo.name}` : 'Preview'}
        className={cn('absolute inset-0 size-full touch-none', ready && 'cursor-grab active:cursor-grabbing')}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={pan}
      />

      {ready && compare && !renderError && (
        <>
          <span className="pointer-events-none absolute top-3 left-3 rounded-sm bg-background/85 px-2 py-1 text-xs">Original</span>
          <span className="pointer-events-none absolute top-3 right-3 rounded-sm bg-background/85 px-2 py-1 text-xs">Processed</span>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Before and after split"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(split * 100)}
            aria-valuetext={`${Math.round(split * 100)}% original`}
            className="group absolute inset-y-0 w-6 -translate-x-1/2 cursor-ew-resize touch-none outline-none"
            style={{ left: `${split * 100}%` }}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerMove={dragSplit}
            onKeyDown={moveSplit}
          >
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-foreground/80" />
            <div className="absolute top-1/2 left-1/2 h-9 w-2 -translate-1/2 rounded-full border border-background bg-foreground group-focus-visible:outline-2 group-focus-visible:outline-offset-2" />
          </div>
        </>
      )}

      <HistogramOverlay />

      {renderError ? (
        <div role="alert" className="absolute inset-0 grid place-items-center p-8">
          <p className="max-w-md text-center text-sm text-destructive">{renderError}</p>
        </div>
      ) : (
        !photo && !opening && (
          <div className="absolute inset-0 grid place-items-center p-8">
            <div className="flex max-w-xs flex-col items-center gap-3 text-center">
              <p className="text-sm">Drop JPEG, PNG or camera RAW photos here</p>
              <ImportButton />
              <p className="text-xs text-muted-foreground">Photos stay on this computer. Nothing is uploaded.</p>
            </div>
          </div>
        )
      )}

      {showContactSheet && <ContactSheet />}
    </div>
  )
}
