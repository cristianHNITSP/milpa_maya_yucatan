/** Default fade zone per faded side, as % of the plot width. */
export const DEFAULT_FADE_EDGES_LENGTH = 15;

/** Clamp a fade zone length (% per side) to 0–50. */
export function clampFadeEdgesLength(length) {
  return Math.min(50, Math.max(0, length));
}

function fadeSides(leftLength, rightLength) {
  const l = clampFadeEdgesLength(leftLength);
  const r = clampFadeEdgesLength(rightLength);
  return {
    left: l > 0,
    right: r > 0,
    any: l > 0 || r > 0,
    leftLength: l,
    rightLength: r,
  };
}

export function resolveFadeSides(fade) {
  const d = DEFAULT_FADE_EDGES_LENGTH;
  if (fade === false) {
    return fadeSides(0, 0);
  }
  if (fade === "left") {
    return fadeSides(d, 0);
  }
  if (fade === "right") {
    return fadeSides(0, d);
  }
  if (typeof fade === "object" && fade !== null) {
    return fadeSides(fade.left ?? 0, fade.right ?? 0);
  }
  return fadeSides(d, d);
}

/**
 * Stops for a horizontal fade gradient with opacity 0 at the faded side(s)
 * and opacity 1 in the middle, using each side's fade zone (default 15% →
 * the historic 0/15/85/100 pattern).
 */
export function fadeGradientStops(sides) {
  return dedupeStops([
    { offset: "0%", opacity: sides.left ? 0 : 1 },
    { offset: `${sides.left ? sides.leftLength : 0}%`, opacity: 1 },
    { offset: `${100 - (sides.right ? sides.rightLength : 0)}%`, opacity: 1 },
    { offset: "100%", opacity: sides.right ? 0 : 1 },
  ]);
}

/**
 * Drop a stop that repeats the previous offset with the same opacity (a 0%
 * fade zone) — keeps offsets unique, so they're safe as React keys.
 */
function dedupeStops(stops) {
  return stops.filter(
    (stop, i) =>
      i === 0 ||
      stop.offset !== stops[i - 1]?.offset ||
      stop.opacity !== stops[i - 1]?.opacity
  );
}

/**
 * Vertical (top → baseline) opacity stops for an area fill. With `fadeBottom`
 * (% of the area height, 0–100) the fill holds `topOpacity` and then fades to
 * 0 over the bottom `fadeBottom`%. Without it, the legacy `gradientToOpacity`
 * / `gradientSpan` gradient applies.
 */
export function areaVerticalFadeStops(
  {
    topOpacity,
    fadeBottom,
    gradientToOpacity,
    gradientSpan = 1
  }
) {
  if (fadeBottom !== undefined) {
    const zone = Math.min(100, Math.max(0, fadeBottom)) / 100;
    if (zone <= 0) {
      return [
        { offset: 0, opacity: topOpacity },
        { offset: 1, opacity: topOpacity },
      ];
    }
    return dedupeStops([
      { offset: 0, opacity: topOpacity },
      { offset: 1 - zone, opacity: topOpacity },
      { offset: 1, opacity: 0 },
    ]);
  }
  const span = Math.min(1, Math.max(0.01, gradientSpan));
  const stops = [
    { offset: 0, opacity: topOpacity },
    { offset: span, opacity: gradientToOpacity },
  ];
  if (span < 1) {
    stops.push({ offset: 1, opacity: gradientToOpacity });
  }
  return stops;
}

export function resolveStrokeGradientStops(gradient) {
  if (!gradient || gradient.length === 0) {
    return null;
  }
  const last = Math.max(1, gradient.length - 1);
  return gradient
    .map((stop, index) =>
      typeof stop === "string"
        ? { offset: gradient.length === 1 ? 0 : index / last, color: stop }
        : {
            offset: Math.min(1, Math.max(0, stop.offset)),
            color: stop.color,
          }
    )
    .sort((a, b) => a.offset - b.offset);
}

function percentToFraction(offset) {
  return Number.parseFloat(offset) / 100;
}

function roundPercent(value) {
  return Math.round(value * 10_000) / 100;
}

/** Colour at `t` on piecewise-linear stops (sRGB, matching SVG gradient interpolation). */
function colorAt(stops, t) {
  const first = stops[0];
  const last = stops.at(-1);
  if (t <= first.offset) {
    return first.color;
  }
  if (t >= last.offset) {
    return last.color;
  }
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i];
    if (t > b.offset) {
      continue;
    }
    const a = stops[i - 1];
    if (t === b.offset || b.offset === a.offset) {
      return b.color;
    }
    const mix = roundPercent((t - a.offset) / (b.offset - a.offset));
    return `color-mix(in srgb, ${b.color} ${mix}%, ${a.color})`;
  }
  return last.color;
}

function opacityAt(stops, t) {
  let prev = stops[0];
  for (const stop of stops) {
    const offset = percentToFraction(stop.offset);
    const prevOffset = percentToFraction(prev.offset);
    if (t <= offset) {
      if (offset === prevOffset) {
        return stop.opacity;
      }
      const progress = (t - prevOffset) / (offset - prevOffset);
      return prev.opacity + (stop.opacity - prev.opacity) * progress;
    }
    prev = stop;
  }
  return prev.opacity;
}

/**
 * Stops for a horizontal stroke paint that combines a colour gradient with the
 * edge-fade opacity stops. Either input may be absent; offsets are merged so
 * the colour ramp and the fade compose instead of replacing each other.
 */
export function horizontalPaintStops(
  {
    color,
    colorStops,
    fadeStops
  }
) {
  const offsets = new Set();
  for (const stop of colorStops ?? []) {
    offsets.add(stop.offset);
  }
  for (const stop of fadeStops ?? []) {
    offsets.add(percentToFraction(stop.offset));
  }
  if (offsets.size === 0) {
    offsets.add(0);
  }
  return [...offsets]
    .sort((a, b) => a - b)
    .map((t) => ({
      offset: `${roundPercent(t)}%`,
      color: colorStops ? colorAt(colorStops, t) : color,
      opacity: fadeStops ? opacityAt(fadeStops, t) : 1,
    }));
}

/** Horizontal fade gradient pinned to the chart viewport (not the series path bounds). */
export function viewportFadeGradientAttrs(innerWidth) {
  return {
    gradientUnits: "userSpaceOnUse",
    x1: 0,
    x2: innerWidth,
    y1: 0,
    y2: 0,
  };
}
