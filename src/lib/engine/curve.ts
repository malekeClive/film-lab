import type { CurvePoint } from '../recipes/recipe'

export const MAX_CURVE_POINTS = 16
/** Smallest allowed distance between neighboring x values. */
export const MIN_CURVE_GAP = 0.01

/** Returns what is wrong with the points, or null when they are valid. */
export function curveProblem(points: readonly CurvePoint[]): string | null {
  if (points.length < 2 || points.length > MAX_CURVE_POINTS) {
    return `A curve needs 2 to ${MAX_CURVE_POINTS} points.`
  }
  for (const [i, [x, y]] of points.entries()) {
    if (![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) {
      return `Curve point ${i + 1} must have numbers from 0 to 1.`
    }
    if (i > 0 && x - points[i - 1][0] < MIN_CURVE_GAP - 1e-9) {
      return `Curve point ${i + 1} must be at least ${MIN_CURVE_GAP} to the right of the previous point.`
    }
  }
  return null
}

/**
 * Tangents for monotone cubic Hermite interpolation (Fritsch and Carlson 1980).
 * Between two points the curve never leaves their y range.
 */
export function curveTangents(points: readonly CurvePoint[]): number[] {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]))
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0]
    if (i === points.length - 1) return slopes[i - 1]
    return slopes[i - 1] * slopes[i] <= 0 ? 0 : (slopes[i - 1] + slopes[i]) / 2
  })
  slopes.forEach((slope, i) => {
    if (slope === 0) {
      tangents[i] = tangents[i + 1] = 0
      return
    }
    const a = tangents[i] / slope
    const b = tangents[i + 1] / slope
    const length = Math.hypot(a, b)
    if (length > 3) {
      tangents[i] = (3 * a * slope) / length
      tangents[i + 1] = (3 * b * slope) / length
    }
  })
  return tangents
}

/** Evaluates the curve. Outside the first and last point, the end value holds. */
export function evaluateCurve(points: readonly CurvePoint[], tangents: readonly number[], x: number): number {
  const last = points.length - 1
  if (x <= points[0][0]) return points[0][1]
  if (x >= points[last][0]) return points[last][1]
  let i = 0
  while (x > points[i + 1][0]) i++
  const [x0, y0] = points[i]
  const [x1, y1] = points[i + 1]
  const h = x1 - x0
  const t = (x - x0) / h
  const t2 = t * t
  const t3 = t2 * t
  return (
    (2 * t3 - 3 * t2 + 1) * y0 +
    (t3 - 2 * t2 + t) * h * tangents[i] +
    (3 * t2 - 2 * t3) * y1 +
    (t3 - t2) * h * tangents[i + 1]
  )
}
