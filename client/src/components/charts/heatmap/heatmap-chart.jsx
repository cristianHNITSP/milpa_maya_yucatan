"use client";;
import { scaleLinear, scaleTime } from "d3-scale";
import { domAnimation, LazyMotion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ChartLoadingLabel } from "../chart-loading-label";
import { useElementSize } from "../chart-parent-size";
import { DEFAULT_CHART_STATUS, resolveRestingChartPhase } from "../chart-phase";
import {
  HEATMAP_DEFAULT_ENTER_DURATION_MS,
  HEATMAP_DEFAULT_ENTER_TRANSITION,
  HEATMAP_DEFAULT_LOADING_CELL_MAX_OPACITY,
  HEATMAP_DEFAULT_LOADING_CELL_RANDOMNESS,
  HEATMAP_LOADING_CHART_OPACITY,
  HEATMAP_LOADING_CONCEAL_MS,
} from "./heatmap-animation";
import {
  buildHeatmapColorScaleFromStyles,
  buildHeatmapFillScale,
  resolveHeatmapLevelStyles,
} from "./heatmap-colors";
import { HeatmapInteractionRoot, HeatmapProvider, useHeatmap, useHeatmapInteraction } from "./heatmap-context";
import { HeatmapPatternDefs } from "./heatmap-pattern-defs";
import { resolveHeatmapSeparatorConfigWithData } from "./heatmap-resolve-separator";
import {
  filterHeatmapColumns,
  getHeatmapColumnXOffset,
  getHeatmapPlotInnerWidth,
  getHeatmapSeparatorCount,
  getHeatmapTimeExtent,
  rotateHeatmapColumnBins,
} from "./heatmap-utils";

const DEFAULT_MARGIN = { top: 28, right: 16, bottom: 0, left: 40 };

function computeHeatmapDimensions({
  width,
  parentHeight,
  margin,
  columnCount,
  rowCount,
  binSize,
  layout,
  separator
}) {
  const innerWidth = Math.max(width - margin.left - margin.right, 0);
  const availableHeight = Math.max(
    parentHeight - margin.top - margin.bottom,
    0
  );
  const separatorCount = separator ? getHeatmapSeparatorCount(separator) : 0;
  const totalSpacing = separatorCount * (separator?.spacing ?? 0);

  let binWidth;
  let binHeight;

  if (binSize > 0) {
    binWidth = binSize;
    binHeight = binSize;
  } else if (layout === "fluid") {
    const cellSize = Math.max((innerWidth - totalSpacing) / columnCount, 0);
    binWidth = cellSize;
    binHeight = cellSize;
  } else {
    const cellSize = Math.min(
      Math.max((innerWidth - totalSpacing) / columnCount, 0),
      availableHeight / rowCount
    );
    binWidth = cellSize;
    binHeight = cellSize;
  }

  const plotInnerWidth = getHeatmapPlotInnerWidth(
    columnCount,
    binWidth,
    separator
  );
  const innerHeight = rowCount * binHeight;
  const height =
    layout === "fluid"
      ? margin.top + innerHeight + margin.bottom
      : Math.max(parentHeight, margin.top + innerHeight + margin.bottom);
  const chartWidth =
    binSize > 0 && layout === "fluid"
      ? margin.left + plotInnerWidth + margin.right
      : width;

  return {
    binWidth,
    binHeight,
    innerWidth: plotInnerWidth,
    innerHeight,
    height,
    width: chartWidth,
  };
}

