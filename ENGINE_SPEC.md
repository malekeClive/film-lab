# Engine specification

Engine version 0.3.0. It evaluates the basic adjustments, master and RGB curves, the color mixer and color grading. `assertRenderable` rejects out-of-range values and any non-zero effect, so nothing is silently ignored.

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
| 9 | Color mixer | encoded | chroma reduced to fit 0..1 |
| 10 | Contrast | encoded | |
| 11 | Master curve | encoded | |
| 12 | Red, green and blue curves | encoded | |
| 13 | Saturation, then clamp | encoded | 0..1 per channel |
| 14 | Color grading | encoded | chroma reduced to fit 0..1 |
| 15 | Write RGBA8, no dithering | encoded, straight alpha | |

Every step reads one pixel only, so the whole pipeline can be baked into a 3D LUT.

Steps 3 to 15 are one shader pass in 32-bit float (`GRADE_FRAGMENT`). `grade.ts` is the CPU reference that tests compare against.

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

**Red, green and blue curves**: same rules, each on its own channel, after the master.

**Saturation** `s`: `c = Y + (c - Y) * (1 + s)`. Strong positive values can clip and shift hue.

**Fit**, used by the next two: a color is gray `Y` plus chroma `d = c - Y`. If a channel would leave 0..1, all of `d` is scaled down until it fits. Luma and hue direction stay.

**Color mixer**: hue, saturation and luminance for 8 bands, -1..1 each. Band centers in degrees: red 0, orange 30, yellow 60, green 120, aqua 180, blue 240, purple 270, magenta 300. A pixel between two centers blends both with smoothstep. With blended values `h, s, l`, and `C = max - min`:

```
hue  = hue + 30 * h          (max and min channel stay; luma may change)
Y'   = Y ^ (2 ^ (-l * w))    w = 1 - (1 - C)^3
d'   = d * (1 + s) * Y'/Y    then fit
```

All effects fade out as `C` reaches 0, so gray does not change and noise in gray areas gets no strong tint. The mixer runs before contrast and curves, so it sees the photo's own colors, and before saturation, so luminance still steers a black and white look. Opposite extreme hue values on close bands can swap the order of hues between them.

**Color grading**: each zone has a hue in degrees, amount `a` 0..1 and luminance `l` -1..1. Zone weights for shadows, midtones, highlights are `W(y) = ((1-y)^2, 2y(1-y), y^2)` and add up to 1. `B` is the balance.

```
tint = (hueColor - Y(hueColor)) * 0.3 * a          per zone
Y'   = clamp(Y + 0.25 * sum(W(Y) * l))
d'   = d + sum(W(Y ^ (2^-B)) * tint)               then fit
```

Tints keep luma, and pure black and white stay neutral. Luminance ignores the balance, which keeps tones in order at every setting. For tinted blacks, lift one of the RGB curves.

## Recipe files

A recipe is JSON with `schemaVersion` 2. `parseRecipe` in `schema.ts` checks every recipe that is imported, exported or read from storage.

- Every field in `recipe.ts` is required. Unknown fields are errors, because ignoring one would render a different look than its author saw.
- Numbers must be finite and in range; nothing is clamped silently. Curve rules are above.
- `id`: 1 to 64 letters, digits, `-` or `_`. `name`: 1 to 60 characters. `description`: up to 200.
- Format 2 needs `engineVersion` 0.3.0. Format 1 (engines 0.1.0 and 0.2.0) is upgraded on reading: RGB curves, mixer and grading become neutral. It renders the same as before. Stored recipes are rewritten in format 2 when next saved.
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
| DNG, RAF, NEF, ARW, CR2 | Largest embedded JPEG used, then treated as any JPEG; warning below a 2048 px long edge |
| The same without a JPEG of at least 640 px, CR3, other RAW types | Rejected |
| PQ/HLG PNG, CMYK, 12-bit JPEG, more than 64 MP, other formats | Rejected |

For RAW files (`raw.ts`), an orientation other than upright in the JPEG's own EXIF wins; otherwise the RAW file's value applies. If that value is a quarter turn and the JPEG is already taller than wide, it is taken as upright. The result is written into a new first EXIF block, so every later decode agrees. Lossless JPEG and JPEG-compressed sensor data are never used.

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
| GPU vs CPU grading: both ends of every basic slider, each curve, mixer and grading extremes, all combined | 1 code | within limit |
| PNG export vs preview, same size, graded or neutral | 0 codes | 0 |
| Display P3 to sRGB vs matrix math (one color) | 2 codes | 0 |
| Partly transparent pixels | 1 code | within limit |

Measured on an Apple M2 with Chrome 159.
