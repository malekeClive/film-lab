import { LUMA } from './grade'

export interface Histogram {
  /** 256 counts per channel. */
  r: Uint32Array
  g: Uint32Array
  b: Uint32Array
  luma: Uint32Array
  /** Pixels counted. Fully transparent pixels are left out. */
  total: number
  /** Share (0..1) of pixels with at least one channel at 0 or at 255. */
  clippedLow: number
  clippedHigh: number
}

export function computeHistogram(rgba: ArrayLike<number>): Histogram {
  const [r, g, b, luma] = Array.from({ length: 4 }, () => new Uint32Array(256))
  let total = 0
  let low = 0
  let high = 0
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue
    const red = rgba[i]
    const green = rgba[i + 1]
    const blue = rgba[i + 2]
    r[red]++
    g[green]++
    b[blue]++
    luma[Math.round(LUMA[0] * red + LUMA[1] * green + LUMA[2] * blue)]++
    if (red === 0 || green === 0 || blue === 0) low++
    if (red === 255 || green === 255 || blue === 255) high++
    total++
  }
  return { r, g, b, luma, total, clippedLow: total ? low / total : 0, clippedHigh: total ? high / total : 0 }
}
