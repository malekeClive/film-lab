import { create } from 'zustand'
import { fitScale, zoomAt, type Size } from '@/lib/engine/viewport'
import { FIT_VIEW, selectActivePhoto, useEditor } from '@/state/editor-store'

/** Preview canvas size in device pixels, published by PreviewStage. */
export const useCanvasSize = create<Size>(() => ({ width: 1, height: 1 }))

export function useViewScale() {
  const canvas = useCanvasSize()
  const view = useEditor((state) => state.view)
  const image = useEditor(selectActivePhoto)?.info ?? { width: 1, height: 1 }
  return {
    scale: view.zoom === 'fit' ? fitScale(canvas, image) : view.zoom,
    isFit: view.zoom === 'fit',
    fit: () => useEditor.setState({ view: FIT_VIEW }),
    zoomTo: (zoom: number) =>
      useEditor.setState({
        view: zoomAt(view, zoom, { x: canvas.width / 2, y: canvas.height / 2 }, canvas, image),
      }),
  }
}