function HeatmapChartInner({
  width,
  height: parentHeight,
  data,
  xDomain,
  sizingColumnCount: sizingColumnCountProp,
  margin,
  binSize,
  gap,
  layout,
  colorScale,
  fillScale,
  levelStyles,
  chartStatus,
  chartPhase,
  isLoaded,
  revealEpoch,
  animationDuration,
  enterTransition,
  enterStaggerScale,
  animateCells,
  loadingOpacity,
  showLoadingCells,
  loadingCellMaxOpacity,
  loadingCellRandomness,
  revealMode,
  loadingLabel,
  showLoadingLabel,
  columnSeparators,
  weekStartDay,
  children
}) {
  const containerRef = useRef(null);

  const filteredData = useMemo(
    () => filterHeatmapColumns(data, xDomain),
    [data, xDomain]
  );

  const visibleData = useMemo(
    () => rotateHeatmapColumnBins(filteredData, weekStartDay),
    [filteredData, weekStartDay]
  );

  const visibleColumnCount = Math.max(visibleData.length, 1);
  const columnCount =
    xDomain && sizingColumnCountProp != null
      ? Math.max(sizingColumnCountProp, 1)
      : visibleColumnCount;
  const rowCount = Math.max(visibleData[0]?.bins.length ?? 7, 1);

  const separatorLayout = useMemo(
    () =>
      resolveHeatmapSeparatorConfigWithData(
        children,
        visibleData,
        columnSeparators
      ),
    [children, columnSeparators, visibleData]
  );

  const {
    binWidth,
    binHeight,
    innerWidth,
    innerHeight,
    height,
    width: chartWidth,
  } = useMemo(
    () =>
      computeHeatmapDimensions({
        width,
        parentHeight,
        margin,
        columnCount,
        rowCount,
        binSize,
        layout,
        separator: separatorLayout,
      }),
    [
      binSize,
      columnCount,
      layout,
      margin,
      parentHeight,
      rowCount,
      separatorLayout,
      width,
    ]
  );

  const xScale = useMemo(
    () => (columnIndex) =>
      columnIndex * binWidth +
      getHeatmapColumnXOffset(columnIndex, separatorLayout),
    [binWidth, separatorLayout]
  );
  const yScale = useMemo(
    () => (rowIndex) => rowIndex * binHeight,
    [binHeight]
  );

  const timeExtent = useMemo(() => getHeatmapTimeExtent(data), [data]);

  const timeXScale = useMemo(() => {
    const domain = timeExtent ?? [new Date(), new Date()];
    return scaleTime().domain(domain).range([0, innerWidth]);
  }, [innerWidth, timeExtent]);

  const brushYScale = useMemo(
    () => scaleLinear().domain([0, 1]).range([innerHeight, 0]),
    [innerHeight]
  );

  const contextValue = useMemo(() => ({
    data: visibleData,
    width: chartWidth,
    height,
    innerWidth,
    innerHeight,
    margin,
    binWidth,
    binHeight,
    gap,
    weekStartDay,
    xScale,
    yScale,
    separatorLayout,
    timeXScale,
    brushYScale,
    isReady: chartWidth >= 10 && height >= 10,
    colorScale,
    fillScale,
    levelStyles,
    containerRef,
    chartStatus,
    chartPhase,
    isLoaded,
    revealEpoch,
    animationDuration,
    enterTransition,
    enterStaggerScale,
    animateCells,
    loadingOpacity,
    showLoadingCells,
    loadingCellMaxOpacity,
    loadingCellRandomness,
    revealMode,
    loadingLabel,
    showLoadingLabel,
  }), [
    animateCells,
    animationDuration,
    binHeight,
    binWidth,
    brushYScale,
    chartPhase,
    chartStatus,
    chartWidth,
    colorScale,
    fillScale,
    enterStaggerScale,
    enterTransition,
    gap,
    height,
    innerHeight,
    innerWidth,
    isLoaded,
    loadingCellMaxOpacity,
    loadingCellRandomness,
    loadingLabel,
    levelStyles,
    loadingOpacity,
    margin,
    revealMode,
    separatorLayout,
    showLoadingCells,
    showLoadingLabel,
    revealEpoch,
    timeXScale,
    visibleData,
    weekStartDay,
    xScale,
    yScale,
  ]);

  if (chartWidth < 10 || height < 10) {
    return null;
  }

  return (
    <HeatmapProvider value={contextValue}>
      <HeatmapInteractionRoot>
        <HeatmapChartSurface layout={layout}>{children}</HeatmapChartSurface>
      </HeatmapInteractionRoot>
    </HeatmapProvider>
  );
}

