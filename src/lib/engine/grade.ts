import type { Recipe } from '../recipes/recipe'
import { clamp01, linearToSrgb, srgbToLinear } from './color'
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

/**
 * CPU reference for GRADE_FRAGMENT, in the same order as ENGINE_SPEC.md.
 * Input and output are sRGB-encoded 0..1. Tests compare the GPU against it;
 * the app itself renders on the GPU only.
 */
export function createGrade(recipe: Recipe): (rgb: Rgb) => Rgb {
  const gains = scale(whiteBalanceGains(recipe.temperature, recipe.tint), 2 ** recipe.exposureEV)
  const points = recipe.curves.master
  const tangents = curveTangents(points)
  const { contrast, highlights, saturation, shadows } = recipe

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

    c = c.map((v) => evaluateCurve(points, tangents, applyContrast(clamp01(v)))) as Rgb

    const gray = luma(c)
    return c.map((v) => clamp01(gray + (v - gray) * (1 + saturation))) as Rgb
  }
}
