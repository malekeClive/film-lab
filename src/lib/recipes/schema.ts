import { curveProblem } from '../engine/curve'
import { FilmLabError } from '../image/errors'
import {
  ADJUSTMENT_RANGES, colorValues, CURVE_CHANNELS, ENGINE_VERSION, GRADING_ZONES, MIXER_BANDS, MIXER_KEYS,
  NEUTRAL_CURVE, NEUTRAL_GRADING, NEUTRAL_MIXER, SCHEMA_VERSION,
  type AdjustmentKey, type CurveChannel, type CurvePoint, type Recipe,
} from './recipe'

export const MAX_NAME_LENGTH = 60
export const MAX_DESCRIPTION_LENGTH = 200
const MAX_JSON_LENGTH = 100_000

/**
 * Readable engine versions per recipe format. All of them render the same on
 * the current engine: 0.3.0 only added steps that do nothing when neutral.
 */
const COMPATIBLE_ENGINES: Record<number, readonly string[]> = {
  1: ['0.1.0', '0.2.0'],
  [SCHEMA_VERSION]: [ENGINE_VERSION],
}

const ADJUSTMENTS = Object.keys(ADJUSTMENT_RANGES) as AdjustmentKey[]
const EFFECTS = ['grain', 'halation', 'bloom', 'vignette'] as const
const fieldsWith = (...added: string[]) => [
  'schemaVersion', 'engineVersion', 'id', 'name', 'description', 'inputColorSpace', 'gradingDomain',
  ...ADJUSTMENTS, 'curves', ...added, 'effects',
]
const FIELDS_V1 = fieldsWith()
const FIELDS = fieldsWith('mixer', 'grading')

type Fields = Record<string, unknown>

const fail = (message: string): never => {
  throw new FilmLabError(message)
}

function object(value: unknown, label: string, allowed: readonly string[]): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(`${label} must be an object.`)
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key))
  // Ignoring a field would render a different look than its author saw.
  if (unknown.length > 0) fail(`${label} has fields this version does not know: ${unknown.join(', ')}.`)
  return value as Fields
}

function number(value: unknown, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    return fail(`${label} must be a number from ${min} to ${max}.`)
  }
  return value
}

function string(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string' || value.length > maxLength) {
    return fail(`${label} must be text of at most ${maxLength} characters.`)
  }
  return value
}

export function recipeNameProblem(name: string): string | null {
  if (name.trim() === '') return 'Give the recipe a name.'
  return name.length > MAX_NAME_LENGTH ? `Recipe names can have at most ${MAX_NAME_LENGTH} characters.` : null
}

/** Format 1 to 2: the fields that did not exist yet become neutral. */
function upgradeV1(data: unknown): Fields {
  const fields = object(data, 'The recipe', FIELDS_V1)
  const { master } = object(fields.curves, 'curves', ['master'])
  return {
    ...fields,
    curves: { master, red: NEUTRAL_CURVE, green: NEUTRAL_CURVE, blue: NEUTRAL_CURVE },
    mixer: NEUTRAL_MIXER,
    grading: NEUTRAL_GRADING,
  }
}

function curve(value: unknown, channel: CurveChannel): CurvePoint[] {
  if (!Array.isArray(value) || !value.every((point) => Array.isArray(point) && point.length === 2)) {
    return fail(`curves.${channel} must be a list of [x, y] points.`)
  }
  const problem = curveProblem(value as CurvePoint[])
  if (problem) fail(`curves.${channel}: ${problem}`)
  return (value as CurvePoint[]).map(([x, y]) => [x, y] as const)
}

/** Copies the mixer and grading in a fixed field order, then checks every number. */
function colorFields(mixerData: unknown, gradingData: unknown): Pick<Recipe, 'mixer' | 'grading'> {
  const pick = (value: unknown, label: string, keys: readonly string[]) => {
    const fields = object(value, label, keys)
    return Object.fromEntries(keys.map((key) => [key, fields[key]]))
  }
  const bands = object(mixerData, 'mixer', MIXER_BANDS)
  const mixer = Object.fromEntries(
    MIXER_BANDS.map((band) => [band, pick(bands[band], `mixer.${band}`, MIXER_KEYS)]),
  ) as unknown as Recipe['mixer']
  const zones = object(gradingData, 'grading', [...GRADING_ZONES, 'balance'])
  const grading = {
    ...Object.fromEntries(
      GRADING_ZONES.map((zone) => [zone, pick(zones[zone], `grading.${zone}`, ['hue', 'amount', 'luminance'])]),
    ),
    balance: zones.balance,
  } as unknown as Recipe['grading']
  for (const [label, value, min, max] of colorValues({ mixer, grading })) number(value, label, min, max)
  return { mixer, grading }
}