function HeatmapChartSurface({
  layout,
  children
}) {
  const {
    containerRef,
    height,
    width,
    margin,
    levelStyles,
    chartPhase,
    loadingOpacity,
    loadingLabel,
    showLoadingLabel,
  } = useHeatmap();
  const { clearInteraction } = useHeatmapInteraction();
  const reducedOpacity =
    chartPhase === "loading" || chartPhase === "exitingReady"
      ? loadingOpacity
      : 1;

  return (
    <div
      className={cn("relative w-full", layout === "fill" && "h-full")}
      onPointerLeave={clearInteraction}
      ref={containerRef}
      style={{ opacity: reducedOpacity }}
    >
      <svg
        aria-hidden="true"
        className="overflow-visible"
        height={height}
        width={width}
      >
        <HeatmapPatternDefs levelStyles={levelStyles} />
        <g transform={`translate(${margin.left},${margin.top})`}>{children}</g>
      </svg>
      {showLoadingLabel && loadingLabel?.trim() ? (
        <div
          className="pointer-events-none absolute"
          style={{
            top: margin.top,
            left: margin.left,
            width: Math.max(width - margin.left - margin.right, 0),
            height: Math.max(height - margin.top - margin.bottom, 0),
          }}
        >
          <ChartLoadingLabel
            exiting={chartPhase !== "loading"}
            text={loadingLabel}
          />
        </div>
      ) : null}
    </div>
  );
}

