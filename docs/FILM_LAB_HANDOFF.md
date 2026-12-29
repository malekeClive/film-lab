# Film Lab — Product & Engineering Handoff

Version: 0.1 | Status: implementation brief | Target: local-first desktop web tool

## 1. Product context
Film Lab is an internal R&D tool for an Android-first, Expo/React Native film-inspired camera app. The camera app prioritizes a simple capture experience: choose a virtual camera, adjust exposure and white balance, capture, then render the selected look. Film Lab is where the developer creates and validates those looks. It is not a consumer photo editor or a replacement for the camera app.

Initial look concepts: Quiet 35 (muted, soft contrast), Sunday (warm, nostalgic), Vivid (rich color, crisp contrast). Names and recipes are provisional. No claim of matching any commercial film stock. The mobile target includes a physical Pixel 2 XL; the developer uses an Apple Silicon Mac with 8 GB RAM and limited storage.

## 2. MVP scope
- Import local JPEG and PNG images; honor EXIF orientation, handle unsupported files gracefully. Start with SDR sRGB inputs; explicitly reject or warn about unsupported profiles/HDR rather than silently misinterpreting them.
- Render real image adjustments interactively: exposure, temperature/tint, contrast, saturation, highlights/shadows, master tone curve. RGB curves and HSL mixer are the next priority after the basic engine works.
- Before/after split, reset, fit/zoom, histogram (identify whether original or processed), recipe selection and editing.
- Save/load versioned recipe JSON locally, import/export JSON, export processed JPEG/PNG.
- Test one recipe on multiple reference photos; initially sequential thumbnail rendering is sufficient.
- Export a 3D .cube LUT once the color-only pipeline is validated. Do not block basic MVP on LUT export.
- No backend, auth, subscriptions, telemetry, cloud storage, video, or RAW decoding in the initial release. Grain, halation, bloom and vignette are later effects, not fake sliders in MVP.

