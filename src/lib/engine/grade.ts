import {
  GRADING_ZONES, isNeutralGrading, isNeutralMixer, MIXER_BANDS, type BandAdjustment, type MixerBand, type Recipe, type ZoneGrade,
} from '../recipes/recipe'
import { clamp01, hueToRgb, linearToSrgb, srgbToLinear } from './color'
import { curveTangents, evaluateCurve } from './curve'

export type Rgb = [r: number, g: number, b: number]

/** Rec. 709 weights: luminance on linear values, luma on encoded values. */
export const LUMA = [0.2126, 0.7152, 0.0722] as const

const luma = ([r, g, b]: Rgb) => LUMA[0] * r + LUMA[1] * g + LUMA[2] * b
const scale = (rgb: Rgb, by: number) => rgb.map((v) => v * by) as Rgb

/** Per-channel linear gains. Neutral gray keeps its luminance. */
export function whiteBalanceGains(temperature: number, tint: number): Rgb {
  const gains: Rgb = [
    2 ** (0.5 * temperature + 0.25 * tint),
    2 ** (-0.5 * tint),
    2 ** (-0.5 * temperature + 0.25 * tint),
  ]
  return scale(gains, 1 / luma(gains))
}

/** Center hue of each mixer band, in degrees. */
export const BAND_HUES: Record<MixerBand, number> = {
  red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 240, purple: 270, magenta: 300,
}
/** Hue change in degrees at a mixer hue of 1. */
export const MAX_HUE_SHIFT = 30
/** Channel offset at a grading amount of 1. */
export const TINT_STRENGTH = 0.3
/** Luma change at a grading luminance of 1. Larger values could reverse tones. */
export const LIFT_STRENGTH = 0.25

/** Adds `chroma` (zero luma) to gray `y`, reduced as a whole where it would leave 0..1. */
function fitGamut(y: number, chroma: Rgb): Rgb {
  const high = Math.max(...chroma)
  const low = Math.min(...chroma)
  let fit = 1
  if (high > 1 - y) fit = Math.min(fit, (1 - y) / high)
  if (low < -y) fit = Math.min(fit, y / -low)
  return chroma.map((v) => clamp01(y + v * fit)) as Rgb
}

function hueOf([r, g, b]: Rgb, max: number, chroma: number): number {
  if (max === r) return 60 * ((((g - b) / chroma) % 6 + 6) % 6)
  return max === g ? 60 * ((b - r) / chroma + 2) : 60 * ((r - g) / chroma + 4)
}

function applyMixer(c: Rgb, mixer: Recipe['mixer']): Rgb {
  const max = Math.max(...c)
  const min = Math.min(...c)
  const chroma = max - min
  if (chroma <= 0) return c
  const hue = hueOf(c, max, chroma)
  let i = MIXER_BANDS.length - 1
  while (i > 0 && hue < BAND_HUES[MIXER_BANDS[i]]) i--
  const next = (i + 1) % MIXER_BANDS.length
  const from = BAND_HUES[MIXER_BANDS[i]]
  const x = (hue - from) / ((next === 0 ? 360 : BAND_HUES[MIXER_BANDS[next]]) - from)
  const t = x * x * (3 - 2 * x)
  const mixed = (key: keyof BandAdjustment) =>
    mixer[MIXER_BANDS[i]][key] * (1 - t) + mixer[MIXER_BANDS[next]][key] * t

  const turned = hueToRgb(hue + MAX_HUE_SHIFT * mixed('hue')).map((v) => min + chroma * v) as Rgb
  const y = luma(turned)
  const weight = 1 - (1 - chroma) ** 3
  const moved = y ** (2 ** (-mixed('luminance') * weight))
  const amount = (1 + mixed('saturation')) * (moved / y)
  return fitGamut(moved, turned.map((v) => (v - y) * amount) as Rgb)
}

/** Zero-luma color offset of one grading wheel. */
export function zoneTint({ hue, amount }: ZoneGrade): Rgb {
  const color = hueToRgb(hue)
  const y = luma(color)
  return color.map((v) => (v - y) * amount * TINT_STRENGTH) as Rgb
}

/** Shadow, midtone and highlight weights. They always add up to 1. */
const zoneWeights = (y: number): Rgb => [(1 - y) ** 2, 2 * y * (1 - y), y ** 2]

function applyGrading(c: Rgb, grading: Recipe['grading'], tints: Rgb[]): Rgb {
  const y = luma(c)
  const lift = zoneWeights(y).reduce((sum, w, i) => sum + w * grading[GRADING_ZONES[i]].luminance, 0)
  const moved = clamp01(y + LIFT_STRENGTH * lift)
  const weights = zoneWeights(y ** (2 ** -grading.balance))
  const chroma = c.map((v, ch) => v - y + weights.reduce((sum, w, i) => sum + w * tints[i][ch], 0)) as Rgb
  return fitGamut(moved, chroma)
}

/**
 * CPU reference for GRADE_FRAGMENT, in the same order as ENGINE_SPEC.md.
 * Input and output are sRGB-encoded 0..1. Tests compare the GPU against it;
 * the app itself renders on the GPU only.
 */
export function createGrade(recipe: Recipe): (rgb: Rgb) => Rgb {
  const gains = scale(whiteBalanceGains(recipe.temperature, recipe.tint), 2 ** recipe.exposureEV)
  const withTangents = (points: Recipe['curves']['master']) => ({ points, tangents: curveTangents(points) })
  const master = withTangents(recipe.curves.master)
  const channels = [recipe.curves.red, recipe.curves.green, recipe.curves.blue].map(withTangents)
  const { contrast, grading, highlights, mixer, saturation, shadows } = recipe
  const mixes = !isNeutralMixer(mixer)
  const grades = !isNeutralGrading(grading)
  const tints = GRADING_ZONES.map((zone) => zoneTint(grading[zone]))

  const applyContrast = (v: number) => {
    if (contrast <= 0) return 0.5 + (v - 0.5) * (1 + 0.5 * contrast)
    const power = 2 ** contrast
    return v < 0.5 ? 0.5 * (2 * v) ** power : 1 - 0.5 * (2 * (1 - v)) ** power
  }

  return (rgb) => {
    let c = rgb.map((v, i) => linearToSrgb(srgbToLinear(v) * gains[i])) as Rgb

    const room = 1 - Math.min(1, luma(c))
    c = scale(c, 1 + shadows * (shadows > 0 ? 2 : 0.9) * room ** 3)

    const y = luma(c)
    if (y > 0.5) {
      const t = y - 0.5
      const moved = highlights < 0 ? t / (1 - highlights * t) : t * (1 + highlights * t)
      c = scale(c, (0.5 + moved) / y)
    }

    c = c.map(clamp01) as Rgb
    if (mixes) c = applyMixer(c, mixer)

    c = c.map((v, i) => {
      const toned = evaluateCurve(master.points, master.tangents, applyContrast(v))
      return evaluateCurve(channels[i].points, channels[i].tangents, toned)
    }) as Rgb

    const gray = luma(c)
    c = c.map((v) => clamp01(gray + (v - gray) * (1 + saturation))) as Rgb
    return grades ? applyGrading(c, grading, tints) : c
  }
}
