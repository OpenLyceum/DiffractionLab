/**
 * HolographyModel.ts
 *
 * State of the Holography screen (side view, lengths in wavelengths): up to
 * three point objects, a reference beam at an angle, the laser's coherence
 * length, and whether the scene is being recorded or reconstructed.
 *
 * The film record is cheap (a few thousand samples) and is derived directly.
 * The reconstruction, a Huygens sum over every film sample for every point of
 * the map in front of the film, is spread over several animation frames by
 * {@link step}: each frame computes RECONSTRUCTION_ROWS_PER_FRAME depths and
 * bumps {@link reconstructionVersionProperty} so the view repaints. Any change
 * to the setup restarts it. {@link completeReconstruction} runs it to the end
 * at once (tests, focus readout).
 */

import {
  BooleanProperty,
  DerivedProperty,
  Multilink,
  NumberProperty,
  Property,
  StringUnionProperty,
  type TReadOnlyProperty,
  type UnknownMultilink,
} from "scenerystack/axon";
import { Range, roundSymmetric, Vector2Property } from "scenerystack/dot";
import type { TModel } from "scenerystack/joist";
import {
  type FilmRecord,
  type HologramObject,
  type HologramSetup,
  measureFocus,
  type ReconstructionSource,
  reconstructedIntensity,
  reconstructionSource,
  reconstructRow,
  recordHologram,
} from "../../common/model/hologram.js";
import {
  COHERENCE_LENGTH_RANGE,
  FILM_SAMPLES_PER_WAVELENGTH,
  FILM_WIDTH,
  HOLOGRAM_SETTINGS,
  HOLOGRAPHY_DEFAULT_OBJECTS,
  HOLOGRAPHY_OBJECT_COUNT_DEFAULT,
  HOLOGRAPHY_OBJECT_COUNT_RANGE,
  OBJECT_AMPLITUDE,
  OBJECT_DEPTH_RANGE,
  OBJECT_X_RANGE,
  PATH_MATCHED_DEPTH,
  RECONSTRUCTION_DEPTH_CELL,
  RECONSTRUCTION_DEPTH_RANGE,
  RECONSTRUCTION_ROWS_PER_FRAME,
  RECONSTRUCTION_X_CELL,
  RECONSTRUCTION_X_RANGE,
  REFERENCE_ANGLE_DEFAULT_DEG,
  REFERENCE_ANGLE_RANGE_DEG,
} from "../../DiffractionLabConstants.js";
import DiffractionLabNamespace from "../../DiffractionLabNamespace.js";

const HOLOGRAPHY_MODES = ["record", "reconstruct"] as const;
export type HolographyMode = (typeof HOLOGRAPHY_MODES)[number];

/** Removes the mean exposure: the undiffracted zero order. */
function withoutZeroOrder(film: FilmRecord): FilmRecord {
  let mean = 0;
  for (const value of film.exposure) {
    mean += value;
  }
  mean /= film.exposure.length;
  return { ...film, exposure: film.exposure.map((value) => value - mean) };
}

export class HolographyModel implements TModel {
  public readonly modeProperty = new StringUnionProperty<HolographyMode>("record", {
    validValues: HOLOGRAPHY_MODES,
  });

  /** Object positions: x along the film, y = depth in front of it (λ). */
  public readonly objectPositionProperties: readonly Vector2Property[];

  public readonly objectCountProperty = new NumberProperty(HOLOGRAPHY_OBJECT_COUNT_DEFAULT, {
    range: HOLOGRAPHY_OBJECT_COUNT_RANGE,
    numberType: "Integer",
  });

  public readonly referenceAngleProperty = new NumberProperty(REFERENCE_ANGLE_DEFAULT_DEG, {
    range: REFERENCE_ANGLE_RANGE_DEG,
  });

  /** Coherence length (λ). The top of the range behaves as an ideal laser: see {@link isIdealLaser}. */
  public readonly coherenceLengthProperty = new NumberProperty(COHERENCE_LENGTH_RANGE.max, {
    range: COHERENCE_LENGTH_RANGE,
  });

  public readonly halfFilmProperty = new BooleanProperty(false);
  public readonly blockZeroOrderProperty = new BooleanProperty(true);

  /** Allowed region for the objects. */
  public readonly objectBounds = { x: OBJECT_X_RANGE, depth: OBJECT_DEPTH_RANGE };

  public readonly setupProperty: TReadOnlyProperty<HologramSetup>;
  public readonly filmProperty: TReadOnlyProperty<FilmRecord>;

