"use client";;
import { curveNatural } from "d3-shape";

import { memo, useCallback, useId, useMemo, useRef, useState } from "react";
import {
  chartCssVars,
  useChartStable,
  useSettledYScale,
  useYScale,
} from "./chart-context";
import {
  fadeGradientStops,
  horizontalPaintStops,
  resolveFadeSides,
  resolveStrokeGradientStops,
  viewportFadeGradientAttrs,
} from "./fade-edges";
import { LineLoadingPulseStroke, resolveLineLoadingPulseMode } from "./line-loading-pulse";
import { LINE_LOADING_LOOP_PAUSE_MS } from "./line-loading-timing";
import { LinePath } from "./line-path";
import { LineLoadingSweep } from "./loading-sweep";
import {
  resolveDashTailBounds,
  usePathStrokeMetrics,
} from "./path-stroke-utils";
import { SeriesDashTailOverlay } from "./series-dash-tail-overlay";
import { SeriesHighlightLayer } from "./series-highlight-layer";
import { SeriesHoverDim } from "./series-hover-dim";
import { SeriesMarkers } from "./series-markers";
import { useAnimatedSeriesPath } from "./use-animated-series-path";

const DEFAULT_GLOW_BLUR = 6;
const DEFAULT_GLOW_OPACITY = 0.7;
const DEFAULT_HIGHLIGHT_DIM_OPACITY = 0.3;

function LineSeriesStroke({
  animatedPathD,
  filter,
  pathRef,
  staticPathD,
  strokeOpacity,
  strokeWidth,
  drawAnimatedPath,
  visibleStroke
}) {
  if (drawAnimatedPath) {
    return (
      <path
        d={animatedPathD}
        fill="none"
        filter={filter}
        ref={pathRef}
        stroke={visibleStroke}
        strokeLinecap="round"
        strokeOpacity={strokeOpacity}
        strokeWidth={strokeWidth}
      />
    );
  }

  return (
    <LinePath
      d={staticPathD}
      filter={filter}
      innerRef={pathRef}
      stroke={visibleStroke}
      strokeLinecap="round"
      strokeOpacity={strokeOpacity}
      strokeWidth={strokeWidth}
    />
  );
}

// Memoised: a series re-render (data update, every morph frame) passes the
// same props, so the overlays and their children are skipped.
const LineLoadingOverlays = memo(function LineLoadingOverlays({
  curve,
  handleLoadingPulseComplete,
  innerWidth,
  loadingStroke,
  loadingStrokeOpacity,
  loadingStyle,
  pathD,
  pulseEpoch,
  pulseMode,
  showLoadingPulse,
  strokeWidth
}) {
  const sweepLoading =
    showLoadingPulse && innerWidth > 0 && loadingStyle === "sweep";
  const pulseLoading = showLoadingPulse && innerWidth > 0 && !sweepLoading;

  return (
    <>
      {sweepLoading ? (
        <LineLoadingSweep
          curve={curve}
          key="loading-sweep"
          mode={pulseMode ?? "loop"}
          onTransitionComplete={handleLoadingPulseComplete}
          stroke={loadingStroke}
          strokeOpacity={loadingStrokeOpacity}
          strokeWidth={strokeWidth}
        />
      ) : null}
      {pulseLoading && pathD ? (
        <LineLoadingPulseStroke
          key="loading-pulse"
          loopEpoch={pulseEpoch}
          mode={pulseMode ?? undefined}
          onCycleComplete={handleLoadingPulseComplete}
          pathD={pathD}
          stroke={loadingStroke}
          strokeOpacity={loadingStrokeOpacity}
          strokeWidth={strokeWidth}
        />
      ) : null}
    </>
  );
});

function resolveLineGlow(glow, strokeWidth) {
  if (!glow) {
    return null;
  }
  const options = glow === true ? {} : glow;
  return {
    blur: options.blur ?? DEFAULT_GLOW_BLUR,
    opacity: options.opacity ?? DEFAULT_GLOW_OPACITY,
    strokeWidth: options.strokeWidth ?? strokeWidth * 2,
  };
}