/** Checks untrusted data and returns a clean recipe. Throws FilmLabError with the reason. */
export function parseRecipe(data: unknown): Recipe {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return fail('This is not a recipe.')
  // Versions first: a newer file may well have fields we do not know.
  const { schemaVersion, engineVersion } = data as Fields
  if (schemaVersion === undefined) fail('This is not a recipe: schemaVersion is missing.')
  const engines = typeof schemaVersion === 'number' ? COMPATIBLE_ENGINES[schemaVersion] : undefined
  if (!engines) {
    fail(`Recipe format ${JSON.stringify(schemaVersion)} is not supported. This version reads formats 1 to ${SCHEMA_VERSION}.`)
  }
  if (!engines!.includes(engineVersion as string)) {
    fail(`Recipes for engine ${JSON.stringify(engineVersion)} are not supported. This is engine ${ENGINE_VERSION}.`)
  }

  const fields = object(schemaVersion === 1 ? upgradeV1(data) : data, 'The recipe', FIELDS)
  const id = string(fields.id, 'id', 64)
  if (!/^[A-Za-z0-9_-]+$/.test(id)) fail('id may only use letters, digits, - and _.')
  const name = string(fields.name, 'name', MAX_NAME_LENGTH)
  const nameProblem = recipeNameProblem(name)
  if (nameProblem) fail(nameProblem)
  if (fields.inputColorSpace !== 'srgb') fail('inputColorSpace must be "srgb".')
  if (fields.gradingDomain !== 'srgb-encoded') fail('gradingDomain must be "srgb-encoded".')

  const adjustments = Object.fromEntries(
    ADJUSTMENTS.map((key) => [key, number(fields[key], key, ...ADJUSTMENT_RANGES[key])]),
  ) as Record<AdjustmentKey, number>

  const curveFields = object(fields.curves, 'curves', CURVE_CHANNELS)
  const curves = Object.fromEntries(
    CURVE_CHANNELS.map((channel) => [channel, curve(curveFields[channel], channel)]),
  ) as unknown as Recipe['curves']

  const effectFields = object(fields.effects, 'effects', EFFECTS)
  const effects = Object.fromEntries(
    EFFECTS.map((key) => [key, number(effectFields[key], `effects.${key}`, 0, 1)]),
  ) as Recipe['effects']
  const used = EFFECTS.filter((key) => effects[key] !== 0)
  if (used.length > 0) fail(`This recipe uses effects that are not available yet: ${used.join(', ')}.`)

  return {
    schemaVersion: SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    id,
    name,
    description: string(fields.description, 'description', MAX_DESCRIPTION_LENGTH),
    inputColorSpace: 'srgb',
    gradingDomain: 'srgb-encoded',
    ...adjustments,
    curves,
    ...colorFields(fields.mixer, fields.grading),
    effects,
  }
}

export function parseRecipeJson(text: string): Recipe {
  if (text.length > MAX_JSON_LENGTH) fail('This file is too large to be a recipe.')
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    fail('This file is not valid JSON.')
  }
  return parseRecipe(data)
}

/** Same field order every time, so equal recipes give equal text. */
export function serializeRecipe(recipe: Recipe): string {
  const ordered = Object.fromEntries(FIELDS.map((key) => [key, recipe[key as keyof Recipe]]))
  return `${JSON.stringify(ordered, null, 2)}\n`
}

export const sameRecipe = (a: Recipe, b: Recipe) => a === b || serializeRecipe(a) === serializeRecipe(b)

/** Safe file name part, for example "Quiet 35" becomes "quiet-35". */
export const slugify = (name: string) =>
  name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'recipe'
