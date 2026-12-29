import { IDENTITY_RECIPE, type Recipe } from './recipe'

/**
 * Provisional starting looks, added once to a new library. They are ordinary
 * recipes from then on. Not calibrated, and not modeled on any film stock.
 */
export const STARTER_LOOKS: readonly Recipe[] = [
  {
    ...IDENTITY_RECIPE,
    id: 'quiet-35',
    name: 'Quiet 35',
    description: 'Provisional. Muted color, soft contrast.',
    temperature: 0.03,
    contrast: -0.15,
    highlights: -0.3,
    shadows: 0.1,
    saturation: -0.3,
    curves: { master: [[0, 0.03], [0.25, 0.225], [0.75, 0.765], [1, 0.98]] },
  },
  {
    ...IDENTITY_RECIPE,
    id: 'sunday',
    name: 'Sunday',
    description: 'Provisional. Warm, nostalgic, gently faded.',
    exposureEV: 0.15,
    temperature: 0.5,
    tint: 0.08,
    contrast: -0.05,
    highlights: -0.35,
    shadows: 0.12,
    saturation: -0.1,
    curves: { master: [[0, 0.05], [0.3, 0.3], [0.7, 0.74], [1, 0.97]] },
  },
  {
    ...IDENTITY_RECIPE,
    id: 'vivid',
    name: 'Vivid',
    description: 'Provisional. Rich color, crisp contrast.',
    contrast: 0.2,
    highlights: -0.2,
    shadows: 0.08,
    saturation: 0.28,
    curves: { master: [[0, 0], [0.25, 0.23], [0.75, 0.78], [1, 1]] },
  },
]
