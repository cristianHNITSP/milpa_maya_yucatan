"use client";
/* «Model Eval Radar» de bklit (ui.bklit.com/r/radar-chart.json, mostrado en devl.dev), adaptado:
 * dos series sobre seis ejes; la leyenda levanta un polígono y su columna de valores.
 *
 * metrics: [{ key, label }]
 * series:  [{ label, color, values: { key: 0..100 }, shown: { key: texto } }]
 *          `values` va normalizado (lo dibuja el radar); `shown` es el valor real que se lee. */
import { useState } from "react";
import { RadarArea } from "@/components/charts/radar-area";
import { RadarAxis } from "@/components/charts/radar-axis";
import { RadarChart } from "@/components/charts/radar-chart";
import { RadarGrid } from "@/components/charts/radar-grid";
import { RadarLabels } from "@/components/charts/radar-labels";
import { cn } from "@/lib/utils";

export function BklitRadarCard({ metrics, series, legendLabel = "Series", className }) {
  const [hovered, setHovered] = useState(null);
  const data = series.map((s) => ({ label: s.label, color: s.color, values: s.values }));
  return (
    <div className={cn("grid items-center gap-4 @2xl:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]", className)}>
      <RadarChart className="mx-auto" data={data} hoveredIndex={hovered} margin={44} metrics={metrics} onHoverChange={setHovered} size={272}>
        <RadarGrid showLabels={false} />
        <RadarAxis />
        <RadarLabels fontSize={10} offset={20} />
        {series.map((s, i) => (
          <RadarArea index={i} key={s.label} />
        ))}
      </RadarChart>

      <div className="grid min-w-0 gap-3">
        <div aria-label={legendLabel} className="flex flex-wrap gap-1.5" role="group">
          {series.map((s, i) => (
            <button
              aria-pressed={hovered === i}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 rounded-lg border border-transparent bg-muted/60 px-3 text-sm outline-none transition-[background-color,border-color,opacity] duration-150 focus-visible:ring-2 focus-visible:ring-ring @xl:min-h-8",
                hovered === i && "border-border bg-background",
                hovered !== null && hovered !== i && "opacity-60",
              )}
              key={s.label}
              onBlur={() => setHovered(null)}
              onClick={() => setHovered((h) => (h === i ? null : i))}
              onFocus={() => setHovered(i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(i)}
              onPointerLeave={(e) => e.pointerType === "mouse" && setHovered(null)}
              type="button"
            >
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="truncate">{s.label}</span>
            </button>
          ))}
        </div>
        <table className="w-full max-w-md text-sm tabular-nums">
          <thead className="sr-only">
            <tr>
              <th>Dato</th>
              {series.map((s) => (
                <th key={s.label}>{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => (
              <tr className="border-b last:border-0" key={m.key}>
                <th className="py-1.5 pe-2 text-start font-normal text-muted-foreground">{m.label}</th>
                {series.map((s, i) => (
                  <td
                    className={cn(
                      "py-1.5 text-end transition-opacity duration-150",
                      hovered === i && "font-medium",
                      hovered !== null && hovered !== i && "opacity-40",
                    )}
                    key={s.label}
                  >
                    {s.shown[m.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
