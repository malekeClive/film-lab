# Engine specification

Engine version 0.2.0. It evaluates every basic adjustment and the master curve. `assertRenderable` rejects out-of-range values and any non-zero effect, so nothing is silently ignored.

These are display-referred grading controls. They do not model film or a sensor.

## Pipeline

| # | Step | Domain | Clipping |
|---|---|---|---|
| 1 | Inspect headers; reject or warn (`inspect.ts`) | bytes | |
| 2 | Decode, orient, convert non-sRGB profiles (`decode.ts`) | encoded RGBA8, straight alpha | to sRGB gamut |
| 3 | sRGB to linear | linear | |
| 4 | Exposure and white balance | linear | none, may exceed 1 |
| 5 | Linear to sRGB, same formula above 1 | encoded | none |
| 6 | Shadows | encoded | none |
| 7 | Highlights | encoded | none |
| 8 | Clamp | encoded | 0..1 per channel |
| 9 | Contrast | encoded | |
| 10 | Master curve | encoded | |
| 11 | Saturation, then clamp | encoded | 0..1 per channel |
| 12 | Write RGBA8, no dithering | encoded, straight alpha | |

Steps 3 to 12 are one shader pass in 32-bit float (`GRADE_FRAGMENT`). `grade.ts` is the CPU reference that tests compare against.

## Adjustments

`c` is one RGB channel. `Y = 0.2126 R + 0.7152 G + 0.0722 B` of the values entering that step. All parameters are -1..1 with 0 neutral, except exposure.

**Exposure** `EV`, -3..3 stops: `c = c * 2^EV`

**Temperature** `t` and **tint** `n`: positive is warmer, and more magenta.

```
gain = (2^(0.5t + 0.25n), 2^(-0.5n), 2^(-0.5t + 0.25n))
c    = c * gain / Y(gain)
```

Dividing by the luminance of the gains keeps the luminance of neutral gray. This is a post-capture approximation with no Kelvin meaning.

**Shadows** `s`: `c = c * (1 + s * k * (1 - min(Y, 1))^3)`, with `k = 2` for `s > 0` and `k = 0.9` otherwise. Black and white stay fixed.

**Highlights** `h`, only where `Y > 0.5`, with `u = Y - 0.5`:

```
h < 0:  Y' = 0.5 + u / (1 - h*u)
h > 0:  Y' = 0.5 + u * (1 + h*u)
c = c * Y'/Y
```

Negative values compress without a ceiling, so tones that exposure pushed past 1 become distinct again. Highlights already clipped in the source file cannot be recovered.

**Contrast** `k`, pivot 0.5:

```
k <= 0:  c = 0.5 + (c - 0.5) * (1 + 0.5k)
k > 0:   p = 2^k
         c = 0.5 * (2c)^p               for c < 0.5
         c = 1 - 0.5 * (2(1 - c))^p     otherwise
```

Positive contrast keeps black and white fixed. Negative contrast lifts black and lowers white, for a faded look. It works per channel, so it also changes saturation.

**Master curve**, per channel: monotone cubic Hermite (Fritsch and Carlson, 1980). Inner tangents start as the mean of the two neighboring slopes, or 0 where the slope changes sign; end tangents equal the end slope. Tangent pairs outside the radius-3 circle are scaled back to it.

- 2 to 16 points, x and y in 0..1, x increasing by at least 0.01.
- The curve passes through every point and does not overshoot between them.
- Left of the first point and right of the last, the end value holds.
- The shader evaluates the curve directly; there is no lookup table.

**Saturation** `s`: `c = Y + (c - Y) * (1 + s)`. Strong positive values can clip and shift hue.

## Recipe files

A recipe is JSON with `schemaVersion` 1. `parseRecipe` in `schema.ts` checks every recipe that is imported, exported or read from storage.

- Every field in `recipe.ts` is required. Unknown fields are errors, because ignoring one would render a different look than its author saw.
- Numbers must be finite and in range; nothing is clamped silently. Curve rules are above.
- `id`: 1 to 64 letters, digits, `-` or `_`. `name`: 1 to 60 characters. `description`: up to 200.
- `engineVersion` must be 0.1.0 or 0.2.0. A 0.1.0 recipe could only be neutral, so it is moved to 0.2.0 unchanged.
- Effects must be 0 until the engine can render them.
- If a formula's meaning changes, `ENGINE_VERSION` changes, and older recipes need an explicit migration.

The contact sheet runs the same shader on a stored PNG of each photo, reduced to a 512 px long edge.

## Histogram

256 bins per channel of encoded output, for the original or the processed preview. It reads an even grid of unaveraged preview pixels, at most 1024 per side. Clip percentages count pixels with any channel at 0 or at 255. The end bins do not set the chart's height.

## Transfer functions (IEC 61966-2-1)

```
linear(v)  = v / 12.92                      if v <= 0.04045
           = ((v + 0.055) / 1.055) ^ 2.4    otherwise

encoded(v) = v * 12.92                      if v <= 0.0031308
           = 1.055 * v ^ (1/2.4) - 0.055    otherwise
```

Textures are plain `RGBA8`, not `SRGB8_ALPHA8`, and WebGL color conversion is off. The shader is therefore the only place where gamma is applied. `color.ts` is the CPU reference.

## Input policy

| Input | Result |
|---|---|
| JPEG/PNG, untagged or sRGB | Stored values used unchanged |
| Other RGB or gray profile, PNG gamma, unreadable profile | Browser converts to sRGB, with a warning |
| EXIF "uncalibrated" without a profile | Read as sRGB, with a warning |
| JPEG with an HDR gain map | SDR base image used, with a warning |
| 16-bit PNG | Reduced to 8 bits, with a warning |
| PQ/HLG PNG, CMYK, 12-bit JPEG, more than 64 MP, other formats | Rejected |

A profile counts as sRGB when its D50 colorants are within 0.003 and its tone curves within 0.004 of the standard. Its name is ignored.

## Preview and export

- Both run the same shader program on the same decoded input.
- The preview source is reduced to a 2048 px long edge by the browser's `high` resampler, in the encoded domain. Reduced previews can therefore differ slightly from a reduced export at fine edges. Flat colors match.
- Export re-decodes the original and renders 2048 px tiles. The pass reads one texel per pixel, so tiles need no overlap. Spatial effects will need overlap.
- Export never resizes. The written file's header is read back, and a size mismatch is an error.
- JPEG quality is 0.95. Transparency is placed on white.

Row 0 of every image texture is the top of the photo. Only the on-screen draw flips.

## Tolerances

| Check | Limit | Measured |
|---|---|---|
| GPU vs CPU transfer functions | 1e-5 | 3.6e-7 |
| Neutral recipe on opaque images | 0 codes | 0 |
| GPU vs CPU grading, both ends of every slider, curve, and all combined | 1 code | within limit |
| PNG export vs preview, same size, graded or neutral | 0 codes | 0 |
| Display P3 to sRGB vs matrix math (one color) | 2 codes | 0 |
| Partly transparent pixels | 1 code | within limit |

Measured on an Apple M2 with Chrome 159.
