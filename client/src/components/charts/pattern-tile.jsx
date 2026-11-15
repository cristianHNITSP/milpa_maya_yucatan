"use client";;
/**
 * Square SVG pattern built from tile artwork drawn in a `size × size` viewBox.
 * Hoisted into chart `<defs>` like the other `Pattern*` components.
 */
export function PatternTile({
  id,
  children,
  size = 48,
  scale = 1,
  color = "var(--chart-1)",
  opacity = 1,
  background
}) {
  const tile = size * scale;
  return (
    <defs>
      <pattern
        height={tile}
        id={id}
        patternUnits="userSpaceOnUse"
        viewBox={`0 0 ${size} ${size}`}
        width={tile}
      >
        {background ? (
          <rect fill={background} height={size} width={size} />
        ) : null}
        <g opacity={opacity} style={{ color }}>
          {children}
        </g>
      </pattern>
    </defs>
  );
}

PatternTile.displayName = "PatternTile";
