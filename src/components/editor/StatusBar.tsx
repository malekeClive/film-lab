import { ChartNoAxesColumn, Columns2, LayoutGrid, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { clampZoom } from '@/lib/engine/viewport'
import { selectActivePhoto, useEditor } from '@/state/editor-store'
import { useViewScale } from './view-scale'

export function StatusBar() {
  const busy = useEditor((state) => state.busy)
  const compare = useEditor((state) => state.compare)
  const previewSize = useEditor((state) => state.previewSize)
  const renderError = useEditor((state) => state.renderError)
  const showHistogram = useEditor((state) => state.showHistogram)
  const photo = useEditor(selectActivePhoto)
  const { scale, zoomTo, fit, isFit } = useViewScale()
  const showContactSheet = useEditor((state) => state.showContactSheet)
  const hasPhotos = useEditor((state) => state.photos.length > 0)
  const loaded = previewSize !== null
  const enabled = loaded && !showContactSheet

  let status = 'No photo'
  if (busy) status = busy
  else if (renderError) status = 'Not rendered'
  else if (photo) status = loaded ? 'Rendered' : 'Loading'

  // Above this scale the preview has fewer pixels than the screen shows.
  const soft = enabled && photo !== null && scale * photo.info.width > previewSize.width * 1.01

  return (
    <footer className="@container flex h-10 shrink-0 items-center gap-3 border-t px-3 text-xs text-muted-foreground">
      <p role="status">{status}</p>
      {soft && <p className="min-w-0 truncate">Enlarged from a {previewSize.width} × {previewSize.height} preview</p>}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Button
          size="xs"
          variant={showContactSheet ? 'secondary' : 'ghost'}
          aria-pressed={showContactSheet}
          disabled={!hasPhotos}
          onClick={() => useEditor.setState({ showContactSheet: !showContactSheet })}
        >
          <LayoutGrid aria-hidden /> <span className="@max-2xl:sr-only">All photos</span>
        </Button>
        <span className="mx-1 h-4 border-l" />
        <Button
          size="xs"
          variant={compare ? 'secondary' : 'ghost'}
          aria-pressed={compare}
          disabled={!enabled}
          onClick={() => useEditor.setState({ compare: !compare })}
        >
          <Columns2 aria-hidden /> <span className="@max-2xl:sr-only">Before / after</span>
        </Button>
        <Button
          size="xs"
          variant={showHistogram ? 'secondary' : 'ghost'}
          aria-pressed={showHistogram}
          disabled={!enabled}
          onClick={() => useEditor.setState({ showHistogram: !showHistogram })}
        >
          <ChartNoAxesColumn aria-hidden /> <span className="@max-2xl:sr-only">Histogram</span>
        </Button>
        <span className="mx-1 h-4 border-l" />
        <Button size="icon-xs" variant="ghost" aria-label="Zoom out" disabled={!enabled} onClick={() => zoomTo(clampZoom(scale / 1.5))}>
          <Minus aria-hidden />
        </Button>
        <span className="w-11 text-center text-foreground">{enabled ? `${Math.round(scale * 100)}%` : '–'}</span>
        <Button size="icon-xs" variant="ghost" aria-label="Zoom in" disabled={!enabled} onClick={() => zoomTo(clampZoom(scale * 1.5))}>
          <Plus aria-hidden />
        </Button>
        <Button size="xs" variant={isFit ? 'secondary' : 'ghost'} aria-pressed={isFit} disabled={!enabled} onClick={fit}>Fit</Button>
        <Button size="xs" variant="ghost" disabled={!enabled} onClick={() => zoomTo(1)}>100%</Button>
      </div>
    </footer>
  )
}
