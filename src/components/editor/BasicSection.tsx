import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'
import { ADJUSTMENT_RANGES, NEUTRAL_ADJUSTMENTS, type AdjustmentKey } from '@/lib/recipes/recipe'
import { updateRecipe, useEditor } from '@/state/editor-store'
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
  const sign = value > 0 ? '+' : ''
  return key === 'exposureEV' ? `${sign}${value.toFixed(2)} EV` : `${sign}${Math.round(value * 100)}`
}

function Adjustment({ id, label, step }: { id: AdjustmentKey; label: string; step: number }) {
  const value = useEditor((state) => state.recipe[id])
  const [min, max] = ADJUSTMENT_RANGES[id]
  const text = formatValue(id, value)
  return (
    <div>
      <div className="flex h-6 items-center text-xs">
        <span>{label}</span>
        <span className="mr-1 ml-auto text-muted-foreground">{text}</span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Reset ${label}`}
          disabled={value === 0}
          className="disabled:opacity-0"
          onClick={() => updateRecipe({ [id]: 0 })}
        >
          <RotateCcw aria-hidden />
        </Button>
      </div>
      <Slider
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => updateRecipe({ [id]: next })}
      />
    </div>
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
