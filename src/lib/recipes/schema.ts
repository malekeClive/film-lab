import { curveProblem } from '../engine/curve'
import { FilmLabError } from '../image/errors'
import {
  ADJUSTMENT_RANGES, ENGINE_VERSION, SCHEMA_VERSION, type AdjustmentKey, type CurvePoint, type Recipe,
} from './recipe'

export const MAX_NAME_LENGTH = 60
export const MAX_DESCRIPTION_LENGTH = 200
const MAX_JSON_LENGTH = 100_000

/**
 * Engine versions whose recipes render the same on the current engine.
 * 0.1.0 could only render neutral values, which have not changed meaning.
 */
const COMPATIBLE_ENGINES = ['0.1.0', ENGINE_VERSION]

const ADJUSTMENTS = Object.keys(ADJUSTMENT_RANGES) as AdjustmentKey[]
const EFFECTS = ['grain', 'halation', 'bloom', 'vignette'] as const
const FIELDS = [
  'schemaVersion', 'engineVersion', 'id', 'name', 'description', 'inputColorSpace', 'gradingDomain',
  ...ADJUSTMENTS, 'curves', 'effects',
]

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

/** Checks untrusted data and returns a clean recipe. Throws FilmLabError with the reason. */
export function parseRecipe(data: unknown): Recipe {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return fail('This is not a recipe.')
  // Versions first: a newer file may well have fields we do not know.
  const { schemaVersion, engineVersion } = data as Fields
  if (schemaVersion === undefined) fail('This is not a recipe: schemaVersion is missing.')
  if (schemaVersion !== SCHEMA_VERSION) {
    fail(`Recipe format ${JSON.stringify(schemaVersion)} is not supported. This version reads format ${SCHEMA_VERSION}.`)
  }
  if (!COMPATIBLE_ENGINES.includes(engineVersion as string)) {
    fail(`Recipes for engine ${JSON.stringify(engineVersion)} are not supported. This is engine ${ENGINE_VERSION}.`)
  }

  const fields = object(data, 'The recipe', FIELDS)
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

  const { master } = object(fields.curves, 'curves', ['master'])
  if (!Array.isArray(master) || !master.every((point) => Array.isArray(point) && point.length === 2)) {
    return fail('curves.master must be a list of [x, y] points.')
  }
  const problem = curveProblem(master as unknown as CurvePoint[])
  if (problem) fail(problem)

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
    curves: { master: master.map(([x, y]) => [x, y] as const) },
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