  /** Reconstruction grid: columns along x, rows along depth (row 0 nearest the film). */
  public readonly gridColumns: number;
  public readonly gridRows: number;

  /** |U|² of the reconstruction, row-major (rows = depth, columns = x). Zero beyond {@link computedRows}. */
  public readonly reconstruction: Float32Array;

  /** Incremented whenever more of the reconstruction is ready (or it restarts). */
  public readonly reconstructionVersionProperty = new NumberProperty(0);

  /** Fraction of the reconstruction computed so far, 0–1. */
  public readonly reconstructionProgressProperty = new NumberProperty(0);

  /**
   * Measured FWHM of object 1's image (λ), or "noImage" when too few fringes were
   * recorded to form one; null until the reconstruction is complete.
   */
  public readonly focusWidthProperty = new Property<number | "noImage" | null>(null);

  /**
   * Intensity of the brightest image this setup would form with an ideal laser: the
   * reference for the map's brightness, so that lost coherence looks dim.
   */
  private referencePeak = 0;

  private computedRows = 0;
  private source: ReconstructionSource | null = null;
  private readonly setupMultilink: UnknownMultilink;

  public constructor() {
    this.objectPositionProperties = HOLOGRAPHY_DEFAULT_OBJECTS.map((position) => new Vector2Property(position));

    this.setupProperty = DerivedProperty.deriveAny(
      [
        this.objectCountProperty,
        this.referenceAngleProperty,
        this.coherenceLengthProperty,
        ...this.objectPositionProperties,
      ],
      () => this.buildSetup(),
    );
    this.filmProperty = new DerivedProperty([this.setupProperty], (setup) => recordHologram(setup));

    this.gridColumns = roundSymmetric(RECONSTRUCTION_X_RANGE.getLength() / RECONSTRUCTION_X_CELL);
    this.gridRows = roundSymmetric(RECONSTRUCTION_DEPTH_RANGE.getLength() / RECONSTRUCTION_DEPTH_CELL);
    this.reconstruction = new Float32Array(this.gridColumns * this.gridRows);

    this.setupMultilink = Multilink.multilinkAny(
      [this.filmProperty, this.halfFilmProperty, this.blockZeroOrderProperty],
      () => this.restartReconstruction(),
    );
  }

  /** The objects in use, in model coordinates. */
  public get objects(): HologramObject[] {
    return this.objectPositionProperties
      .slice(0, this.objectCountProperty.value)
      .map((property) => ({ x: property.value.x, depth: property.value.y }));
  }

  /** Whether the light is perfectly coherent (the top of the coherence range). */
  public get isIdealLaser(): boolean {
    return this.coherenceLengthProperty.value >= COHERENCE_LENGTH_RANGE.max;
  }

  /** The part of the film that is lit in reconstruction, as a range of x (λ). */
  public get litFilmRange(): Range {
    return new Range(-FILM_WIDTH / 2, this.halfFilmProperty.value ? 0 : FILM_WIDTH / 2);
  }

  /** Brightness factor for drawing the reconstruction: 1 / {@link referencePeak}. */
  public get reconstructionGain(): number {
    return this.referencePeak > 0 ? 1 / this.referencePeak : 1;
  }

  private buildSetup(): HologramSetup {
    return {
      filmWidth: FILM_WIDTH,
      referenceAngle: (this.referenceAngleProperty.value * Math.PI) / 180,
      objects: this.objects,
      coherenceLength: this.isIdealLaser ? Number.POSITIVE_INFINITY : this.coherenceLengthProperty.value,
      pathMatchedDepth: PATH_MATCHED_DEPTH,
      objectAmplitude: OBJECT_AMPLITUDE,
      samplesPerWavelength: FILM_SAMPLES_PER_WAVELENGTH,
    };
  }

  /** x (λ) at the centre of grid column `column`. */
  public gridX(column: number): number {
    return RECONSTRUCTION_X_RANGE.min + (column + 0.5) * RECONSTRUCTION_X_CELL;
  }

  /** Depth (λ) at the centre of grid row `row`. */
  public gridDepth(row: number): number {
    return RECONSTRUCTION_DEPTH_RANGE.min + (row + 0.5) * RECONSTRUCTION_DEPTH_CELL;
  }

  /** The field behind `film` as reconstructed: without its mean exposure if the zero order is blocked. */
  private sourceFrom(film: FilmRecord, blockZeroOrder: boolean): ReconstructionSource {
    return reconstructionSource(
      blockZeroOrder ? withoutZeroOrder(film) : film,
      this.setupProperty.value,
      this.halfFilmProperty.value,
    );
  }