function GradientStops({
  stops
}) {
  return stops.map((stop) => (
    <stop
      key={stop.offset}
      offset={stop.offset}
      style={{ stopColor: stop.color, stopOpacity: stop.opacity }}
    />
  ));
}

/**
 * Resolved hover-highlight paint. The highlight re-strokes at full opacity, so
 * by default it keeps the line's colour ramp but not the edge fade;
 * `highlight.strokeGradient` / `.stroke` override the line's paint.
 */
function useLineHighlightPaint({
  colorStops,
  enabled,
  glowFilterId,
  gradientId,
  highlight,
  stroke,
  strokeWidth
}) {
  const gradient = highlight?.strokeGradient;
  const color = highlight?.stroke;
  const stops = useMemo(() => {
    const ownStops = gradient ? resolveStrokeGradientStops(gradient) : null;
    if (ownStops) {
      return horizontalPaintStops({
        color: color ?? stroke,
        colorStops: ownStops,
        fadeStops: null,
      });
    }
    if (color || !colorStops) {
      return null;
    }
    return horizontalPaintStops({ color: stroke, colorStops, fadeStops: null });
  }, [colorStops, color, gradient, stroke]);
  const width = highlight?.strokeWidth ?? strokeWidth;
  const glow = resolveLineGlow(
    enabled ? (highlight?.glow ?? false) : false,
    width
  );
  return {
    stops,
    stroke: stops ? `url(#${gradientId})` : (color ?? stroke),
    strokeWidth: width,
    /** Filter def to render, or `null` when the segment has no glow. */
    glowFilter: glow ? { id: glowFilterId, blur: glow.blur } : null,
    /** `HighlightSegment` glow props. */
    segmentGlow: glow
      ? {
          filter: `url(#${glowFilterId})`,
          opacity: glow.opacity,
          strokeWidth: glow.strokeWidth,
        }
      : undefined,
    dimOpacity: highlight?.dimOpacity ?? DEFAULT_HIGHLIGHT_DIM_OPACITY,
  };
}

function GlowFilter({
  blur,
  id,
  innerHeight,
  innerWidth
}) {
  // Filter region in user space: a near-flat line has a thin bounding box, so
  // the default objectBoundingBox region would crop the blur vertically.
  const pad = blur * 3;
  return (
    <filter
      colorInterpolationFilters="sRGB"
      filterUnits="userSpaceOnUse"
      height={innerHeight + pad * 2}
      id={id}
      width={innerWidth + pad * 2}
      x={-pad}
      y={-pad}
    >
      <feGaussianBlur stdDeviation={blur} />
    </filter>
  );
}

// Memoised for the same reason as `LineLoadingOverlays`.
const LineStrokeDefs = memo(function LineStrokeDefs({
  glowBlur,
  glowFilterId,
  gradientId,
  highlightGlow,
  highlightGradientId,
  highlightStops,
  innerHeight,
  innerWidth,
  paintStops
}) {
  if (!(paintStops || highlightStops || glowFilterId || highlightGlow)) {
    return null;
  }
  return (
    <defs>
      {paintStops ? (
        <linearGradient
          id={gradientId}
          {...viewportFadeGradientAttrs(innerWidth)}
        >
          <GradientStops stops={paintStops} />
        </linearGradient>
      ) : null}
      {highlightStops ? (
        <linearGradient
          id={highlightGradientId}
          {...viewportFadeGradientAttrs(innerWidth)}
        >
          <GradientStops stops={highlightStops} />
        </linearGradient>
      ) : null}
      {glowFilterId ? (
        <GlowFilter
          blur={glowBlur}
          id={glowFilterId}
          innerHeight={innerHeight}
          innerWidth={innerWidth}
        />
      ) : null}
      {highlightGlow ? (
        <GlowFilter
          blur={highlightGlow.blur}
          id={highlightGlow.id}
          innerHeight={innerHeight}
          innerWidth={innerWidth}
        />
      ) : null}
    </defs>
  );
});

/** Loading pulse mode for the line, or `null` when no pulse shows. */
function resolveLinePulseMode(chartPhase, loading, loadingPulseMode) {
  if (loading === false) {
    return null;
  }
  return (
    loadingPulseMode ??
    (loading === true ? "loop" : resolveLineLoadingPulseMode(chartPhase))
  );
}