## 3. UX and visual design
Desktop-first, dark graphite (#141414), warm ivory text (#EEE8DB), restrained amber accent (#DFA65E). Compact, functional, photography-first. Use accessible contrast, visible keyboard focus and labeled controls.

Three-panel layout:
- Left (~240px): import button, local photo thumbnails, recipe library, new/duplicate recipe.
- Center (flex): large image preview, before/after split, zoom/fit, histogram, rendering/error status.
- Right (~320px): collapsible Basic, Tone Curve, Color Mixer, Color Grading and Film Effects sections. Only expose implemented controls; later sections may be clearly labeled Coming soon.
- Top toolbar: Film Lab, active recipe, undo/redo if implemented, save, export. Avoid permanent modal overlays. On smaller screens allow panels to collapse.

Interaction: sliders update preview immediately; reset individual values; before/after uses identical source and framing; changing photos retains active recipe; switching recipes warns about unsaved changes. Export must use the selected recipe and full source resolution where supported. Show explicit errors, not silent lower-resolution exports.

## 4. Suggested stack and constraints
Next.js + TypeScript, Tailwind CSS, Zustand for editor state, WebGL 2 + GLSL for rendering, IndexedDB for local images/recipes. Client-only editor; no server-side image upload. Use browser APIs for decoding and exporting, Web Workers only where beneficial and supported. Keep dependencies lean; no emulator or native SDK required for the web tool. Verify browser WebGL support and texture limits. Do not assume the existing mobile engine or its dependencies: inspect the camera repository if available.

Suggested structure (adapt to existing conventions):
```
app/
components/editor/
lib/engine/        # shaders, renderer, color transforms
lib/recipes/       # schema, validation, migration
lib/storage/       # IndexedDB
lib/export/        # image and LUT export
lib/testing/       # fixtures and reference comparisons
```

## 5. Rendering contract
A look is a deterministic, versioned recipe, not a collection of arbitrary CSS filters. Start with one documented pipeline, shared conceptually with mobile:
1. Decode and orient source; normalize to declared SDR sRGB input.
2. Convert sRGB encoded RGB to linear RGB using the standard piecewise transfer function.
3. Exposure: multiply linear RGB by 2^EV. Apply documented white balance/tint approximation; this is post-capture grading, not sensor-level white balance.
4. Convert to a documented grading domain; for MVP use sRGB-encoded RGB for tone curves and HSL, with explicit clipping policy. Apply contrast, highlights/shadows, master curve, optional RGB curves, HSL and tonal color grading in a fixed order. Define every formula, pivot, interpolation and range in ENGINE_SPEC.md. Do not imply these are physical film models.
5. Optional later spatial effects: bloom/halation, vignette, grain. Specify order, scale relative to output size, and deterministic seed for testing.
6. Clamp/gamut-map as documented, encode SDR sRGB output once, export.

Avoid double gamma conversion; account for browser color conversion and texture formats. Use floating-point intermediate targets where supported; if unavailable document precision and clipping limitations. Identity recipe must preserve the decoded source within stated quantization tolerance. A JPEG source already contains camera processing; clipped highlights cannot be recovered by sliders.

Preview and export must use the same transforms, not separate approximations. Preview may be downscaled (e.g. 1280px long edge), while export uses original dimensions within tested GPU/memory limits. Debounce expensive histogram/batch updates; release textures and object URLs. Handle WebGL context loss and oversized images explicitly. Do not silently fall back to CSS filters.

## 6. Recipe contract (proposed v1)
```json
{
  "schemaVersion": 1,
  "engineVersion": "0.1.0",
  "id": "quiet-35",
  "name": "Quiet 35",
  "description": "Soft contrast, muted color",
  "inputColorSpace": "srgb",
  "gradingDomain": "srgb-encoded",
  "exposureEV": 0,
  "temperature": 0,
  "tint": 0,
  "contrast": 0,
  "saturation": 0,
  "highlights": 0,
  "shadows": 0,
  "curves": {"master": [[0,0],[1,1]]},
  "effects": {"grain": 0, "halation": 0, "bloom": 0, "vignette": 0}
}
```
This is an identity starting recipe, not a calibrated Quiet 35 look. Exposure is in stops (suggested UI range -3 to +3); other basic adjustments normalized -1..1 with zero neutral; effects 0..1 with zero off. Define curve interpolation, valid ordered x coordinates and endpoint behavior. Validate finite numbers, ranges, versions and required fields; reject unsupported versions clearly. Do not accept arbitrary executable shader code from imported recipes. Reserve future fields for RGB curves, HSL bands and grading wheels; version changes when semantics change. Store source images separately from recipes.

## 7. LUT and mobile integration
- A .cube LUT represents pointwise RGB transforms only. It cannot encode spatial effects, adaptive local adjustments or sensor capture settings.
- When implemented, bake the color-only pipeline over a documented input domain (e.g. encoded sRGB 0..1, 33^3 samples), specify sample ordering, interpolation and output domain. Verify exported LUT against direct rendering using color patches and real photos. Exclude spatial effects; export a manifest/recipe alongside LUT.
- Choose one mobile execution strategy: direct recipe evaluation OR baked LUT plus explicitly excluded operations. Never apply baked color transforms twice. Capture EV/WB adjustments are distinct from recipe grading; define where each occurs.
- Mobile parity is a validation task, not an assumption. Use the same decoded input fixture, recipe version, color domain and operation order on web and Android; compare pixel values and visual results. Mobile engine (Skia/native module or other) is subject to actual compatibility testing. No need to modify the mobile app in this web MVP.
- Production sample gallery images must be actual outputs of the approved recipe, with rights to use the source photos.

## 8. Implementation sequence
Phase A: scaffold UI, local import, orientation, identity WebGL renderer, preview split and image export. Verify identity and export before adding effects.
Phase B: basic adjustments, tone curve editor, histogram, reset, documented math and tests.
Phase C: recipe library, IndexedDB, JSON import/export, batch thumbnail testing, three provisional looks.
Phase D: RGB curves, HSL, grading wheels and validated LUT export.
Phase E (later): spatial effects, RAW/profile support, mobile parity and performance optimization.

## 9. Acceptance criteria
- Real local photo can be imported and rendered; no network upload or account needed.
- Neutral settings preserve source appearance; exposure +/-1 EV behaves correctly on unclipped linear test patches; grayscale stays neutral for neutral settings.
- Each exposed slider visibly changes the real image and reset restores identity; curve points are editable and validated.
- Before/after uses the same image and crop. Preview remains responsive on the developer's Mac; measure performance rather than promise FPS.
- Recipe save/load survives reload; export/import round-trip preserves parameters and rendering. Malformed JSON and unsupported images show actionable errors.
- Full-resolution export retains intended dimensions and orientation or explicitly reports a limitation; exported pixels match preview transform within documented tolerances.
- Batch applies the same recipe to each source, without overwriting originals. Repeated imports and recipe changes do not leak GPU resources excessively.
- Include tests for transfer functions, neutral recipe, clipping, curve interpolation, recipe validation and export parity. Use synthetic color ramps/patches and licensed real photos. Report measured results and known limitations.

## 10. Agent operating instructions
Read this brief and inspect any existing repository before coding. If greenfield, scaffold a minimal Next.js TypeScript project. First propose a short implementation plan and identify unresolved decisions; then implement Phase A before expanding scope. Prefer functional rendering over decorative mockups. Do not add nonfunctional controls or claim mobile compatibility without tests. Keep a README with setup/run commands, ENGINE_SPEC.md with formulas and color domains, and STATUS.md with completed work, test results, blockers and next steps. Keep commits small and avoid destructive changes. Use original or properly licensed sample images. Do not modify the existing camera app unless explicitly requested.

Open decisions: exact grading algorithms, browser support matrix, final recipe schema, final look calibration, LUT interpolation and mobile engine integration. Proposed defaults above are starting points; document any changes and why.
