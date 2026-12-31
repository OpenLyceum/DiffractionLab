/**
 * controls.ts
 *
 * Factories for the themed controls every screen uses:
 *  - {@link createNumberControl}: a NumberControl with a units suffix, a
 *    significant-figure readout, and an optional logarithmic slider (aperture
 *    diameters and line counts span several decades). Adapted from StellarWobble.
 *  - {@link createCheckbox}: a themed checkbox with a text label.
 *  - {@link createEquationNode}: rich text shown only while the "Show
 *    equations" preference is on.
 *  - {@link createReadout}: a rich-text readout that follows a string Property.
 *  - {@link createTextButton}: a flat light push button with a text label.
 *  - {@link createRadioButtons}: a horizontal row of flat light radio buttons.
 */

import { NumberProperty, type PhetioProperty, type Property, type TReadOnlyProperty } from "scenerystack/axon";
import { Range, roundSymmetric, toFixed } from "scenerystack/dot";
import { combineOptions } from "scenerystack/phet-core";
import { StringUtils } from "scenerystack/phetcommon";
import { type Node, RichText, type RichTextOptions, Text } from "scenerystack/scenery";
import { NumberControl, type NumberControlOptions } from "scenerystack/scenery-phet";
import {
  Checkbox,
  type CheckboxOptions,
  RectangularPushButton,
  type RectangularPushButtonOptions,
  RectangularRadioButtonGroup,
  type RectangularRadioButtonGroupItem,
} from "scenerystack/sun";
import DiffractionLabColors from "../../DiffractionLabColors.js";
import { CONTROLS, FONTS } from "../../DiffractionLabConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import { FLAT_PANEL_PUSH_BUTTON_OPTIONS, LIGHT_SURFACE_TEXT_FILL } from "../DiffractionLabButtonOptions.js";
import {
  DIFFRACTION_LAB_CHECKBOX_OPTIONS,
  DIFFRACTION_LAB_NUMBER_CONTROL_OPTIONS,
} from "../DiffractionLabControlOptions.js";
import { formatSignificant } from "./chartUtils.js";

export type CreateNumberControlOptions = {
  /** Localized unit symbol appended after the value. */
  unitsProperty?: TReadOnlyProperty<string>;
  /** Significant figures of the readout (default 3). */
  significantFigures?: number;
  /** Decimal places instead of significant figures (integers: 0). */
  decimalPlaces?: number;
  /** Arrow-button step; in decades on a logarithmic control (default 1/100 of the range, or 0.02 decade). */
  delta?: number;
  /** Move the slider on a log₁₀ scale. */
  logarithmic?: boolean;
  /** A logarithmic slider settles on round values (1, 1.5, 2, 2.5, 3, 4, 5 …) when it comes close to one. */
  snapToRoundValues?: boolean;
  /** The Property holds integers: a logarithmic slider rounds to whole numbers. */
  integer?: boolean;
  /** Accessible name; defaults to the visible title. */
  accessibleName?: TReadOnlyProperty<string>;
  /** Write the units straight after the value, with no pattern (for "°", "″"). */
  compactUnits?: boolean;
  /** Format the value yourself (overrides the significant figures and the units). */
  formatValue?: (value: number) => string;
  /** Extra NumberControl options merged last. */
  numberControlOptions?: NumberControlOptions;
};

/** Rounds a value to `significantFigures`. */
const roundToFigures = (value: number, significantFigures: number): number =>
  value === 0 ? 0 : Number(value.toPrecision(significantFigures));

/**
 * The round value (1, 1.5, 2, 2.5, 3, 4, 5 … × 10ⁿ) within ROUND_VALUE_TOLERANCE decades of
 * `value`, or `value` itself. A logarithmic slider's own steps would otherwise miss them (5.01, not 5).
 * @internal Exported for unit tests; not part of the application API.
 */
export function snapToRoundValue(value: number): number {
  const decade = Math.floor(Math.log10(value));
  for (const round of CONTROLS.ROUND_VALUES) {
    // toPrecision removes the binary residue of the multiplication (3 × 10⁻¹ → 0.3).
    const candidate = roundToFigures(round * 10 ** decade, 2);
    if (Math.abs(Math.log10(value / candidate)) <= CONTROLS.ROUND_VALUE_TOLERANCE) {
      return candidate;
    }
  }
  return value;
}