function useHeatmapChartLifecycle({
  chartStatus,
  animationDuration,
  revealSignature = "",
  animate
}) {
  const reducedMotion = useReducedMotion();
  const animateCells = animate && !reducedMotion;
  const animateEnter = animateCells && animationDuration > 0;

  // Mount state already reflects the enter reveal (previously applied by a
  // mount effect one commit later).
  const [chartPhase, setChartPhase] = useState(() => {
    if (animateEnter && chartStatus === "ready") {
      return "revealing";
    }
    return resolveRestingChartPhase(chartStatus);
  });
  const [isLoaded, setIsLoaded] = useState(() => !animateEnter);
  const [revealEpoch, setRevealEpoch] = useState(() =>
    animateEnter && chartStatus === "ready" ? 1 : 0
  );
  const [revealMode, setRevealMode] = useState(() =>
    animateEnter && chartStatus === "ready" ? "enter" : null);

  // Prop-driven transitions are applied during render ("store previous props
  // in state") instead of setState in effects — one render per transition and
  // no ref mirror of the phase read during render.
  const [prev, setPrev] = useState({
    chartStatus,
    animateEnter,
    animationDuration,
    revealSignature,
  });

  if (
    prev.chartStatus !== chartStatus ||
    prev.animateEnter !== animateEnter ||
    prev.animationDuration !== animationDuration ||
    prev.revealSignature !== revealSignature
  ) {
    setPrev({ chartStatus, animateEnter, animationDuration, revealSignature });

    // Status transitions (loading ↔ ready).
    if (prev.chartStatus !== chartStatus) {
      if (chartStatus === "ready" && prev.chartStatus === "loading") {
        setRevealMode("fromLoading");
        setIsLoaded(false);
        setChartPhase("revealing");
      } else if (chartStatus === "loading" && prev.chartStatus === "ready") {
        setRevealMode(null);
        setIsLoaded(false);
        setChartPhase("exitingReady");
      }
    }

    if (!animateEnter) {
      // No enter animation: settle straight into the resting phase.
      setIsLoaded(true);
      setChartPhase(resolveRestingChartPhase(chartStatus));
    } else if (chartStatus === "ready" && chartPhase === "ready") {
      // Motion replay (revealSignature / duration) while resting.
      setRevealMode("enter");
      setRevealEpoch((epoch) => epoch + 1);
      setIsLoaded(false);
      setChartPhase("revealing");
    }
  }

  const finishReveal = useCallback(() => {
    setIsLoaded(true);
    setChartPhase("ready");
    setRevealMode(null);
  }, []);

  useEffect(() => {
    if (chartPhase !== "exitingReady") {
      return;
    }

    const timer = window.setTimeout(() => {
      setChartPhase("loading");
    }, HEATMAP_LOADING_CONCEAL_MS);

    return () => window.clearTimeout(timer);
  }, [chartPhase]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: revealEpoch replays finish timer
  useEffect(() => {
    if (!animateEnter || chartPhase !== "revealing") {
      return;
    }

    const finishTimer = window.setTimeout(finishReveal, animationDuration);
    return () => window.clearTimeout(finishTimer);
  }, [animateEnter, animationDuration, chartPhase, finishReveal, revealEpoch]);

  return {
    chartPhase,
    isLoaded,
    revealEpoch,
    revealMode,
    animateCells,
  };
}

export function HeatmapChart({
  data,
  xDomain,
  sizingColumnCount,
  layout = "fluid",
  margin: marginProp,
  binSize = 0,
  gap = 2,
  colorScale: colorScaleProp,
  levelColors,
  levelStyles: levelStylesProp,
  aspectRatio,
  className = "",
  status = DEFAULT_CHART_STATUS,
  loadingLabel,
  animationDuration = HEATMAP_DEFAULT_ENTER_DURATION_MS,
  enterTransition = HEATMAP_DEFAULT_ENTER_TRANSITION,
  revealSignature = "",
  enterStaggerScale = 1,
  animate = true,
  loadingOpacity = HEATMAP_LOADING_CHART_OPACITY,
  showLoadingCells = true,
  loadingCellMaxOpacity = HEATMAP_DEFAULT_LOADING_CELL_MAX_OPACITY,
  loadingCellRandomness = HEATMAP_DEFAULT_LOADING_CELL_RANDOMNESS,
  columnSeparators,
  weekStartDay = 0,
  children
}) {
  const margin = { ...DEFAULT_MARGIN, ...marginProp };
  const levelStyles = useMemo(
    () => resolveHeatmapLevelStyles(levelColors, levelStylesProp),
    [levelColors, levelStylesProp]
  );
  const colorScale = useMemo(
    () => colorScaleProp ?? buildHeatmapColorScaleFromStyles(levelStyles),
    [colorScaleProp, levelStyles]
  );
  const fillScale = useMemo(
    () => buildHeatmapFillScale(levelStyles),
    [levelStyles]
  );

  const { chartPhase, isLoaded, revealEpoch, revealMode, animateCells } =
    useHeatmapChartLifecycle({
      chartStatus: status,
      animationDuration,
      revealSignature,
      animate,
    });

  const showLoadingLabel = Boolean(
    loadingLabel?.trim() &&
      status === "loading" &&
      (chartPhase === "loading" || chartPhase === "exitingReady")
  );

  // Measure this container directly: visx 4's <ParentSize> renders children in
  // an absolutely positioned box, which collapses the content-sized fluid
  // layout to zero height. `timing: "observer"` keeps visx useParentSize's
  // timing (first size a frame after mount from the observer's content box,
  // 300 ms debounce), which the cell enter animation was tuned on.
  const parentRef = useRef(null);
  const { width, height: parentHeight } = useElementSize(parentRef, 300, {
    timing: "observer",
  });

  return (
    <LazyMotion features={domAnimation}>
      <div
        className={cn(
          "relative w-full",
          layout === "fill" && "h-full min-h-0",
          className
        )}
        ref={parentRef}
        style={aspectRatio ? { aspectRatio } : undefined}
      >
        <HeatmapChartInner
          animateCells={animateCells}
          animationDuration={animationDuration}
          binSize={binSize}
          chartPhase={chartPhase}
          chartStatus={status}
          colorScale={colorScale}
          columnSeparators={columnSeparators}
          data={data}
          enterStaggerScale={enterStaggerScale}
          enterTransition={enterTransition}
          fillScale={fillScale}
          gap={gap}
          height={parentHeight}
          isLoaded={isLoaded}
          layout={layout}
          levelStyles={levelStyles}
          loadingCellMaxOpacity={loadingCellMaxOpacity}
          loadingCellRandomness={loadingCellRandomness}
          loadingLabel={loadingLabel}
          loadingOpacity={loadingOpacity}
          margin={margin}
          revealEpoch={revealEpoch}
          revealMode={revealMode}
          showLoadingCells={showLoadingCells}
          showLoadingLabel={showLoadingLabel}
          sizingColumnCount={sizingColumnCount}
          weekStartDay={weekStartDay}
          width={width}
          xDomain={xDomain}
        >
          {children}
        </HeatmapChartInner>
      </div>
    </LazyMotion>
  );
}

HeatmapChart.displayName = "HeatmapChart";

export default HeatmapChart;
