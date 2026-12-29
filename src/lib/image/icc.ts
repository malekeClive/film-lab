import { srgbToLinear } from '../engine/color'

/**
 * Minimal ICC reader. It answers one question: do this profile's numbers mean
 * sRGB? Profiles are judged by colorants and tone curve, not by name, because
 * names vary by vendor.
 */
export type ProfileKind = 'srgb' | 'other-rgb' | 'gray' | 'cmyk' | 'unknown'

export interface ProfileInfo {
  kind: ProfileKind
  description: string
}

// sRGB primaries adapted to the D50 profile connection space (ICC sRGB profile).
const SRGB_COLORANTS = {
  rXYZ: [0.4361, 0.2225, 0.0139],
  gXYZ: [0.3851, 0.7169, 0.0971],
  bXYZ: [0.1431, 0.0606, 0.7141],
} as const

const COLORANT_TOLERANCE = 0.003
const CURVE_TOLERANCE = 0.004

const ascii = (view: DataView, offset: number, length: number) => {
  let out = ''
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i))
  return out
}

const s15Fixed16 = (view: DataView, offset: number) => view.getInt32(offset) / 65536

function readDescription(view: DataView, offset: number): string {
  const type = ascii(view, offset, 4)
  if (type === 'desc') {
    const length = view.getUint32(offset + 8)
    return ascii(view, offset + 12, Math.max(0, length - 1))
  }
  if (type === 'mluc' && view.getUint32(offset + 8) > 0) {
    const length = view.getUint32(offset + 20)
    const start = offset + view.getUint32(offset + 24)
    let out = ''
    for (let i = 0; i + 1 < length; i += 2) out += String.fromCharCode(view.getUint16(start + i))
    return out
  }
  return ''
}

/** Evaluates a TRC tag at x in 0..1. Returns NaN for forms we do not support. */
function evaluateCurve(view: DataView, offset: number, x: number): number {
  const type = ascii(view, offset, 4)
  if (type === 'curv') {
    const count = view.getUint32(offset + 8)
    if (count === 0) return x
    if (count === 1) return x ** (view.getUint16(offset + 12) / 256)
    const position = x * (count - 1)
    const index = Math.min(Math.floor(position), count - 2)
    const a = view.getUint16(offset + 12 + index * 2) / 65535
    const b = view.getUint16(offset + 14 + index * 2) / 65535
    return a + (b - a) * (position - index)
  }
  if (type === 'para') {
    const form = view.getUint16(offset + 8)
    const p = (i: number) => s15Fixed16(view, offset + 12 + i * 4)
    if (form === 0) return x ** p(0)
    if (form === 3) return x >= p(4) ? (p(1) * x + p(2)) ** p(0) : p(3) * x
    // Form 3 plus two offsets. Chrome writes sRGB this way, with both at 0.
    if (form === 4) return x >= p(4) ? (p(1) * x + p(2)) ** p(0) + p(5) : p(3) * x + p(6)
  }
  return NaN
}

export function identifyProfile(bytes: Uint8Array): ProfileInfo {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (ascii(view, 36, 4) !== 'acsp') return { kind: 'unknown', description: 'Unreadable profile' }

    const tags = new Map<string, number>()
    const tagCount = Math.min(view.getUint32(128), 100)
    for (let i = 0; i < tagCount; i++) {
      const entry = 132 + i * 12
      tags.set(ascii(view, entry, 4), view.getUint32(entry + 4))
    }

    const descOffset = tags.get('desc')
    const description =
      (descOffset === undefined ? '' : readDescription(view, descOffset)) || 'Unnamed profile'

    const space = ascii(view, 16, 4)
    if (space === 'CMYK') return { kind: 'cmyk', description }
    if (space === 'GRAY') return { kind: 'gray', description }
    if (space !== 'RGB ') return { kind: 'unknown', description }

    const colorantsMatch = Object.entries(SRGB_COLORANTS).every(([tag, expected]) => {
      const offset = tags.get(tag)
      return (
        offset !== undefined &&
        expected.every(
          (value, i) => Math.abs(s15Fixed16(view, offset + 8 + i * 4) - value) <= COLORANT_TOLERANCE,
        )
      )
    })
    const curvesMatch = ['rTRC', 'gTRC', 'bTRC'].every((tag) => {
      const offset = tags.get(tag)
      return (
        offset !== undefined &&
        [0.02, 0.1, 0.25, 0.5, 0.75].every(
          (x) => Math.abs(evaluateCurve(view, offset, x) - srgbToLinear(x)) <= CURVE_TOLERANCE,
        )
      )
    })
    return { kind: colorantsMatch && curvesMatch ? 'srgb' : 'other-rgb', description }
  } catch {
    // RangeError from a truncated profile.
    return { kind: 'unknown', description: 'Unreadable profile' }
  }
}
