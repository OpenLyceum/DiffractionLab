/**
 * Tests for the N-slit Fraunhofer physics, checked against the worked examples
 * of Modern Physics ch. 5 (Diffraction of Light).
 */
import { describe, expect, it } from "vitest";
import {
  angularDispersion,
  arrayFactor,
  envelopeIntensity,
  fringesInCentralEnvelope,
  gratingIntensity,
  linesToResolve,
  maxOrder,
  maxUsableOrder,
  missingOrders,
  orderSinTheta,
  resolvingPower,
  sampleGratingIntensity,
  sampleResolvingPowerProfiles,
} from "../src/common/model/fraunhofer.js";
import { phasorChain, resultantLength } from "../src/common/model/phasorChain.js";

const LAMBDA = 0.633; // µm

describe("gratingIntensity", () => {
  it("is 1 straight ahead", () => {
    expect(gratingIntensity(0, 7, 10, 2, LAMBDA)).toBeCloseTo(1, 12);
  });

  it("reduces to the single-slit pattern for N = 1", () => {
    for (const s of [0.01, 0.1, 0.27, 0.5]) {
      expect(gratingIntensity(s, 1, 10, 2, LAMBDA)).toBeCloseTo(envelopeIntensity(s, 2, LAMBDA), 12);
    }
  });

  it("reaches the envelope at every principal maximum", () => {
    for (let m = 1; m <= 3; m++) {
      const s = orderSinTheta(m, 10, LAMBDA);
      expect(gratingIntensity(s, 6, 10, 2, LAMBDA)).toBeCloseTo(envelopeIntensity(s, 2, LAMBDA), 9);
    }
  });

  it("vanishes where the phasor chain closes, φ = 2π/N", () => {
    const n = 6;
    const s = LAMBDA / (n * 10);
    expect(gratingIntensity(s, n, 10, 2, LAMBDA)).toBeLessThan(1e-20);
  });

  it("follows the array factor's limit through φ = 2πm", () => {
    expect(Math.abs(arrayFactor(2 * Math.PI, 5))).toBeCloseTo(1, 12);
    expect(Math.abs(arrayFactor(2 * Math.PI + 1e-12, 5))).toBeCloseTo(1, 6);
  });
});

describe("phasor chain", () => {
  it("has a resultant whose square is the intensity", () => {
    for (const s of [0, 0.013, 0.04, 0.2, 0.37]) {
      const chain = phasorChain(s, 8, 10, 2, LAMBDA);
      expect(chain.points).toHaveLength(9);
      expect(resultantLength(chain) ** 2).toBeCloseTo(gratingIntensity(s, 8, 10, 2, LAMBDA), 12);
    }
  });
});

describe("double slit worked example (l.277): a = 0.0200 mm, d = 0.100 mm", () => {
  const a = 20;
  const d = 100;
  it("misses orders ±5, ±10, ±15", () => {
    expect(missingOrders(d, a, 16)).toEqual([5, 10, 15]);
  });
  it("puts nine bright fringes inside the central envelope", () => {
    expect(fringesInCentralEnvelope(d, a)).toBe(9);
  });
  it("misses only multiples of 5 when d/a = 5/2", () => {
    expect(missingOrders(5, 2, 11)).toEqual([5, 10]);
  });
  it("finds every missing order, however high", () => {
    expect(missingOrders(100, 2, maxOrder(100, LAMBDA))).toEqual([50, 100, 150]);
  });
  it("tolerates a ratio d/a that is not quite an integer", () => {
    expect(missingOrders(10, 5.01, 6)).toEqual([2, 4, 6]);
    expect(fringesInCentralEnvelope(10, 5.01)).toBe(3);
    expect(fringesInCentralEnvelope(10, 4.99)).toBe(3);
    expect(missingOrders(10, 4.79, 6)).toEqual([]);
  });
});

