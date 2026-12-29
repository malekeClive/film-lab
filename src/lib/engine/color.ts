/**
 * CPU reference for the transfer functions in shaders.ts (IEC 61966-2-1).
 * Tests compare the GPU against these.
 */
export const srgbToLinear = (v: number): number =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4

export const linearToSrgb = (v: number): number =>
  v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v))
