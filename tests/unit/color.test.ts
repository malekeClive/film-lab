import { expect, test } from 'vitest'
import { clamp01, linearToSrgb, srgbToLinear } from '@/lib/engine/color'

test('transfer functions hit published reference points', () => {
  expect(srgbToLinear(0)).toBe(0)
  expect(srgbToLinear(1)).toBeCloseTo(1, 12)
  expect(srgbToLinear(0.5)).toBeCloseTo(0.21404114, 7)
  expect(linearToSrgb(0.18)).toBeCloseTo(0.46135613, 7)
})

test('segments meet at the breakpoint', () => {
  expect(srgbToLinear(0.04045)).toBeCloseTo(srgbToLinear(0.0404500001), 6)
  expect(linearToSrgb(0.0031308)).toBeCloseTo(linearToSrgb(0.0031308001), 6)
})

test('every 8-bit code survives a round trip', () => {
  for (let code = 0; code < 256; code++) {
    expect(Math.round(linearToSrgb(srgbToLinear(code / 255)) * 255)).toBe(code)
  }
})

test('clamp01', () => {
  expect([-0.1, 0.4, 1.2].map(clamp01)).toEqual([0, 0.4, 1])
})
