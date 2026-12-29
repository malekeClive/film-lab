# Film Lab

A local, desktop web tool for building and checking the photo looks used by the camera app. Rendering runs on the GPU with WebGL 2. Photos never leave the computer.

**Current state: Phase C.** You can import photos, build looks with sliders and a tone curve, save them as recipes, check one look across all photos, and export photos at full resolution. See [STATUS.md](STATUS.md).

## Run

Needs Node 24, pnpm and Google Chrome (the GPU tests use the installed Chrome).

```sh
pnpm install
pnpm dev         # http://localhost:5173
pnpm test        # everything
pnpm test:unit   # parsers and math, in Node
pnpm test:gpu    # renderer, decoding and export, in headless Chrome
pnpm build       # type check and production build
```

## Use

- Import with the button, or drop JPEG/PNG files on the window.
- Drag the split line, or focus it and use the arrow keys (Shift for larger steps, Home/End for the ends).
- **Recipes:** pick one from the list, or press New. Save with the button or ⌘S. Duplicate copies what is on screen, unsaved changes included.
- **All photos** in the status bar shows every photo with the current recipe.
- Recipes import and export as JSON. You can also drop `.json` files on the window. An import never overwrites an existing recipe.
- Click the tone curve to add a point, drag to move it, double-click to remove it. Arrow keys and Delete work too.
- Scroll or pinch to zoom, drag to pan.

## Your data

Recipes and copies of imported photos live in this browser's storage for this address (`localhost:5173`). Clearing site data deletes them, and another browser or port starts empty. Export recipes you care about as JSON.

## Layout

```
src/lib/image/      file inspection (EXIF, ICC, PNG chunks) and decoding
src/lib/engine/     shaders, renderer, curve, histogram, framing math, CPU reference
src/lib/export/     full-resolution tiled export
src/lib/recipes/    recipe contract, validation, starter looks
src/lib/storage/    IndexedDB
src/lib/testing/    synthetic fixtures (tests only)
src/state/          Zustand store, and the controller that owns bitmaps and the GPU
src/components/     editor panels; ui/ holds shadcn components
```

`src/lib` does not depend on React or the store.

## Documents

- [ENGINE_SPEC.md](ENGINE_SPEC.md): formulas, color domains, tolerances
- [STATUS.md](STATUS.md): progress, measurements, limitations, next steps
- [docs/DECISIONS.md](docs/DECISIONS.md): technical decisions and reasons
- [docs/FILM_LAB_HANDOFF.md](docs/FILM_LAB_HANDOFF.md): the product brief
