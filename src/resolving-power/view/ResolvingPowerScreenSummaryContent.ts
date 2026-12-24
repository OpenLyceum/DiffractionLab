import { roundSymmetric } from "scenerystack/dot";
import { RESOLVING_POWER_SCREEN_SUMMARY_CONTENT_SETTINGS } from "../../DiffractionLabConstants.js";
/**
 * ResolvingPowerScreenSummaryContent.ts
 *
 * Screen summary for the Resolving Power screen, with a live description of
 * the line pair, the grating and the verdict.
 */

import { DerivedProperty } from "scenerystack/axon";
import { StringUtils } from "scenerystack/phetcommon";
import { ScreenSummaryContent } from "scenerystack/sim";
import { formatGrouped, formatSignificant } from "../../common/view/chartUtils.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { ResolutionVerdict, ResolvingPowerModel } from "../model/ResolvingPowerModel.js";

/** The verdict in words, shared with the on-screen readout. */
export function verdictText(verdict: ResolutionVerdict, order: number): string {
  const strings = StringManager.getInstance().getResolvingPowerStrings();
  switch (verdict) {
    case "resolved":
      return strings.resolvedStringProperty.value;
    case "justResolved":
      return strings.justResolvedStringProperty.value;
    case "unresolved":
      return strings.unresolvedStringProperty.value;
    case "unavailable":
      return StringUtils.fillIn(strings.orderUnavailableStringProperty.value, { order });
    default:
      throw new Error(`Unknown verdict: ${verdict satisfies never}`);
  }
}

export class ResolvingPowerScreenSummaryContent extends ScreenSummaryContent {
  public constructor(model: ResolvingPowerModel) {
    const a11y = StringManager.getInstance().getResolvingPowerA11yStrings();
    const strings = StringManager.getInstance().getResolvingPowerStrings();

    const currentDetailsProperty = DerivedProperty.deriveAny(
      [
        model.wavelengthProperty,
        model.separationProperty,
        model.orderProperty,
        model.illuminatedLinesProperty,
        model.resolvingPowerProperty,
        model.requiredPowerProperty,
        model.verdictProperty,
        model.linesNeededProperty,
        model.canJustResolveProperty,
        a11y.currentDetailsPatternStringProperty,
        a11y.unavailableDetailsPatternStringProperty,
        strings.orderUnavailableStringProperty,
        strings.tooManyLinesStringProperty,
        strings.resolvedStringProperty,
        strings.justResolvedStringProperty,
        strings.unresolvedStringProperty,
      ],
      () => {
        const lambda = model.wavelengthProperty.value;
        const available = model.orderAvailableProperty.value;
        const pattern = available
          ? a11y.currentDetailsPatternStringProperty.value
          : a11y.unavailableDetailsPatternStringProperty.value;
        const tooManyLines = StringUtils.fillIn(strings.tooManyLinesStringProperty.value, {
          value: formatGrouped(model.linesNeededProperty.value),
        });
        return StringUtils.fillIn(pattern, {
          wavelength: formatSignificant(
            lambda,
            RESOLVING_POWER_SCREEN_SUMMARY_CONTENT_SETTINGS.CURRENT_DETAILS_PROPERTY_DIGITS,
          ),
          wavelength2: formatSignificant(
            lambda + model.separationProperty.value,
            RESOLVING_POWER_SCREEN_SUMMARY_CONTENT_SETTINGS.CURRENT_DETAILS_PROPERTY_DIGITS_SEGMENT_2,
          ),
          order: model.orderProperty.value,
          lines: model.illuminatedLinesProperty.value,
          power: model.resolvingPowerProperty.value,
          needed: roundSymmetric(model.requiredPowerProperty.value),
          verdict: verdictText(model.verdictProperty.value, model.orderProperty.value),
          limit: available && !model.canJustResolveProperty.value ? `${tooManyLines}.` : "",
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
