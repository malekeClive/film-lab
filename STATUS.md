# Status

Updated 2026-12-29.

## Phases

- [x] **A**: UI shell, import, orientation, identity renderer, split, zoom, export
- [x] **B**: basic adjustments, tone curve, histogram, reset
- [x] **C**: recipe library, IndexedDB, JSON import/export, batch thumbnails, three looks
- [ ] **D**: RGB curves, HSL, grading wheels, LUT export
- [ ] **E**: spatial effects, more profiles, mobile parity

## Test results

108 automated tests pass: 67 in Node, 41 in Chrome. They cover:

- **Phase A:** transfer functions, exact neutral rendering, all 8 EXIF orientations, profile detection, P3 conversion, tile seams, GPU object cleanup, context loss and rejected files.
- **Phase B:** ±1 EV on linear patches, gray staying neutral, tone order, highlight recovery, curve interpolation and validation, GPU vs CPU at both ends of every slider, graded export vs preview, and the histogram.
- **Phase C:** recipe validation (16 kinds of bad data, broken and oversized files), exact JSON round trip in values and pixels, recipes and photos surviving a database reopen, photos stored byte for byte.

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
- The adjustment strengths are first choices and have not been tuned on a range of camera photos.
- Above preview resolution, zoom enlarges the 2048 px preview; the status bar says so. Exports are unaffected.
- Only tested in Chrome on an M2. Safari and Firefox are untested.
- The 64 MP limit has not been tested at its edge.
- Partly transparent PNG pixels can shift by a rounding step, because the canvas encoder premultiplies.
- Exports carry no EXIF or color profile. Untagged files are conventionally read as sRGB.
- No licensed camera photos are in the repo yet. Tests use synthetic charts.
- Nothing here has been compared with the mobile app.

## Next: Phase D

RGB curves, HSL mixer, color grading wheels and `.cube` LUT export checked against direct rendering. These add recipe fields, so the schema version will change and v1 recipes will need a migration.