export function Line({
  dataKey,
  yAxisId,
  stroke = chartCssVars.linePrimary,
  strokeWidth = 2.5,
  curve = curveNatural,
  animate = true,
  fadeEdges = true,
  strokeGradient,
  glow = false,
  showHighlight = true,
  highlight,
  showMarkers = false,
  markers,
  dashFromIndex,
  dashArray = "6,4",
  loading,
  loadingStroke = chartCssVars.foreground,
  loadingStrokeOpacity = 0.5,
  loadingPulseMode,
  onLoadingPulseCycleComplete,
  loadingStyle = "pulse"
}) {
  // Stable slice only: hover state lives inside `<SeriesHoverDim>` and
  // `<SeriesHighlightLayer>` so this component (and its expensive
  // <SeriesDashTailOverlay> child) does not re-render on cursor motion.
  // The reveal-clip is now a single shared clipPath at the chart-shell
  // level (`time-series-chart-shell.tsx`); we no longer render a per-line
  // `<ChartRevealClip>` or read `revealEpoch` here.
  const {
    data,
    renderData,
    xScale,
    innerHeight,
    innerWidth,
    xAccessor,
    lines,
    chartPhase,
    notifyLoadingPulseComplete,
    yDomainTweenDuration,
  } = useChartStable();
  const yScale = useYScale(yAxisId);
  const settledYScale = useSettledYScale(yAxisId);
  const useDataTransitionPath = animate && chartPhase === "ready";
  const { pathD: animatedPathD } = useAnimatedSeriesPath({
    chartPhase,
    curve,
    dataKey,
    durationMs: yDomainTweenDuration,
    enabled: useDataTransitionPath,
    innerWidth,
    renderData,
    settledYScale,
    xAccessor,
    xScale,
    yScale,
  });

  const pulseMode = resolveLinePulseMode(chartPhase, loading, loadingPulseMode);
  const showLoadingPulse = pulseMode != null;
  const [pulseEpoch, setPulseEpoch] = useState(0);
  const effectiveShowHighlight = showHighlight && !showLoadingPulse;

  const handleLoadingPulseComplete = useCallback(() => {
    onLoadingPulseCycleComplete?.();
    if (pulseMode === "loop") {
      window.setTimeout(() => {
        setPulseEpoch((epoch) => epoch + 1);
      }, LINE_LOADING_LOOP_PAUSE_MS);
      return;
    }
    notifyLoadingPulseComplete?.();
  }, [notifyLoadingPulseComplete, onLoadingPulseCycleComplete, pulseMode]);

  const seriesIndex = useMemo(() => {
    const index = lines.findIndex((line) => line.dataKey === dataKey);
    return index >= 0 ? index : 0;
  }, [lines, dataKey]);

  const pathRef = useRef(null);
  const hasDashTail = resolveDashTailBounds(dashFromIndex, data.length);
  const { pathLength, pathD } = usePathStrokeMetrics(
    pathRef,
    [
      renderData,
      innerWidth,
      dashFromIndex,
      animate,
      useDataTransitionPath ? animatedPathD : null,
    ],
    // Only the dash tail and loading pulse read the metrics; outside the
    // resting "ready" phase keep measuring so a pulse starts on a fresh path.
    hasDashTail || showLoadingPulse || chartPhase !== "ready"
  );

  const reactId = useId();
  const gradientId = `line-gradient-${dataKey}-${reactId}`;
  const highlightGradientId = `${gradientId}-highlight`;
  const glowFilterId = `line-glow-${dataKey}-${reactId}`;

  // While the data-transition tween runs, `animatedPathD` (per frame) is drawn
  // on a plain `<path>`; at rest the same hook `pathD` (built from the same
  // scales, curve and y accessor as a `linePathD` call) is the static `d`, so
  // the path is generated once rather than twice per render.
  const drawAnimatedPath = useDataTransitionPath && Boolean(animatedPathD);

  const colorStops = useMemo(
    () => resolveStrokeGradientStops(strokeGradient),
    [strokeGradient]
  );
  const paintStops = useMemo(() => {
    const sides = resolveFadeSides(fadeEdges);
    if (!(sides.any || colorStops)) {
      return null;
    }
    return horizontalPaintStops({
      color: stroke,
      colorStops,
      fadeStops: sides.any ? fadeGradientStops(sides) : null,
    });
  }, [colorStops, fadeEdges, stroke]);
  const highlightPaint = useLineHighlightPaint({
    colorStops,
    enabled: effectiveShowHighlight,
    glowFilterId: `${glowFilterId}-highlight`,
    gradientId: highlightGradientId,
    highlight,
    stroke,
    strokeWidth,
  });
  const lineStroke = paintStops ? `url(#${gradientId})` : stroke;
  const glowOptions = resolveLineGlow(glow, strokeWidth);
  const showSeriesStroke =
    chartPhase === "revealing" ||
    chartPhase === "ready" ||
    chartPhase === "exitingReady";
  let visibleStroke = "transparent";
  if (showSeriesStroke && !hasDashTail) {
    visibleStroke = lineStroke;
  }

  return (
    <>
      <LineStrokeDefs
        glowBlur={glowOptions?.blur ?? 0}
        glowFilterId={glowOptions ? glowFilterId : null}
        gradientId={gradientId}
        highlightGlow={highlightPaint.glowFilter}
        highlightGradientId={highlightGradientId}
        highlightStops={highlightPaint.stops}
        innerHeight={innerHeight}
        innerWidth={innerWidth}
        paintStops={paintStops}
      />

      <SeriesHoverDim
        dimOpacity={highlightPaint.dimOpacity}
        enabled={effectiveShowHighlight}
        seriesIndex={seriesIndex}
      >
        {glowOptions && showSeriesStroke ? (
          <LineSeriesStroke
            animatedPathD={animatedPathD}
            drawAnimatedPath={drawAnimatedPath}
            filter={`url(#${glowFilterId})`}
            staticPathD={animatedPathD}
            strokeOpacity={glowOptions.opacity}
            strokeWidth={glowOptions.strokeWidth}
            visibleStroke={lineStroke}
          />
        ) : null}
        <LineSeriesStroke
          animatedPathD={animatedPathD}
          drawAnimatedPath={drawAnimatedPath}
          pathRef={pathRef}
          staticPathD={animatedPathD}
          strokeWidth={strokeWidth}
          visibleStroke={visibleStroke}
        />

        {/* Only mounted with a dash tail: it takes `data` as a prop. */}
        {hasDashTail ? (
          <SeriesDashTailOverlay
            dashArray={dashArray}
            dashFromIndex={dashFromIndex}
            data={data}
            innerHeight={innerHeight}
            innerWidth={innerWidth}
            pathD={pathD}
            pathLength={pathLength}
            stroke={lineStroke}
            strokeWidth={strokeWidth}
            xAccessor={xAccessor}
            xScale={xScale}
          />
        ) : null}
      </SeriesHoverDim>

      {showMarkers ? (
        <SeriesMarkers
          animate={animate}
          dataKey={dataKey}
          {...markers}
          fill={markers?.fill ?? stroke}
          stroke={markers?.stroke ?? markers?.fill ?? stroke}
        />
      ) : null}

      <SeriesHighlightLayer
        enabled={effectiveShowHighlight}
        fadeLength={highlight?.fadeLength}
        glow={highlightPaint.segmentGlow}
        height={innerHeight}
        pathRef={pathRef}
        span={highlight?.span}
        stroke={highlightPaint.stroke}
        strokeWidth={highlightPaint.strokeWidth}
      />

      <LineLoadingOverlays
        curve={curve}
        handleLoadingPulseComplete={handleLoadingPulseComplete}
        innerWidth={innerWidth}
        loadingStroke={loadingStroke}
        loadingStrokeOpacity={loadingStrokeOpacity}
        loadingStyle={loadingStyle}
        pathD={pathD}
        pulseEpoch={pulseEpoch}
        pulseMode={pulseMode}
        showLoadingPulse={showLoadingPulse}
        strokeWidth={strokeWidth}
      />
    </>
  );
}

Line.displayName = "Line";

export default Line;
