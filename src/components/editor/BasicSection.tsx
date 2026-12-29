import { ADJUSTMENT_RANGES, NEUTRAL_ADJUSTMENTS, type AdjustmentKey } from '@/lib/recipes/recipe'
import { updateRecipe, useEditor } from '@/state/editor-store'
import { AdjustmentSlider, formatPercent } from './AdjustmentSlider'
import { PanelSection } from './PanelSection'

const CONTROLS: { key: AdjustmentKey; label: string; step: number }[] = [
  { key: 'exposureEV', label: 'Exposure', step: 0.05 },
  { key: 'temperature', label: 'Temperature', step: 0.01 },
  { key: 'tint', label: 'Tint', step: 0.01 },
  { key: 'contrast', label: 'Contrast', step: 0.01 },
  { key: 'highlights', label: 'Highlights', step: 0.01 },
  { key: 'shadows', label: 'Shadows', step: 0.01 },
  { key: 'saturation', label: 'Saturation', step: 0.01 },
]

function formatValue(key: AdjustmentKey, value: number): string {
  return key === 'exposureEV' ? `${value > 0 ? '+' : ''}${value.toFixed(2)} EV` : formatPercent(value)
}

function Adjustment({ id, label, step }: { id: AdjustmentKey; label: string; step: number }) {
  const value = useEditor((state) => state.recipe[id])
  const [min, max] = ADJUSTMENT_RANGES[id]
  return (
    <AdjustmentSlider
      label={label}
      text={formatValue(id, value)}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(next) => updateRecipe({ [id]: next })}
    />
  )
}

export function BasicSection() {
  const edited = useEditor((state) => CONTROLS.some(({ key }) => state.recipe[key] !== 0))
  return (
    <PanelSection title="Basic" reset={{ enabled: edited, onReset: () => updateRecipe(NEUTRAL_ADJUSTMENTS) }}>
      <div className="space-y-1.5">
        {CONTROLS.map(({ key, label, step }) => (
          <Adjustment key={key} id={key} label={label} step={step} />
        ))}
      </div>
    </PanelSection>
  )
}
