/**
 * Tests for what the views show and say: colours of light, slider values, label
 * thinning, and the live screen summaries.
 */

import { Vector2 } from "scenerystack/dot";
import { describe, expect, it } from "vitest";
import { selectLabels } from "../src/common/view/chartUtils.js";
import { snapToRoundValue } from "../src/common/view/controls.js";
import { lightRgb } from "../src/common/view/lightColor.js";
import { missingOrdersText } from "../src/gratings/view/GratingsScreenSummaryContent.js";
import { objectPositionText } from "../src/holography/view/HolographyScreenSummaryContent.js";
import stringsEn from "../src/i18n/strings_en.json";
import stringsEs from "../src/i18n/strings_es.json";
import stringsFr from "../src/i18n/strings_fr.json";
import { verdictText } from "../src/resolving-power/view/ResolvingPowerScreenSummaryContent.js";

describe("lightRgb", () => {
  it("draws every wavelength from 640 to 750 nm red", () => {
    for (let nm = 640; nm <= 750; nm++) {
      const [r, g, b] = lightRgb(nm);
      expect(r).toBe(1);
      expect(g).toBeLessThan(0.1);
      expect(b).toBeLessThan(0.1);
    }
  });
});

describe("snapToRoundValue", () => {
  it("lets a 0.02-decade slider reach the round values", () => {
    const reached = new Set<number>();
    for (let step = 0; step <= 100; step++) {
      reached.add(snapToRoundValue(Number((10 ** (step * 0.02)).toPrecision(3))));
    }
    for (const value of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 25, 30, 50, 100]) {
      expect(reached).toContain(value);
    }
  });
  it("leaves other values alone", () => {
    expect(snapToRoundValue(4.79)).toBe(4.79);
    expect(snapToRoundValue(0.302)).toBe(0.3);
    expect(snapToRoundValue(9.95)).toBe(10);
  });
});

describe("selectLabels", () => {
  it("keeps the required labels and drops those that would overlap", () => {
    const at = (centre: number, required = false) => ({ left: centre - 3, right: centre + 3, required });
    expect(selectLabels([at(0, true), at(7), at(-7), at(14), at(21, true), at(-14)], 4)).toEqual([
      true,
      false,
      false,
      false,
      true,
      true,
    ]);
  });
});

describe("texts", () => {
  it("lists the first missing orders and says that there are more", () => {
    expect(missingOrdersText(100, 2, 0.633)).toBe("Missing orders: ±50, ±100, ±150");
    expect(missingOrdersText(100, 20, 0.633)).toBe("Missing orders: ±5, ±10, ±15, ±20, ±25, …");
    expect(missingOrdersText(10, 4.79, 0.633)).toBe("Missing orders: none");
    expect(missingOrdersText(3, 2, 0.633)).toBe("Missing orders: ±3");
    expect(missingOrdersText(1, 0.6, 0.7)).toBe("Missing orders: none");
  });

  it("names an order that does not exist instead of giving a verdict", () => {
    expect(verdictText("unavailable", 1)).toBe("Order 1 does not exist for this grating");
  });

  it("says on which side of the film's centre an object is", () => {
    expect(objectPositionText(1, new Vector2(-25, 160))).toContain("25 wavelengths below");
    expect(objectPositionText(2, new Vector2(30, 250))).toContain("30 wavelengths above");
  });

  it("writes every number in the strings with a decimal point, like the readouts", () => {
    for (const strings of [stringsEn, stringsFr, stringsEs]) {
      expect(JSON.stringify(strings)).not.toMatch(/\d,\d/);
    }
  });
});
