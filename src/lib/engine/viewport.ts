export interface Size {
  width: number
  height: number
}

/** Framing in full-resolution source pixels, independent of the preview size. */
export interface View {
  /** 'fit', or device pixels per source pixel (1 = 100%). */
  zoom: 'fit' | number
  center: { x: number; y: number }
}

export const MIN_ZOOM = 0.02
export const MAX_ZOOM = 8

export const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

/** Largest scale showing the whole image; never enlarges past 100%. */
export const fitScale = (canvas: Size, image: Size) =>
  Math.min(1, canvas.width / image.width, canvas.height / image.height)

export function resolveView(view: View, canvas: Size, image: Size) {
  if (view.zoom === 'fit') {
    return { scale: fitScale(canvas, image), center: { x: image.width / 2, y: image.height / 2 } }
  }
  const scale = view.zoom
  // An axis that fits is centered; otherwise the image edge stops at the canvas edge.
  const clampAxis = (value: number, imageLength: number, canvasLength: number) => {
    const half = canvasLength / scale / 2
    return imageLength <= half * 2 ? imageLength / 2 : Math.min(imageLength - half, Math.max(half, value))
  }
  return {
    scale,
    center: {
      x: clampAxis(view.center.x, image.width, canvas.width),
      y: clampAxis(view.center.y, image.height, canvas.height),
    },
  }
}

/** Zooms so that the source point under `anchor` (device px) stays put. */
export function zoomAt(view: View, zoom: number, anchor: { x: number; y: number }, canvas: Size, image: Size): View {
  const current = resolveView(view, canvas, image)
  const next = clampZoom(zoom)
  const dx = anchor.x - canvas.width / 2
  const dy = anchor.y - canvas.height / 2
  const moved: View = {
    zoom: next,
    center: {
      x: current.center.x + dx / current.scale - dx / next,
      y: current.center.y + dy / current.scale - dy / next,
    },
  }
  return { zoom: next, center: resolveView(moved, canvas, image).center }
}

/** Size with the longest side at most `longEdge`. Never enlarges. */
export function fitWithin(width: number, height: number, longEdge: number): Size {
  const scale = Math.min(1, longEdge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}