describe("grating spectrum worked example (l.354): 5000 lines/cm", () => {
  const d = 2; // µm
  it("puts first order of 500 nm at 14.5°", () => {
    expect((Math.asin(orderSinTheta(1, d, 0.5)) * 180) / Math.PI).toBeCloseTo(14.48, 2);
  });
  it("allows m = 4 mathematically but only m = 3 in practice", () => {
    expect(maxOrder(d, 0.5)).toBe(4);
    expect(maxUsableOrder(d, 0.5)).toBe(3);
    expect(maxUsableOrder(d, 0.486)).toBe(4);
  });
  it("separates 486 nm and 656 nm by 5.08° in first order", () => {
    const theta = (lambda: number) => (Math.asin(orderSinTheta(1, d, lambda)) * 180) / Math.PI;
    expect(theta(0.656) - theta(0.486)).toBeCloseTo(5.08, 1);
  });
  it("has a dispersion m/(d cos θ)", () => {
    expect(angularDispersion(1, d, 0)).toBeCloseTo(0.5, 12);
  });
});

describe("resolving power (l.315, l.336)", () => {
  it("is R = mN", () => {
    expect(resolvingPower(2, 1500)).toBe(3000);
  });
  it("needs 982 lines for the sodium doublet in first order", () => {
    expect(linesToResolve(589.0, 0.6, 1)).toBe(982);
    expect(linesToResolve(589.0, 0.6, 2)).toBe(491);
  });
});

describe("sampled grating pattern", () => {
  const A = 2; // µm
  const COLUMNS = 800;
  const HALF_RANGE = (2.5 * LAMBDA) / A;

  it.each([
    [4, 10],
    [40, 10],
    [4, 100],
    [40, 100],
  ])("draws every peak at its true height for N = %i, d = %i µm", (n, d) => {
    const strip = new Float32Array(COLUMNS);
    const { intensity } = sampleGratingIntensity(-HALF_RANGE, HALF_RANGE, 1600, COLUMNS, n, d, A, LAMBDA, 1, strip);
    const halfWidth = LAMBDA / (n * d);
    for (let m = 0; orderSinTheta(m, d, LAMBDA) < HALF_RANGE; m++) {
      const s = orderSinTheta(m, d, LAMBDA);
      const envelope = envelopeIntensity(s, A, LAMBDA);
      if (envelope < 0.02) {
        continue;
      }
      const drawn = Math.max(...intensity.filter((p) => Math.abs(p.x - s) < halfWidth).map((p) => p.y));
      expect(drawn / envelope).toBeGreaterThan(0.999);
      expect(drawn / envelope).toBeLessThan(1.1);
      const column = Math.min(COLUMNS - 1, Math.floor(((s + HALF_RANGE) / (2 * HALF_RANGE)) * COLUMNS));
      expect((strip[column] ?? 0) / envelope).toBeGreaterThan(0.999);
    }
  });

  it("returns samples in order across the axis", () => {
    const { intensity } = sampleGratingIntensity(-1, 1, 50, 10, 5, 3, 1, LAMBDA, 1, new Float32Array(10));
    expect(intensity[0]?.x).toBe(-1);
    expect(intensity.at(-1)?.x).toBe(1);
    expect(intensity.every((p, i) => i === 0 || p.x >= (intensity[i - 1]?.x ?? 0))).toBe(true);
  });
});

describe("sampled line profiles", () => {
  const sample = (lambda: number, delta: number, ruling: number, order: number, n: number) =>
    sampleResolvingPowerProfiles(order, n, 1e6 / ruling, lambda, lambda + delta, 600, 81, 4, 3, 4, 1);

  it.each([
    [589, 5, 600, 2, 10000],
    [577, 2.1, 300, 3, 10000],
    [400, 5, 100, 4, 10000],
    [589, 0.6, 600, 1, 300],
  ])("draws both peaks at full height for λ = %d, Δλ = %d, %i lines/mm, m = %i, N = %i", (...setup) => {
    const { first, second } = sample(...setup);
    expect(Math.max(...first.map((p) => p.y))).toBeCloseTo(1, 3);
    expect(Math.max(...second.map((p) => p.y))).toBeCloseTo(1, 3);
  });

  it("keeps the window inside ±90°", () => {
    const { centreRadians, minOffsetRadians, maxOffsetRadians, first } = sample(589, 0.6, 1690, 1, 10);
    expect(centreRadians + minOffsetRadians).toBeGreaterThanOrEqual(-Math.PI / 2 - 1e-12);
    expect(centreRadians + maxOffsetRadians).toBeLessThanOrEqual(Math.PI / 2 + 1e-12);
    expect(first[0]?.x).toBeCloseTo(minOffsetRadians, 12);
    expect(first.at(-1)?.x).toBeCloseTo(maxOffsetRadians, 12);
  });
});
