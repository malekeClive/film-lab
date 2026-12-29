import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Slider } from '@/components/ui/slider'

/** Shows -1..1 as -100..+100. */
export const formatPercent = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)}`

interface AdjustmentSliderProps {
  label: string
  /** Accessible name, when the visible label is not enough on its own. */
  name?: string
  value: number
  text?: string
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
}

/** Label, value, reset button and slider for one zero-centered number. */
export function AdjustmentSlider({
  label, name = label, value, text = formatPercent(value), min = -1, max = 1, step = 0.01, onChange,
}: AdjustmentSliderProps) {
  return (
    <div>
      <div className="flex h-6 items-center text-xs">
        <span>{label}</span>
        <span className="mr-1 ml-auto text-muted-foreground">{text}</span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Reset ${name}`}
          disabled={value === 0}
          className="disabled:opacity-0"
          onClick={() => onChange(0)}
        >
          <RotateCcw aria-hidden />
        </Button>
      </div>
      <Slider
        aria-label={name}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={([next]) => onChange(next)}
      />
    </div>
  )
}
