"use client";;
import {
  PatternCircles as VisxPatternCircles,
  PatternHexagons as VisxPatternHexagons,
  PatternLines as VisxPatternLines,
  PatternWaves as VisxPatternWaves,
} from "./patterns/index";

/** @deprecated Use `PatternPreset` (Nucleo-based presets) instead. */
export function PatternLines(props) {
  return <VisxPatternLines {...props} />;
}
PatternLines.displayName = "PatternLines";

/** @deprecated Use `PatternPreset` (Nucleo-based presets) instead. */
export function PatternCircles(
  props
) {
  return <VisxPatternCircles {...props} />;
}
PatternCircles.displayName = "PatternCircles";

/** @deprecated Use `PatternPreset` (Nucleo-based presets) instead. */
export function PatternWaves(props) {
  return <VisxPatternWaves {...props} />;
}
PatternWaves.displayName = "PatternWaves";

/** @deprecated Use `PatternPreset` (Nucleo-based presets) instead. */
export function PatternHexagons(
  props
) {
  return <VisxPatternHexagons {...props} />;
}
PatternHexagons.displayName = "PatternHexagons";