/**
 * A log₁₀ proxyProperty of `property` for a logarithmic slider, kept in step both ways.
 * `toValue` turns the slider's position into the value to set.
 */
function createLogarithmicProxy(
  property: PhetioProperty<number>,
  range: Range,
  toValue: (log: number) => number,
): NumberProperty {
  const proxyProperty = new NumberProperty(Math.log10(property.value), {
    range: new Range(Math.log10(range.min), Math.log10(range.max)),
  });
  let updating = false;
  proxyProperty.lazyLink((log) => {
    if (!updating) {
      updating = true;
      property.value = toValue(log);
      updating = false;
    }
  });
  property.lazyLink((value) => {
    if (!updating) {
      updating = true;
      proxyProperty.value = proxyProperty.range.constrainValue(Math.log10(value));
      updating = false;
    }
  });
  return proxyProperty;
}

export function createNumberControl(
  titleProperty: TReadOnlyProperty<string>,
  numberProperty: PhetioProperty<number>,
  range: Range,
  options: CreateNumberControlOptions = {},
): NumberControl {
  const figures = options.significantFigures ?? CONTROLS.DEFAULT_SIGNIFICANT_FIGURES;
  const logarithmic = options.logarithmic ?? false;
  const units = StringManager.getInstance().getUnitStrings();

  // The slider's position as the value it stands for: rounded to the readout's figures and kept in range.
  const toValue = (controlled: number): number => {
    if (!logarithmic) {
      return controlled;
    }
    const rounded = roundToFigures(10 ** controlled, figures);
    const snapped = options.snapToRoundValues ? snapToRoundValue(rounded) : rounded;
    return range.constrainValue(options.integer ? roundSymmetric(snapped) : snapped);
  };
  const controlledProperty = logarithmic ? createLogarithmicProxy(numberProperty, range, toValue) : numberProperty;
  const controlledRange = logarithmic ? new Range(Math.log10(range.min), Math.log10(range.max)) : range;
  const delta =
    options.delta ??
    (logarithmic ? CONTROLS.LOG_DELTA_DEFAULT : (range.max - range.min) / CONTROLS.LINEAR_DELTA_FRACTION);

  const unitsProperty = options.unitsProperty;
  const format = (controlled: number): string => {
    const value = toValue(controlled);
    if (options.formatValue) {
      return options.formatValue(value);
    }
    const text =
      options.decimalPlaces === undefined
        ? formatSignificant(roundToFigures(value, figures), figures)
        : toFixed(value, options.decimalPlaces);
    if (!unitsProperty) {
      return text;
    }
    return options.compactUnits
      ? `${text}${unitsProperty.value}`
      : StringUtils.fillIn(units.valueUnitsPatternStringProperty.value, { value: text, units: unitsProperty.value });
  };

  return new NumberControl(
    titleProperty,
    controlledProperty,
    controlledRange,
    combineOptions<NumberControlOptions>(
      {},
      DIFFRACTION_LAB_NUMBER_CONTROL_OPTIONS,
      {
        delta,
        accessibleName: options.accessibleName ?? titleProperty,
        titleNodeOptions: {
          fill: DiffractionLabColors.textColorProperty,
          font: FONTS.LABEL,
          maxWidth: CONTROLS.TITLE_MAX_WIDTH,
        },
        numberDisplayOptions: {
          useRichText: true,
          textOptions: { fill: DiffractionLabColors.controlSurfaceTextColorProperty, font: FONTS.LABEL },
          backgroundFill: DiffractionLabColors.controlSurfaceColorProperty,
          numberFormatter: format,
          numberFormatterDependencies: unitsProperty
            ? [unitsProperty, units.valueUnitsPatternStringProperty]
            : [units.valueUnitsPatternStringProperty],
          maxWidth: CONTROLS.DISPLAY_MAX_WIDTH,
        },
      },
      options.numberControlOptions,
    ),
  );
}

