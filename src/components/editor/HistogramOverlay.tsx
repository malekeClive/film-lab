import { Button } from '@/components/ui/button'
import type { Histogram } from '@/lib/engine/histogram'
import { useEditor } from '@/state/editor-store'

const CHANNELS = [
  { key: 'r', color: '#ff5a4d' },
  { key: 'g', color: '#4fc26b' },
  { key: 'b', color: '#5a8dff' },
] as const

/**
 * One height scale for all channels. The end bins are left out of the scale, so
 * clipped pixels cannot flatten the rest; the percentages report them instead.
 */
function areaPaths(histogram: Histogram) {
  let peak = 1
  for (const { key } of CHANNELS) for (let i = 1; i < 255; i++) peak = Math.max(peak, histogram[key][i])
  return CHANNELS.map(({ key, color }) => {
    let line = ''
    histogram[key].forEach((count, i) => (line += `L${i} ${(100 - Math.min(1, count / peak) * 100).toFixed(1)}`))
    return { key, color, d: `M0 100${line}L255 100Z` }
  })
}

const percent = (share: number) => (share > 0 && share < 0.001 ? '<0.1%' : `${(share * 100).toFixed(1)}%`)

export function HistogramOverlay() {
  const histogram = useEditor((state) => state.histogram)
  const visible = useEditor((state) => state.showHistogram && state.renderError === null)
  const source = useEditor((state) => state.histogramSource)
  if (!histogram || !visible) return null

  return (
    <section aria-label="Histogram" className="absolute bottom-3 left-3 w-60 rounded-md bg-background/90 p-2 text-xs">
      <div role="group" aria-label="Histogram source" className="mb-2 flex gap-1">
        {(['original', 'processed'] as const).map((option) => (
          <Button
            key={option}
            size="xs"
            variant={source === option ? 'secondary' : 'ghost'}
            aria-pressed={source === option}
            className="flex-1 capitalize"
            onClick={() => useEditor.setState({ histogramSource: option })}
          >
            {option}
          </Button>
        ))}
      </div>
      <svg viewBox="0 0 255 100" preserveAspectRatio="none" className="isolate block h-20 w-full" aria-hidden>
        {areaPaths(histogram).map(({ key, color, d }) => (
          <path key={key} d={d} fill={color} fillOpacity={0.75} style={{ mixBlendMode: 'screen' }} />
        ))}
      </svg>
      <p className="mt-1.5 flex justify-between text-muted-foreground">
        <span>Black clip {percent(histogram.clippedLow)}</span>
        <span>White clip {percent(histogram.clippedHigh)}</span>
      </p>
    </section>
  )
}
