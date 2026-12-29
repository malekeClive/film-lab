import { useState } from 'react'
import {
  GRADING_ZONES, isNeutralGrading, isNeutralZone, NEUTRAL_GRADING, type GradingZone, type ZoneGrade,
} from '@/lib/recipes/recipe'
import { updateRecipe, useEditor } from '@/state/editor-store'
import { AdjustmentSlider } from './AdjustmentSlider'
import { ColorWheel } from './ColorWheel'
import { OptionPicker } from './OptionPicker'
import { PanelSection } from './PanelSection'

const LABELS: Record<GradingZone, string> = { shadows: 'Shadows', midtones: 'Midtones', highlights: 'Highlights' }

function setZone(zone: GradingZone, patch: Partial<ZoneGrade>): void {
  const { grading } = useEditor.getState().recipe
  updateRecipe({ grading: { ...grading, [zone]: { ...grading[zone], ...patch } } })
}

export function ColorGradingSection() {
  const [zone, setSelected] = useState<GradingZone>('shadows')
  const grading = useEditor((state) => state.recipe.grading)
  const { hue, amount, luminance } = grading[zone]
  return (
    <PanelSection
      title="Color Grading"
      reset={{
        enabled: !isNeutralGrading(grading) || grading.balance !== 0,
        onReset: () => updateRecipe({ grading: NEUTRAL_GRADING }),
      }}
    >
      <OptionPicker
        label="Tones to color"
        value={zone}
        onChange={setSelected}
        options={GRADING_ZONES.map((key) => ({ value: key, label: LABELS[key], edited: !isNeutralZone(grading[key]) }))}
      />
      <ColorWheel label={`${LABELS[zone]} color`} hue={hue} amount={amount} onChange={(color) => setZone(zone, color)} />
      <div className="space-y-1.5">
        <AdjustmentSlider
          label={`${LABELS[zone]} luminance`}
          value={luminance}
          onChange={(value) => setZone(zone, { luminance: value })}
        />
        <AdjustmentSlider
          label="Balance"
          name="Color grading balance"
          value={grading.balance}
          onChange={(balance) => updateRecipe({ grading: { ...useEditor.getState().recipe.grading, balance } })}
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Balance: right gives the highlight color more of the tones, left the shadow color.
      </p>
    </PanelSection>
  )
}
