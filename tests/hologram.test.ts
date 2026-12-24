/**
 * Tests for the side-view holography model.
 */
import { describe, expect, it } from "vitest";
import {
  coherenceFactor,
  expectedFocusWidth,
  type HologramSetup,
  measureFocus,
  reconstructedIntensity,
  reconstructionSource,
  reconstructRow,
  recordHologram,
} from "../src/common/model/hologram.js";

const SETUP: HologramSetup = {
  filmWidth: 120,
  referenceAngle: (25 * Math.PI) / 180,
  objects: [{ x: -10, depth: 200 }],
  coherenceLength: Number.POSITIVE_INFINITY,
  pathMatchedDepth: 200,
  objectAmplitude: 0.3,
  samplesPerWavelength: 4,
};

/** Contrast (max − min)/(max + min) of the recorded fringes. */
function fringeContrast(exposure: Float64Array): number {
  let max = Number.NEGATIVE_INFINITY;
  let min = Number.POSITIVE_INFINITY;
  for (const value of exposure) {
    max = Math.max(max, value);
    min = Math.min(min, value);
  }
  return (max - min) / (max + min);
}

describe("recording", () => {
  it("records fringes of the expected contrast", () => {
    // Two-beam contrast 2A/(1 + A²) with A up to 0.3 at the foot of the object.
    const film = recordHologram(SETUP);
    expect(fringeContrast(film.exposure)).toBeCloseTo((2 * 0.3) / (1 + 0.09), 2);
  });

  it("loses the fringes when the coherence length is much shorter than the path difference", () => {
    const film = recordHologram({ ...SETUP, objects: [{ x: -10, depth: 400 }], coherenceLength: 20 });
    expect(fringeContrast(film.exposure)).toBeLessThan(0.01);
  });

  it("uses a Gaussian visibility", () => {
    expect(coherenceFactor(0, 10)).toBe(1);
    expect(coherenceFactor(10, 10)).toBeCloseTo(Math.exp(-1), 12);
    expect(coherenceFactor(1e6, Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe("reconstruction", () => {
  const film = recordHologram(SETUP);
  const source = reconstructionSource(film, SETUP, false);

  it("focuses at the object position", () => {
    const atObject = reconstructedIntensity(source, film, -10, 200);
    for (const offset of [-15, -8, 8, 15]) {
      expect(reconstructedIntensity(source, film, -10 + offset, 200)).toBeLessThan(atObject / 3);
    }
  });

  it("widens the focus when the film is cut in half", () => {
    const object = SETUP.objects[0] ?? { x: 0, depth: 200 };
    const whole = measureFocus(source, film, object)?.width ?? Number.NaN;
    const half = measureFocus(reconstructionSource(film, SETUP, true), film, object)?.width ?? Number.NaN;
    expect(half).toBeGreaterThan(1.6 * whole);
  });

  it("gives the same intensities row by row as point by point", () => {
    const row = new Float64Array(300);
    const firstX = -30 + film.spacing / 2;
    reconstructRow(source, film, firstX, 200, row);
    for (const i of [0, 80, 81, 150, 299]) {
      const direct = reconstructedIntensity(source, film, firstX + i * film.spacing, 200);
      expect(row[i]).toBeCloseTo(direct, 9);
    }
  });

  it("matches the aperture estimate, also for an object off to the side", () => {
    for (const { x, depth, halfFilm } of [
      { x: 0, depth: 70, halfFilm: false },
      { x: -25, depth: 160, halfFilm: false },
      { x: 80, depth: 100, halfFilm: true },
    ]) {
      const object = { x, depth };
      const setup = { ...SETUP, objects: [object] };
      const record = recordHologram(setup);
      const mean = record.exposure.reduce((total, value) => total + value, 0) / record.exposure.length;
      const blocked = { ...record, exposure: record.exposure.map((value) => value - mean) };
      const measured = measureFocus(reconstructionSource(blocked, setup, halfFilm), blocked, object)?.width;
      const expected = expectedFocusWidth(-60, halfFilm ? 0 : 60, object);
      expect((measured ?? 0) / expected).toBeGreaterThan(0.8);
      expect((measured ?? 0) / expected).toBeLessThan(1.25);
    }
    // Facing the middle of the film: 0.886 λ/(2 sin α).
    expect(expectedFocusWidth(-60, 60, { x: 0, depth: 80 })).toBeCloseTo(0.886 / (2 * 0.6), 9);
  });
});
