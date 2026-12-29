import { TriangleAlert } from 'lucide-react'
import { selectActivePhoto, useEditor } from '@/state/editor-store'
import { BasicSection } from './BasicSection'
import { ColorGradingSection } from './ColorGradingSection'
import { ColorMixerSection } from './ColorMixerSection'
import { PanelSection } from './PanelSection'
import { RecipeSection } from './RecipeSection'
import { ToneCurveSection } from './ToneCurveSection'

const COMING_SOON = ['Film Effects']

const ORIENTATIONS: Record<number, string> = {
  1: 'Upright',
  2: 'Mirrored',
  3: 'Rotated 180°',
  4: 'Flipped vertically',
  5: 'Transposed',
  6: 'Rotated 90° clockwise',
  7: 'Transversed',
  8: 'Rotated 90° counterclockwise',
}

export function RightPanel() {
  const photo = useEditor(selectActivePhoto)
  const previewSize = useEditor((state) => state.previewSize)

  const rows: [string, string][] = photo
    ? [
        ['Format', photo.info.embeddedIn ? `JPEG embedded in ${photo.info.embeddedIn}` : photo.info.format.toUpperCase()],
        ['Size', `${photo.info.width} × ${photo.info.height}`],
        ['Preview', previewSize ? `${previewSize.width} × ${previewSize.height}` : 'Not ready'],
        ['Orientation', ORIENTATIONS[photo.info.orientation]],
        ['Color', photo.info.colorLabel],
      ]
    : []

  return (
    <aside aria-label="Details and adjustments" className="w-80 shrink-0 overflow-y-auto border-l">
      <PanelSection title="Source photo">
          {photo ? (
            <>
              <dl className="grid grid-cols-[6rem_1fr] gap-y-1.5 text-xs">
                {rows.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="break-words">{value}</dd>
                  </div>
                ))}
              </dl>
              {photo.info.warnings.map((warning) => (
                <p key={warning} className="mt-3 flex gap-2 text-xs text-primary">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {warning}
                </p>
              ))}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Import a photo to see its details.</p>
          )}
      </PanelSection>
      <RecipeSection />
      <BasicSection />
      <ToneCurveSection />
      <ColorMixerSection />
      <ColorGradingSection />
      <ul>
        {COMING_SOON.map((name) => (
          <li key={name} className="flex items-center justify-between border-b px-4 py-3 text-sm text-muted-foreground">
            {name} <span className="text-xs">Coming soon</span>
          </li>
        ))}
      </ul>
    </aside>
  )
}