/** A themed checkbox with a text label. */
export function createCheckbox(
  property: Property<boolean>,
  labelProperty: TReadOnlyProperty<string>,
  options?: CheckboxOptions,
): Checkbox {
  return new Checkbox(
    property,
    new Text(labelProperty, {
      font: FONTS.LABEL,
      fill: DiffractionLabColors.textColorProperty,
      maxWidth: CONTROLS.CHECKBOX_LABEL_MAX_WIDTH,
    }),
    combineOptions<CheckboxOptions>({ accessibleName: labelProperty }, DIFFRACTION_LAB_CHECKBOX_OPTIONS, options),
  );
}

/** Rich text visible only while the "Show equations" preference is on. */
export function createEquationNode(
  showEquationsProperty: TReadOnlyProperty<boolean>,
  equationProperty: TReadOnlyProperty<string>,
  maxWidth: number = CONTROLS.EQUATION_MAX_WIDTH,
): Node {
  return new RichText(equationProperty, {
    font: FONTS.READOUT,
    fill: DiffractionLabColors.accentColorProperty,
    maxWidth,
    visibleProperty: showEquationsProperty,
  });
}

/** A rich-text readout that follows `textProperty`. */
export function createReadout(textProperty: TReadOnlyProperty<string>, options?: RichTextOptions): RichText {
  return new RichText(
    textProperty,
    combineOptions<RichTextOptions>(
      { font: FONTS.READOUT, fill: DiffractionLabColors.textColorProperty, maxWidth: CONTROLS.READOUT_MAX_WIDTH },
      options,
    ),
  );
}

/** A flat light push button with a text label. */
export function createTextButton(
  labelProperty: TReadOnlyProperty<string>,
  listener: () => void,
  maxTextWidth: number = CONTROLS.BUTTON_TEXT_MAX_WIDTH,
  options?: RectangularPushButtonOptions,
): RectangularPushButton {
  return new RectangularPushButton({
    ...FLAT_PANEL_PUSH_BUTTON_OPTIONS,
    content: new Text(labelProperty, { font: FONTS.LABEL, fill: LIGHT_SURFACE_TEXT_FILL, maxWidth: maxTextWidth }),
    listener: listener,
    accessibleName: labelProperty,
    xMargin: CONTROLS.BUTTON_X_MARGIN,
    yMargin: CONTROLS.BUTTON_Y_MARGIN,
    ...options,
  });
}

/** One choice of {@link createRadioButtons}. */
export type RadioChoice<T> = {
  readonly value: T;
  readonly labelProperty: TReadOnlyProperty<string>;
  readonly enabledProperty?: TReadOnlyProperty<boolean>;
};

/** A horizontal row of flat light radio buttons, each labelled with text. */
export function createRadioButtons<T>(
  property: Property<T>,
  choices: readonly RadioChoice<T>[],
  accessibleNameProperty: TReadOnlyProperty<string>,
): RectangularRadioButtonGroup<T> {
  const items: RectangularRadioButtonGroupItem<T>[] = choices.map((choice) => ({
    value: choice.value,
    createNode: () =>
      new Text(choice.labelProperty, {
        font: FONTS.LABEL,
        fill: LIGHT_SURFACE_TEXT_FILL,
        maxWidth: CONTROLS.RADIO_TEXT_MAX_WIDTH,
      }),
    options: { accessibleName: choice.labelProperty },
  }));
  const group = new RectangularRadioButtonGroup(property, items, {
    orientation: "horizontal",
    spacing: CONTROLS.RADIO_SPACING,
    accessibleName: accessibleNameProperty,
    radioButtonOptions: {
      baseColor: DiffractionLabColors.controlSurfaceColorProperty,
      xMargin: CONTROLS.BUTTON_X_MARGIN,
      yMargin: CONTROLS.BUTTON_Y_MARGIN,
      buttonAppearanceStrategyOptions: {
        selectedStroke: DiffractionLabColors.accentColorProperty,
        selectedLineWidth: CONTROLS.RADIO_SELECTED_LINE_WIDTH,
        deselectedButtonOpacity: CONTROLS.RADIO_DESELECTED_OPACITY,
      },
      contentAppearanceStrategyOptions: {
        deselectedContentOpacity: 1,
      },
    },
  });
  // A button cannot be handed a derived enabledProperty (it must own its own), so follow it instead.
  for (const choice of choices) {
    const button = group.getButtonForValue(choice.value);
    choice.enabledProperty?.link((enabled) => {
      button.enabled = enabled;
    });
  }
  return group;
}
