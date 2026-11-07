export function heatmapRectCells(
  {
    data = [],
    bins,
    count,
    binWidth = 6,
    binHeight = 6,
    x0 = 0,
    gap = 1,
    xScale,
    yScale,
    colorScale = () => undefined,
    opacityScale = () => 1
  }
) {
  const width = binWidth - gap;
  const height = binHeight - gap;
  return data.map((datum, column) => {
    const x = xScale(column);
    return bins(datum).map((bin, row) => {
      const countValue = count(bin);
      return {
        bin,
        row,
        column,
        datum,
        width,
        height,
        gap,
        count: countValue,
        x: x + x0,
        y: yScale(row) + gap,
        color: colorScale(countValue),
        opacity: opacityScale(countValue),
      };
    });
  });
}
