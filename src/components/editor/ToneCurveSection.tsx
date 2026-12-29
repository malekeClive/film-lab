import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { clamp01 } from '@/lib/engine/color'
import { curveTangents, evaluateCurve, MAX_CURVE_POINTS, MIN_CURVE_GAP } from '@/lib/engine/curve'
import { CURVE_CHANNELS, isNeutralCurve, NEUTRAL_CURVE, NEUTRAL_CURVES, type CurveChannel, type CurvePoint } from '@/lib/recipes/recipe'
import { updateRecipe, useEditor } from '@/state/editor-store'
import { OptionPicker } from './OptionPicker'
import { PanelSection } from './PanelSection'

const SIZE = 256
/** How close (0..1) a click must be to an existing point to grab it. */
const GRAB_RADIUS = 0.05

/** Four decimals: finer than 8-bit output, and readable in exported JSON. */
const round = (value: number) => Math.round(value * 1e4) / 1e4

const CHANNELS: Record<CurveChannel, { label: string; stroke: string }> = {
  master: { label: 'Master', stroke: 'stroke-foreground' },
  red: { label: 'Red', stroke: 'stroke-[#f07167]' },
  green: { label: 'Green', stroke: 'stroke-[#7cc47f]' },
  blue: { label: 'Blue', stroke: 'stroke-[#6ea8fe]' },
}

/** A straight line that still has extra points also counts, so they can be cleared. */
const isEdited = (points: readonly CurvePoint[]) => !isNeutralCurve(points) || points.length > 2

/** Moves one point. Ends keep their x; others stay between their neighbors. */
function movePoint(points: readonly CurvePoint[], index: number, x: number, y: number): CurvePoint[] {
  const isEnd = index === 0 || index === points.length - 1
  const nextX = isEnd
    ? points[index][0]
    : Math.min(points[index + 1][0] - MIN_CURVE_GAP, Math.max(points[index - 1][0] + MIN_CURVE_GAP, x))
  return points.map((point, i) => (i === index ? [round(nextX), round(clamp01(y))] : point))
}

/** Index of the closest point within reach, or null. */
function nearestPoint(points: readonly CurvePoint[], [x, y]: CurvePoint): number | null {
  const distances = points.map(([px, py]) => Math.hypot(px - x, py - y))
  const closest = Math.min(...distances)
  return closest <= GRAB_RADIUS ? distances.indexOf(closest) : null
}

const removePoint = (points: readonly CurvePoint[], index: number) =>
  index === 0 || index === points.length - 1 ? points : points.filter((_, i) => i !== index)

export function ToneCurveSection() {
  const [channel, setChannel] = useState<CurveChannel>('master')
  const curves = useEditor((state) => state.recipe.curves)
  const points = curves[channel]
  const { label, stroke } = CHANNELS[channel]
  const setPoints = (next: readonly CurvePoint[]) =>
    updateRecipe({ curves: { ...useEditor.getState().recipe.curves, [channel]: next } })
  const svg = useRef<SVGSVGElement>(null)
  const dragging = useRef<number | null>(null)
  const addedAt = useRef(-Infinity)

  const tangents = curveTangents(points)
  const path = Array.from({ length: 129 }, (_, i) => {
    const x = i / 128
    return `${i === 0 ? 'M' : 'L'}${x * SIZE} ${(1 - evaluateCurve(points, tangents, x)) * SIZE}`
  }).join('')

  const locate = (event: MouseEvent): CurvePoint => {
    const box = svg.current!.getBoundingClientRect()
    return [
      round(clamp01((event.clientX - box.left) / box.width)),
      round(clamp01(1 - (event.clientY - box.top) / box.height)),
    ]
  }

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    const [x, y] = locate(event)
    let index = nearestPoint(points, [x, y])
    if (index === null) {
      const at = points.findIndex(([px]) => px > x)
      const fits =
        at > 0 && x - points[at - 1][0] >= MIN_CURVE_GAP && points[at][0] - x >= MIN_CURVE_GAP
      if (!fits || points.length >= MAX_CURVE_POINTS) return
      index = at
      addedAt.current = event.timeStamp
      setPoints([...points.slice(0, at), [x, y], ...points.slice(at)])
    }
    dragging.current = index
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: PointerEvent) => {
    if (dragging.current === null) return
    const [x, y] = locate(event)
    setPoints(movePoint(useEditor.getState().recipe.curves[channel], dragging.current, x, y))
  }

  // On the chart, not the points: pointer capture sends the event here.
  const onDoubleClick = (event: MouseEvent) => {
    if (event.timeStamp - addedAt.current < 600) return // this double-click added the point
    const index = nearestPoint(points, locate(event))
    if (index !== null) setPoints(removePoint(points, index))
  }

  const onPointKeyDown = (event: KeyboardEvent, index: number) => {
    const [x, y] = points[index]
    const step = event.shiftKey ? 0.05 : 0.01
    if (event.key === 'Delete' || event.key === 'Backspace') setPoints(removePoint(points, index))
    else if (event.key === 'ArrowLeft') setPoints(movePoint(points, index, x - step, y))
    else if (event.key === 'ArrowRight') setPoints(movePoint(points, index, x + step, y))
    else if (event.key === 'ArrowUp') setPoints(movePoint(points, index, x, y + step))
    else if (event.key === 'ArrowDown') setPoints(movePoint(points, index, x, y - step))
    else return
    event.preventDefault()
  }

  return (
    <PanelSection
      title="Tone Curve"
      reset={{
        enabled: CURVE_CHANNELS.some((key) => isEdited(curves[key])),
        onReset: () => updateRecipe({ curves: NEUTRAL_CURVES }),
      }}
    >
      <OptionPicker
        label="Curve channel"
        value={channel}
        onChange={setChannel}
        options={CURVE_CHANNELS.map((key) => ({ value: key, label: CHANNELS[key].label, edited: isEdited(curves[key]) }))}
      />
      <svg
        ref={svg}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="group"
        aria-label={`${label} tone curve`}
        className="block aspect-square w-full cursor-crosshair touch-none overflow-visible rounded-sm bg-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onDoubleClick={onDoubleClick}
        onPointerUp={() => (dragging.current = null)}
        onPointerCancel={() => (dragging.current = null)}
      >
        <path
          d={[1, 2, 3].map((i) => `M${(i * SIZE) / 4} 0V${SIZE}M0 ${(i * SIZE) / 4}H${SIZE}`).join('')}
          className="stroke-border"
        />
        <path d={`M0 ${SIZE}L${SIZE} 0`} className="stroke-input" strokeDasharray="3 4" />
        <path d={path} fill="none" strokeWidth={2} className={stroke} />
        {points.map(([x, y], index) => (
          <circle
            key={index}
            cx={x * SIZE}
            cy={(1 - y) * SIZE}
            r={5}
            strokeWidth={2}
            tabIndex={0}
            role="slider"
            aria-label={`Curve point ${index + 1} of ${points.length}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(y * 100)}
            aria-valuetext={`Input ${Math.round(x * 100)}, output ${Math.round(y * 100)}`}
            className="cursor-grab fill-primary stroke-stage outline-none focus-visible:stroke-foreground"
            onKeyDown={(event) => onPointKeyDown(event, index)}
          />
        ))}
      </svg>
      <div className="mt-2 flex items-start gap-2 text-xs text-muted-foreground">
        <p className="flex-1">Click to add a point. Double-click or press Delete to remove one.</p>
        <Button size="xs" variant="ghost" disabled={!isEdited(points)} onClick={() => setPoints(NEUTRAL_CURVE)}>
          Reset {label}
        </Button>
      </div>
    </PanelSection>
  )
}
