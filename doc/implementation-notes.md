# Diffraction Lab — Implementation Notes

Architecture and decisions, for maintainers. The physics is in [model.md](./model.md).

## Architecture

```
src/
  DiffractionLabColors.ts, DiffractionLabConstants.ts, DiffractionLabNamespace.ts
  common/
    model/        fraunhofer.ts, phasorChain.ts, airy.ts, hologram.ts  (pure physics + series/image sampling, no axon)
    view/         ChartFrameNode, chartUtils, controls, IntensityImageNode, lightColor, spectralColor
    DiffractionLabScreenIcons.ts, DiffractionLabPanel.ts, *Options.ts, TimeModel.ts
  gratings/            GratingsModel (+ TimeModel for the sweep), GratingsScreenView, PhasorDiagramNode
  resolving-power/     ResolvingPowerModel (LINE_PAIRS presets), ResolvingPowerScreenView
  circular-aperture/   CircularApertureModel (APERTURE_PRESETS), CircularApertureScreenView, formatDiameter
  holography/          HolographyModel (incremental reconstruction), HolographyScreenView
  preferences/         DiffractionLabPreferencesModel, DiffractionLabPreferencesNode, diffractionLabQueryParameters
                       (Show equations: default on; supports ?showEquations, ?showEquations=true, ?showEquations=false)
```

Each screen model holds Properties and derived quantities only; every equation and plot/image
sampling helper is a pure function in `common/model/` (`sampleGratingIntensity`,
`resolvingPowerOrderMarks`, and `sampleResolvingPowerProfiles` in `fraunhofer.ts`;
`sampleTwoSourceImage` and `sampleTwoSourceCrossSection` in `airy.ts`; `sampleFilmStripReversed`
and `sampleFilmCloseUp` in `hologram.ts`), so ScreenViews only map plot-ready samples to Scenery.
Layout, sampling, and numeric settings are centralized in `src/DiffractionLabConstants.ts`. One
`DiffractionLabPreferencesModel` instance is created in `src/main.ts` and passed explicitly into
each screen and view. The tests exercise the pure functions directly against the book's worked
examples (`tests/fraunhofer.test.ts`, `tests/airy.test.ts`, `tests/hologram.test.ts`) and the models
through their Properties (`tests/models.test.ts`).

## Key design decisions

### One CPU image node for every intensity picture

`IntensityImageNode` is a `CanvasNode` that takes a `Float32Array` of linear intensities, a colour
and a gain (plus an optional display exponent). It writes an `ImageData` at sample resolution, puts it
on an offscreen canvas and draws that scaled up with `drawImage`. It is the same pattern as
InterferometryLab's `FringePatternNode`, generalized: the Gratings screen strip (800 × 1), the Airy
image (161²), the film (480 × 1), the film close-up and the reconstruction map (280 columns × 400
rows) all use it.
Colours come from `spectralColor.ts` (copied from InterferometryLab: CIE colour-matching fits, so the
colour of a wavelength is physical) via `lightColor.ts`, which normalizes each colour to its brightest
channel. The Gaussian fits turn green in the far red, so the hue is held constant beyond 680 nm. Pixel colours are therefore computed, not themed (AGENTS.md *Design decisions*).

### Charts

`ChartFrameNode` and `chartUtils.ts` are copied from StellarWobble (originally RelativisticDynamics):
a bamboo frame whose ranges can change after construction. Curves are `LinePlot`s rebuilt in a
`Multilink` over the inputs. The Gratings chart samples 1600 even points plus nine across every
principal maximum, its centre included, so peaks reach the envelope at any N and d. Each strip column
holds the brightest intensity inside it; orders closer than four columns are drawn as a filled band.
The Resolving Power chart samples 600 even points over a window of max(3 separations, 4 line widths
each way), clamped to ±90°, plus 81 around each line, so both peaks are drawn at full height at any N. The Circular Aperture
chart adds 60 extra samples around each source, so a sharp Airy peak inside a wide field is never
missed.

### The Airy image never loses a source

