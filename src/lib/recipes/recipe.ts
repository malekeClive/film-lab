import { curveProblem } from '../engine/curve'
import { FilmLabError } from '../image/errors'

export const SCHEMA_VERSION = 1
export const ENGINE_VERSION = '0.2.0'

export type CurvePoint = readonly [x: number, y: number]

/** Recipe contract v1 (handoff section 6). */
export interface Recipe {
  schemaVersion: 1
  engineVersion: string
  id: string
  name: string
  description: string
  inputColorSpace: 'srgb'
  gradingDomain: 'srgb-encoded'
  exposureEV: number
  temperature: number
  tint: number
  contrast: number
  saturation: number
  highlights: number
  shadows: number
  curves: { master: readonly CurvePoint[] }
  effects: { grain: number; halation: number; bloom: number; vignette: number }
}

export type AdjustmentKey =
  | 'exposureEV'
  | 'temperature'
  | 'tint'
  | 'contrast'
  | 'highlights'
  | 'shadows'
  | 'saturation'

/** Allowed range for each adjustment. Zero is always neutral. */
export const ADJUSTMENT_RANGES: Record<AdjustmentKey, readonly [min: number, max: number]> = {
  exposureEV: [-3, 3],
  temperature: [-1, 1],
  tint: [-1, 1],
  contrast: [-1, 1],
  highlights: [-1, 1],
  shadows: [-1, 1],
  saturation: [-1, 1],
}

const ADJUSTMENTS = Object.keys(ADJUSTMENT_RANGES) as AdjustmentKey[]

export const NEUTRAL_CURVE: readonly CurvePoint[] = [[0, 0], [1, 1]]

export const NEUTRAL_ADJUSTMENTS: Record<AdjustmentKey, number> = {
  exposureEV: 0,
  temperature: 0,
  tint: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  saturation: 0,
}

/** The neutral starting point. Rendering it returns the decoded source. */
export const IDENTITY_RECIPE: Recipe = {
  schemaVersion: SCHEMA_VERSION,
  engineVersion: ENGINE_VERSION,
  id: 'untitled',
  name: 'Untitled',
  description: '',
  inputColorSpace: 'srgb',
  gradingDomain: 'srgb-encoded',
  ...NEUTRAL_ADJUSTMENTS,
  curves: { master: NEUTRAL_CURVE },
  effects: { grain: 0, halation: 0, bloom: 0, vignette: 0 },
}

export const isNeutralCurve = (points: readonly CurvePoint[]) => points.every(([x, y]) => x === y) && points[0][0] === 0 && points[points.length - 1][0] === 1

export const isNeutral = (recipe: Recipe) =>
  ADJUSTMENTS.every((key) => recipe[key] === 0) && isNeutralCurve(recipe.curves.master)

/** Throws when the engine would misrender or ignore part of the recipe. */
export function assertRenderable(recipe: Recipe): void {
  for (const key of ADJUSTMENTS) {
    const [min, max] = ADJUSTMENT_RANGES[key]
    const value = recipe[key]
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new FilmLabError(`Recipe value ${key} must be a number from ${min} to ${max}.`)
    }
  }
  const problem = curveProblem(recipe.curves.master)
  if (problem) throw new FilmLabError(problem)
  const effects = Object.entries(recipe.effects).filter(([, value]) => value !== 0)
  if (effects.length > 0) {
    throw new FilmLabError(`Engine ${ENGINE_VERSION} cannot render: ${effects.map(([key]) => key).join(', ')}.`)
  }
}
