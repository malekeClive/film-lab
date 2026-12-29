import { RotateCcw } from 'lucide-react'
import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { hueToRgb } from '@/lib/engine/color'

interface WheelColor {
  /** Degrees 0..360. Red is at the top, going clockwise. */
  hue: number
  /** Distance from the center, 0..1. */
  amount: number
}

interface ColorWheelProps extends WheelColor {
  label: string
  onChange: (color: WheelColor) => void
}

const RADIANS = Math.PI / 180
const RAINBOW = 'conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)'

export function ColorWheel({ label, hue, amount, onChange }: ColorWheelProps) {
  const wheel = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  const pick = (event: PointerEvent) => {
    const box = wheel.current!.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width - 0.5
    const y = (event.clientY - box.top) / box.height - 0.5
    const next = Math.min(1, Math.round(Math.hypot(x, y) * 200) / 100)
    // At the center the direction is noise, so the last hue stays.
    const angle = next === 0 ? hue : (Math.round(Math.atan2(x, -y) / RADIANS) + 360) % 360
    onChange({ hue: angle, amount: next })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1
    const move = (degrees: number, percent: number) =>
      onChange({
        hue: (Math.round(hue) + degrees + 360) % 360,
        amount: Math.min(1, Math.max(0, Math.round(amount * 100 + percent) / 100)),
      })
    if (event.key === 'ArrowRight') move(step, 0)
    else if (event.key === 'ArrowLeft') move(-step, 0)
    else if (event.key === 'ArrowUp') move(0, step)
    else if (event.key === 'ArrowDown') move(0, -step)
    else return
    event.preventDefault()
  }

  const text = amount === 0 ? 'No color' : `Hue ${Math.round(hue)}°, amount ${Math.round(amount * 100)}`
  const color = hueToRgb(hue).map((v) => Math.round((0.5 + (v - 0.5) * amount) * 255))
  return (
    <div className="mb-2">
      <div className="flex h-6 items-center text-xs">
        <span>{label}</span>
        <span className="mr-1 ml-auto text-muted-foreground">{text}</span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Reset ${label}`}
          disabled={amount === 0}
          className="disabled:opacity-0"
          onClick={() => onChange({ hue: 0, amount: 0 })}
        >
          <RotateCcw aria-hidden />
        </Button>
      </div>
      <div
        ref={wheel}
        className="relative mx-auto my-2 size-40 cursor-crosshair touch-none rounded-full"
        style={{ background: `radial-gradient(closest-side, #808080, transparent), ${RAINBOW}` }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          dragging.current = true
          event.currentTarget.setPointerCapture(event.pointerId)
          pick(event)
        }}
        onPointerMove={(event) => dragging.current && pick(event)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <div
          tabIndex={0}
          role="slider"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(amount * 100)}
          aria-valuetext={text}
          title="Left and right arrows change the hue, up and down the amount"
          className="absolute size-4 -translate-1/2 rounded-full border-2 border-foreground shadow-[0_0_0_1px_#141414] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          style={{
            left: `${50 + 50 * amount * Math.sin(hue * RADIANS)}%`,
            top: `${50 - 50 * amount * Math.cos(hue * RADIANS)}%`,
            backgroundColor: `rgb(${color.join(' ')})`,
          }}
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  )
}
