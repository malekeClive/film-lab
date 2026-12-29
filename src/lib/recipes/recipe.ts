import { curveProblem } from '../engine/curve'
import { FilmLabError } from '../image/errors'

export const SCHEMA_VERSION = 2
export const ENGINE_VERSION = '0.3.0'

export type CurvePoint = readonly [x: number, y: number]

export const CURVE_CHANNELS = ['master', 'red', 'green', 'blue'] as const
export type CurveChannel = (typeof CURVE_CHANNELS)[number]

/** Mixer bands in hue order. Their center hues are in grade.ts. */
export const MIXER_BANDS = ['red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta'] as const
export type MixerBand = (typeof MIXER_BANDS)[number]
export const MIXER_KEYS = ['hue', 'saturation', 'luminance'] as const
export type MixerKey = (typeof MIXER_KEYS)[number]
/** Each value is -1..1 with 0 neutral. */
export type BandAdjustment = Record<MixerKey, number>

export const GRADING_ZONES = ['shadows', 'midtones', 'highlights'] as const
export type GradingZone = (typeof GRADING_ZONES)[number]
/** `hue` in degrees 0..360, `amount` 0..1, `luminance` -1..1. */
export interface ZoneGrade {
  hue: number
  amount: number
  luminance: number
}

/** Recipe contract v2. Version 1 had only the master curve, no mixer and no grading. */
export interface Recipe {
  schemaVersion: 2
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
  curves: Record<CurveChannel, readonly CurvePoint[]>
  mixer: Record<MixerBand, BandAdjustment>
  /** `balance` -1..1: positive gives the highlight color more of the range. */
  grading: Record<GradingZone, ZoneGrade> & { balance: number }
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

export const NEUTRAL_CURVES: Recipe['curves'] = {
  master: NEUTRAL_CURVE, red: NEUTRAL_CURVE, green: NEUTRAL_CURVE, blue: NEUTRAL_CURVE,
}

export const NEUTRAL_BAND: BandAdjustment = { hue: 0, saturation: 0, luminance: 0 }

export const NEUTRAL_MIXER = Object.fromEntries(MIXER_BANDS.map((band) => [band, NEUTRAL_BAND])) as Recipe['mixer']

export const NEUTRAL_ZONE: ZoneGrade = { hue: 0, amount: 0, luminance: 0 }

export const NEUTRAL_GRADING: Recipe['grading'] = {
  shadows: NEUTRAL_ZONE, midtones: NEUTRAL_ZONE, highlights: NEUTRAL_ZONE, balance: 0,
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
  curves: NEUTRAL_CURVES,
  mixer: NEUTRAL_MIXER,
  grading: NEUTRAL_GRADING,
  effects: { grain: 0, halation: 0, bloom: 0, vignette: 0 },
}

export const isNeutralCurve = (points: readonly CurvePoint[]) => points.every(([x, y]) => x === y) && points[0][0] === 0 && points[points.length - 1][0] === 1

export const isNeutralBand = (band: BandAdjustment) => MIXER_KEYS.every((key) => band[key] === 0)
export const isNeutralMixer = (mixer: Recipe['mixer']) => MIXER_BANDS.every((band) => isNeutralBand(mixer[band]))

/** A hue without an amount does nothing, and neither does the balance on its own. */
export const isNeutralZone = (zone: ZoneGrade) => zone.amount === 0 && zone.luminance === 0
export const isNeutralGrading = (grading: Recipe['grading']) => GRADING_ZONES.every((zone) => isNeutralZone(grading[zone]))

export const isNeutral = (recipe: Recipe) =>
  ADJUSTMENTS.every((key) => recipe[key] === 0) &&
  CURVE_CHANNELS.every((channel) => isNeutralCurve(recipe.curves[channel])) &&
  isNeutralMixer(recipe.mixer) &&
  isNeutralGrading(recipe.grading)

/** Every numeric mixer and grading value with its path and allowed range. */
export function colorValues({ mixer, grading }: Pick<Recipe, 'mixer' | 'grading'>) {
  const values: [label: string, value: number, min: number, max: number][] = []
  for (const band of MIXER_BANDS) {
    for (const key of MIXER_KEYS) values.push([`mixer.${band}.${key}`, mixer[band][key], -1, 1])
  }
  for (const zone of GRADING_ZONES) {
    values.push([`grading.${zone}.hue`, grading[zone].hue, 0, 360])
    values.push([`grading.${zone}.amount`, grading[zone].amount, 0, 1])
    values.push([`grading.${zone}.luminance`, grading[zone].luminance, -1, 1])
  }
  values.push(['grading.balance', grading.balance, -1, 1])
  return values
}

/** Throws when the engine would misrender or ignore part of the recipe. */
export function assertRenderable(recipe: Recipe): void {
  const adjustments = ADJUSTMENTS.map((key) => [key, recipe[key], ...ADJUSTMENT_RANGES[key]] as const)
  for (const [key, value, min, max] of [...adjustments, ...colorValues(recipe)]) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new FilmLabError(`Recipe value ${key} must be a number from ${min} to ${max}.`)
    }
  }
  for (const channel of CURVE_CHANNELS) {
    const problem = curveProblem(recipe.curves[channel])
    if (problem) throw new FilmLabError(`${channel} curve: ${problem}`)
  }
  const effects = Object.entries(recipe.effects).filter(([, value]) => value !== 0)
  if (effects.length > 0) {
    throw new FilmLabError(`Engine ${ENGINE_VERSION} cannot render: ${effects.map(([key]) => key).join(', ')}.`)
  }
}
