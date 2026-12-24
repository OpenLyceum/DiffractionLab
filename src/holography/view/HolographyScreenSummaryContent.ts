import { roundSymmetric, type Vector2 } from "scenerystack/dot";
import { HOLOGRAPHY_SCREEN_SUMMARY_CONTENT_SETTINGS } from "../../DiffractionLabConstants.js";
/**
 * HolographyScreenSummaryContent.ts
 *
 * Screen summary for the Holography screen, with a live description of the
 * mode, the setup, where each object is and (once reconstructed) the width of
 * object 1's image.
 */

import { DerivedProperty } from "scenerystack/axon";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { formatSignificant } from "../../common/view/chartUtils.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { HolographyModel } from "../model/HolographyModel.js";

/** Where an object is, in words: shared with the response to moving it. */
export function objectPositionText(number: number, position: Vector2): string {
  const a11y = StringManager.getInstance().getHolographyA11yStrings();
  // The film's x axis points up the screen.
  const x = roundSymmetric(position.x);
  const pattern = x >= 0 ? a11y.positionAbovePatternStringProperty : a11y.positionBelowPatternStringProperty;
  return StringUtils.fillIn(pattern.value, { number, offset: Math.abs(x), depth: roundSymmetric(position.y) });
}

/** The width of object 1's image, or that there is none; empty before it has been reconstructed. */
function describeFocus(width: number | "noImage" | null): string {
  const a11y = StringManager.getInstance().getHolographyA11yStrings();
  if (width === null) {
    return "";
  }
  if (width === "noImage") {
    return a11y.noImageStringProperty.value;
  }
  return StringUtils.fillIn(a11y.focusPatternStringProperty.value, {
    width: formatSignificant(width, HOLOGRAPHY_SCREEN_SUMMARY_CONTENT_SETTINGS.CURRENT_DETAILS_PROPERTY_DIGITS),
  });
}

export class HolographyScreenSummaryContent extends ScreenSummaryContent {
  public constructor(model: HolographyModel) {
    const a11y = StringManager.getInstance().getHolographyA11yStrings();
    const strings = StringManager.getInstance().getHolographyStrings();

    const currentDetailsProperty = DerivedProperty.deriveAny(
      [
        model.modeProperty,
        model.objectCountProperty,
        model.referenceAngleProperty,
        model.coherenceLengthProperty,
        model.focusWidthProperty,
        ...model.objectPositionProperties,
        a11y.currentDetailsPatternStringProperty,
        a11y.focusPatternStringProperty,
        a11y.noImageStringProperty,
        a11y.objectCountPatternStringProperty,
        a11y.oneObjectStringProperty,
        a11y.positionAbovePatternStringProperty,
        a11y.positionBelowPatternStringProperty,
        a11y.coherencePatternStringProperty,
        a11y.idealLaserStringProperty,
        strings.recordStringProperty,
        strings.reconstructStringProperty,
      ],
      () => {
        const count = model.objectCountProperty.value;
        const width = model.focusWidthProperty.value;
        const reconstructing = model.modeProperty.value === "reconstruct";
        return StringUtils.fillIn(a11y.currentDetailsPatternStringProperty.value, {
          mode: reconstructing ? strings.reconstructStringProperty.value : strings.recordStringProperty.value,
          objects:
            count === 1
              ? a11y.oneObjectStringProperty.value
              : StringUtils.fillIn(a11y.objectCountPatternStringProperty.value, { count }),
          angle: roundSymmetric(model.referenceAngleProperty.value),
          coherence: model.isIdealLaser
            ? a11y.idealLaserStringProperty.value
            : StringUtils.fillIn(a11y.coherencePatternStringProperty.value, {
                value: formatSignificant(
                  model.coherenceLengthProperty.value,
                  HOLOGRAPHY_SCREEN_SUMMARY_CONTENT_SETTINGS.CURRENT_DETAILS_PROPERTY_DIGITS,
                ),
              }),
          positions: model.objectPositionProperties
            .slice(0, count)
            .map((property, index) => objectPositionText(index + 1, property.value))
            .join(" "),
          focus: describeFocus(reconstructing ? width : null),
        });
      },
    );

    super({
      playAreaContent: a11y.screenSummary.playAreaStringProperty,
      controlAreaContent: a11y.screenSummary.controlAreaStringProperty,
      currentDetailsContent: currentDetailsProperty,
      interactionHintContent: a11y.screenSummary.interactionHintStringProperty,
    });
  }
}