  private restartReconstruction(): void {
    this.computedRows = 0;
    this.source = null;
    this.reconstruction.fill(0);
    this.reconstructionProgressProperty.value = 0;
    this.focusWidthProperty.value = null;
    this.reconstructionVersionProperty.value++;
  }

  /** Starts a reconstruction: the field behind the film, and the brightness of its images with an ideal laser. */
  private startReconstruction(): ReconstructionSource {
    const film = this.filmProperty.value;
    const setup = this.setupProperty.value;
    const coherentFilm = recordHologram({ ...setup, coherenceLength: Number.POSITIVE_INFINITY });
    const coherentSource = this.sourceFrom(coherentFilm, true);
    this.referencePeak = 0;
    for (const object of setup.objects) {
      const peak = reconstructedIntensity(coherentSource, coherentFilm, object.x, object.depth);
      this.referencePeak = Math.max(this.referencePeak, peak);
    }
    return this.sourceFrom(film, this.blockZeroOrderProperty.value);
  }

  /** Fills one row of the map. Each cell keeps the brightest of the points sampled across it. */
  private reconstructGridRow(source: ReconstructionSource, film: FilmRecord, row: number): void {
    const perCell = roundSymmetric(RECONSTRUCTION_X_CELL / film.spacing);
    const points = new Float64Array(this.gridColumns * perCell);
    reconstructRow(source, film, RECONSTRUCTION_X_RANGE.min + film.spacing / 2, this.gridDepth(row), points);
    for (let column = 0; column < this.gridColumns; column++) {
      let brightest = 0;
      for (let i = 0; i < perCell; i++) {
        brightest = Math.max(brightest, points[column * perCell + i] ?? 0);
      }
      this.reconstruction[row * this.gridColumns + column] = brightest;
    }
  }

  /**
   * Width of object 1's image, or "noImage". Whether there is an image is judged with
   * the zero order removed, so that the undiffracted beam does not pass for one.
   */
  private measureFirstImage(source: ReconstructionSource): number | "noImage" | null {
    const film = this.filmProperty.value;
    const setup = this.setupProperty.value;
    const first = setup.objects[0];
    if (!first) {
      return null;
    }
    const image = measureFocus(this.sourceFrom(film, true), film, first);
    const coherentFilm = recordHologram({ ...setup, coherenceLength: Number.POSITIVE_INFINITY });
    const coherentImage = measureFocus(this.sourceFrom(coherentFilm, true), coherentFilm, first);
    const focus = measureFocus(source, film, first);
    if (
      !(image && coherentImage && focus) ||
      image.peak < HOLOGRAM_SETTINGS.MIN_IMAGE_FRACTION * coherentImage.peak ||
      image.peak < HOLOGRAM_SETTINGS.MIN_IMAGE_CONTRAST * image.mean
    ) {
      return "noImage";
    }
    return focus.width;
  }

  /** Computes up to `rows` more rows of the map. */
  private advanceReconstruction(rows: number): void {
    if (this.computedRows >= this.gridRows) {
      return;
    }
    this.source ??= this.startReconstruction();
    const end = Math.min(this.gridRows, this.computedRows + rows);
    for (let row = this.computedRows; row < end; row++) {
      this.reconstructGridRow(this.source, this.filmProperty.value, row);
    }
    this.computedRows = end;
    this.reconstructionProgressProperty.value = end / this.gridRows;
    if (end === this.gridRows) {
      this.focusWidthProperty.value = this.measureFirstImage(this.source);
    }
    this.reconstructionVersionProperty.value++;
  }

  /** Runs the reconstruction to completion now. */
  public completeReconstruction(): void {
    this.advanceReconstruction(Number.POSITIVE_INFINITY);
  }

  public reset(): void {
    this.modeProperty.reset();
    for (const property of this.objectPositionProperties) {
      property.reset();
    }
    this.objectCountProperty.reset();
    this.referenceAngleProperty.reset();
    this.coherenceLengthProperty.reset();
    this.halfFilmProperty.reset();
    this.blockZeroOrderProperty.reset();
  }

  /** Spreads the reconstruction over frames while in Reconstruct mode. */
  public step(_dt: number): void {
    if (this.modeProperty.value === "reconstruct") {
      this.advanceReconstruction(RECONSTRUCTION_ROWS_PER_FRAME);
    }
  }

  public dispose(): void {
    this.setupMultilink.dispose();
  }
}

DiffractionLabNamespace.register("HolographyModel", HolographyModel);