When the sources are many Rayleigh angles apart, each Airy disk can be smaller than a pixel. Each
pixel shows the PSF evaluated half a pixel diagonal closer to the source, i.e. the brightest point
inside the pixel, so a source always lights at least one pixel. Once the disk spans several pixels
the shift is negligible.

### Holography reconstruction is spread over frames

The map has cells of 0.5 λ along x and 1 λ in depth, and each cell keeps the brighter of two points
0.25 λ apart, because a focus can be only 0.65 λ wide. That is a Huygens sum over 480 film samples for
224 000 points. Points and film samples share one spacing, so `reconstructRow` computes each
propagation factor once per depth and the rest is multiply-add. `HolographyModel.step` computes 14
depths per frame while in Reconstruct mode and bumps `reconstructionVersionProperty`; the view re-transposes and repaints the
map, and a progress readout shows until it is done. Any
change of setup (objects, angle, coherence, cut, zero order) restarts it. Recording is cheap and is a
`DerivedProperty` of the setup. While reconstructing, the objects and recording controls are
disabled: moving an object after the film is made would describe a hologram that does not exist.

Full brightness on the map is the brightest image an ideal laser would give with the same film, so
images fade as the coherence is lost. `focusWidthProperty` is `"noImage"` when object 1's peak (zero
order removed) is below 5 % of its fully coherent value or does not stand out from its surroundings.

The model maps (x along the film, depth) to the view by a reflection that swaps axes. `ModelViewTransform2`
asserts that its matrix is axis-aligned, so the view uses a plain `Transform3`, which `DragListener`
and `KeyboardDragListener` accept as `transform`.

### Slit width never exceeds the spacing

The width control's slider has an `enabledRangeProperty` that follows d (in log₁₀ units, because the
slider drives a log proxy). The model clamps a only when d shrinks, inside d's listener. An earlier
version also clamped a inside its own listener; the keyboard fuzz caught that as an axon reentry.

### Logarithmic sliders

`createNumberControl({ logarithmic: true })` drives a log₁₀ proxy Property kept in step both ways,
rounding to the readout's significant figures, and to integers with `integer: true` (illuminated
lines N is an integer Property). With `snapToRoundValues: true` (d and a) the slider settles on round
values, so that d = 2a or d = 3a can be set exactly. Adapted from StellarWobble.

### Radio buttons with a derived enabled state

A `RectangularRadioButton` must own its `enabledProperty`, so `createRadioButtons` links a derived
Property to `getButtonForValue(value).enabled` instead (orders that do not exist; object count while
reconstructing).

## Accessibility

Each screen has a live `*ScreenSummaryContent` and a `*KeyboardHelpContent`. Clicking or dragging
across the Gratings plot moves the cursor by pointer only; the keyboard path is the focusable
cursor's `KeyboardDragListener` (`keyboardDragDirection: "leftRight"`: Left/Right or A/D, Shift for
fine steps). `GratingsKeyboardHelpContent.ts` therefore uses a one-dimensional cursor section, not
the stock 2D draggable-items section, which Holography keeps for its point objects. Numbers in
descriptions go through `toPlainText`.

## Testing

- `npm test`: physics against the book in `tests/fraunhofer.test.ts`, `tests/airy.test.ts` and
  `tests/hologram.test.ts` (missing orders and the nine fringes for d = 5a; the 5000 lines/cm
  angles, m_max and grazing order; 982 lines for sodium; J₁ zeros and table values; the 1.75 %
  first ring and 26.5 % dip; Hubble's and the eye's θ_R; hologram fringe contrast, coherence
  wash-out, focus at the object and a wider focus from half the film); the screen models through
  their Properties (`tests/models.test.ts`, using `completeReconstruction()` for Holography);
  `tests/TimeModel.test.ts`; and `tests/memory-leak.test.ts` (`TimeModel`, `HolographyModel`).
- `npm run test:fuzz`: pointer and keyboard fuzz with assertions on (`tests/fuzz/fuzz.spec.ts`).
  The keyboard fuzz is what caught the slit-width reentry described above.
- `npm run test:soak`: headless and browser memory soaks.
