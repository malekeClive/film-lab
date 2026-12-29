# Decisions

2026-12-29, Phase A.

1. **Vite instead of Next.js.** Requested by the project owner. The app is client-only, so nothing is lost.
2. **One 32-bit shader pass, no float render target.** The brief suggests float intermediates. Point operations need no intermediate, and skipping it saves memory and an extension. Revisit when spatial effects need several passes.
3. **Transfer functions in the shader, not `SRGB8_ALPHA8`.** Hardware conversion precision varies. Explicit formulas can be tested and ported to mobile.
4. **Warn on wide-gamut photos, reject HDR.** Phones often write Display P3, so rejecting it would block real use. The conversion is checked against matrix math.
5. **2048 px preview instead of the example 1280 px.** 1280 px looks soft on a Retina display at normal panel sizes.
6. **64 MP limit.** A decoded photo and the export canvas each need 4 bytes per pixel, about 512 MB together at 64 MP. This is a budget for an 8 GB Mac, not a tested maximum.
7. **Full-size bitmaps are not kept.** Export decodes the file again. This costs a little time and keeps memory low.
8. **Canvas encoders for PNG and JPEG.** Exact for opaque images and no extra dependency.
9. **No metadata in exports.** The canvas writes none, so location data is not leaked.
10. **GPU tests run in real Chrome.** A mocked WebGL would prove nothing about pixels.

Phase B, same date.

11. **Highlights and shadows run before contrast.** The brief lists contrast first. Contrast needs 0..1 input, which would clip over-range tones before highlights could recover them.
12. **Clip once, after highlights.** Exposure and white balance may exceed 1 until then.
13. **Highlights and shadows scale all channels together.** This keeps hue. Contrast and the curve work per channel, as film-style curves usually do.
14. **Direct curve evaluation instead of a lookup texture.** No interpolation error to document or match on mobile.
15. **CPU reference in the repo.** It makes the formulas testable and gives the mobile port something to compare with.
16. **Histogram over the preview, with a toggle.** The brief puts it in the center panel.

Phase C, same date.

17. **The three looks are ordinary recipes.** They are written once, when the database is created, so they can be edited, renamed and deleted.
18. **Unknown recipe fields are rejected.** Stricter than usual for JSON, but silent loss would break the promise that a recipe always renders the same.
19. **Imports never overwrite.** An identical recipe is skipped. A changed one with the same id gets a new id and name.
20. **Photos are copied into IndexedDB.** A browser cannot reliably reopen a file by path. The cost is disk space equal to the originals plus a small PNG.
21. **The contact sheet uses stored 512 px thumbnails.** Decoding every full-size photo on each change would be too slow. Rendering is sequential, as the brief suggests.
22. **No storage library.** Plain IndexedDB needs about 80 lines here.

Phase D, same date.

23. **Recipe format 2, with format 1 upgraded on reading.** The new fields are required, so a file always states the full look. Pixels of five format 1 recipes were compared before and after: identical.
24. **The mixer runs before contrast and curves.** It then selects the photo's own colors, not casts added by the look.
25. **No separate black and white mixer.** The color mixer runs before saturation, so its luminance values do that job at saturation -100.
26. **Mixer and grading reduce chroma instead of clipping channels.** Clipping shifts hue. Older steps still clip, because changing them would change existing recipes.
27. **Grading balance affects color only.** Applied to luminance it could reverse tones near black.

28. **No `.cube` export.** Requested by the project owner. Film Lab is an internal tool, and the mobile app will build its looks from the exported recipe JSON.
29. **Draft looks join existing libraries through a database upgrade.** Each batch is added once. A recipe with the same id is kept, and deleted looks stay deleted.
30. **Camera RAW through the embedded JPEG only.** The mobile input is expected to be processed JPEG, so looks should be tuned on camera-processed photos. Developing sensor data would need a decoder, a base look and a higher-precision input path.
31. **Only the embedded JPEG is stored.** RAW files are often 25 to 80 MB each. The cost: if real RAW development comes later, those photos must be imported again.
32. **Retired looks are removed only when untouched.** The first seven looks left the default set at the owner's request. Their files stay in `recipes/archive/`, which is how the app recognizes an unedited copy.

Open: how the mobile app evaluates recipes; browser support matrix; final look calibration; mobile integration.
