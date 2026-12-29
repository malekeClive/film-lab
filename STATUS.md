# Status

Updated 2026-12-29.

## Phases

- [x] **A**: UI shell, import, orientation, identity renderer, split, zoom, export
- [x] **B**: basic adjustments, tone curve, histogram, reset
- [x] **C**: recipe library, IndexedDB, JSON import/export, batch thumbnails, three looks
- [x] **D**: RGB curves, color mixer, grading wheels (LUT export dropped, see decision 28)
- [ ] **E**: spatial effects, more profiles, mobile parity

## Test results

185 automated tests pass, in Node and in Chrome. They cover:

- **Phase A:** transfer functions, exact neutral rendering, all 8 EXIF orientations, profile detection, P3 conversion, tile seams, GPU object cleanup, context loss and rejected files.
- **Phase B:** ±1 EV on linear patches, gray staying neutral, tone order, highlight recovery, curve interpolation and validation, GPU vs CPU at both ends of every slider, graded export vs preview, and the histogram.
- **Phase C:** recipe validation (16 kinds of bad data, broken and oversized files), exact JSON round trip in values and pixels, recipes and photos surviving a database reopen, photos stored byte for byte.
- **Phase D so far:** each mixer band alone, gray and luma behavior, no steps around the hue circle, black and white mixing, tone order in grading, GPU vs CPU at mixer and grading extremes, format 1 upgrade, 11 more kinds of bad data.

Phase D in the running app, with a script and a synthetic chart: RGB curve, mixer, wheel (mouse and keyboard) and resets change the preview; a format 1 recipe already in browser storage loads without showing unsaved changes, and saves and reloads in format 2. No console errors. The timings below are from before Phase D.

Checked in the running app with a script and a 16 MP photo: every slider changes the preview and its reset restores it; curve points can be added, dragged and removed; the look stays when the photo changes; export works. For Phase C: photos and recipes survive a reload; save, discard and cancel each do the right thing; duplicate, delete, JSON import and export work; the contact sheet follows the recipe; and a reload with unsaved changes asks first. No console errors.

## Measurements

Apple M2, Chrome 159 headless, one run, synthetic 12 MP JPEG, neutral recipe:

| Step | Time |
|---|---|
| Decode and reduce to preview | 265 ms |
| Preview upload, render and readback | 23 ms |
| Full-resolution PNG export | 631 ms |
| Full-resolution JPEG export | 402 ms |

Dragging sliders on a 16 MP photo at 2x pixel density: median frame 17 ms. The final runs had one frame over 20 ms (33 ms). An earlier run had a single 417 ms frame shortly after an export. It did not recur and its cause is unknown.

## Known limitations

- Recipes and photos exist only in one browser on one computer. There is no backup except exporting recipes as JSON.
- With Film Lab open in two tabs, the last save wins and the other tab does not update.
- The three looks are provisional. They were judged on six small landscape images only: no skin, street or indoor light.
- A very full disk (storage quota) has an error message, but that case has not been tested.
- There is no undo; each control has a reset.
- Strong saturation can clip and shift hue.
- The color mixer and grading have only been judged on a synthetic chart, not on camera photos.
- Camera RAW opens through its embedded JPEG only, and some cameras store a small one. Checked with 12 real files (3 NEF, 3 ARW, 2 CR2, 2 RAF, 2 DNG); no phone DNG yet.
- The four looks in `recipes/` are drafts, judged only on color patches. The twelve in `recipes/film/` were judged on five outdoor photos and skin-color patches, not on real skin or a Fujifilm camera's output. They do not copy any film stock.
- An older copy of the app cannot read format 2 recipes.
- The adjustment strengths are first choices and have not been tuned on a range of camera photos.
- Above preview resolution, zoom enlarges the 2048 px preview; the status bar says so. Exports are unaffected.
- Only tested in Chrome on an M2. Safari and Firefox are untested.
- The 64 MP limit has not been tested at its edge.
- Partly transparent PNG pixels can shift by a rounding step, because the canvas encoder premultiplies.
- Exports carry no EXIF. JPEG exports from Chrome carry an sRGB profile.
- No licensed camera photos are in the repo yet. Tests use synthetic charts.
- Nothing here has been compared with the mobile app.

## Next

Tune looks on real photos (skin, foliage, sky, indoor, night). The mobile app will read the exported recipe JSON, so its renderer must be checked against this engine.
