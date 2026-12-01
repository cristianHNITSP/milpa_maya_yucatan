"use client";
/* Streak Heatmap de devl.dev (https://devl.dev/r/streak-heatmap.json), adaptado a SIMDES:
 * solo la rejilla de cuadritos, SIN las tarjetas de racha (racha actual, más larga, mejor día).
 *
 * Filas = días (el más reciente arriba), columnas = las 24 horas. Cuadros CUADRADOS como en el original y
 * alto tope fijo, sin desplazamiento. Para ocupar todo el ancho, los días se reparten en bloques lado a
 * lado (como columnas de periódico); los nombres de día salen espaciados si no caben, como los
 * Lun/Mié/Vie del original. Del original se conservan
 * los cinco niveles por cuantiles con color-mix, el recorrido con flechas, el tooltip, el contorno del
 * cuadro señalado y la leyenda «Menos / Más».
 *
 * rows: [{ key, label, values: number[24] }] del más nuevo al más viejo.
 * selected: { row, hour } (hour = null: el día entero). onCell(row, hour), onRow(row). */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const GAP = 2;
const LABEL_W = 52;
const HEAD_H = 16;
const GRID_H = 196; // alto máximo de la rejilla, el mismo tope con 7, 14 o 30 días
const BLOCK_GAP = 24; // mínimo entre bloques de días
const LABEL_MIN = 18; // alto mínimo por rótulo de día; si la fila mide menos, se rotula cada tantas
const HOURS = 24;
const MIX = [0, 30, 52, 76, 100];

const levelsFor = (values) => {
  const sorted = values.filter((n) => n > 0).sort((a, b) => a - b);
  const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 1;
  const cuts = [q(0.25), q(0.55), q(0.85)];
  return (n) => (n <= 0 ? 0 : n <= cuts[0] ? 1 : n <= cuts[1] ? 2 : n <= cuts[2] ? 3 : 4);
};

export function StreakHeatmap({
  title,
  caption,
  action = null,
  rows = [],
  color = "var(--chart-1)",
  unit = ["producto", "productos"],
  hourTicks = [0, 3, 6, 9, 12, 15, 18, 21],
  selected = null,
  onCell,
  onRow,
  className,
}) {
  const reduce = useReducedMotion();
  const scrollRef = useRef(null);
  const sectionRef = useRef(null);
  const [width, setWidth] = useState(560);
  const [active, setActive] = useState(null); // { row, hour }
  const [focusLevel, setFocusLevel] = useState(null);
  const [announce, setAnnounce] = useState("");
  // Táctil: el primer toque solo señala (tooltip); el segundo en el mismo cuadro elige.
  const pointerType = useRef("mouse");
  const [touched, setTouched] = useState(null);

  useEffect(() => {
    // Se mide la tarjeta, no la rejilla: la rejilla toma el ancho de sus cuadros y se retroalimentaría.
    const el = sectionRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const level = useMemo(() => levelsFor(rows.flatMap((r) => r.values)), [rows]);

  const n = rows.length;
  // Cuadros siempre cuadrados y alto tope fijo. Para llenar el ancho, los días se reparten en `blocks`
  // bloques lado a lado (como columnas de periódico): se elige el número que da el cuadro más grande.
  // Escritorio: 7 días = 2 bloques de ~30 px, 30 días = 3 bloques de ~17 px. Teléfono: 1 bloque.
  const { blocks, perBlock, cellW, rowH } = useMemo(() => {
    let best = { blocks: 1, perBlock: Math.max(n, 1), side: 0, byWidth: 0 };
    for (let k = 1; k <= 4; k++) {
      const per = Math.ceil(Math.max(n, 1) / k);
      if (k > 1 && per * (k - 1) >= n) break; // un bloque quedaría vacío
      const byWidth = (width - (k - 1) * BLOCK_GAP - k * LABEL_W + GAP) / (HOURS * k) - GAP;
      const byHeight = (GRID_H + GAP) / per - GAP;
      const side = Math.min(byWidth, byHeight);
      if (side > best.side + 0.5) best = { blocks: k, perBlock: per, side, byWidth };
    }
    // El alto manda el lado; a lo ancho el cuadro se estira hasta 2 veces para llenar la tarjeta
    // (sin eso, el sobrante quedaba como un hueco entre bloques).
    const h = Math.max(2, best.side);
    return { blocks: best.blocks, perBlock: best.perBlock, rowH: h, cellW: Math.max(h, Math.min(best.byWidth, h * 2)) };
  }, [n, width]);
  const pitchX = cellW + GAP;
  const pitchY = rowH + GAP;
  const svgW = HOURS * pitchX - GAP;
  const svgH = perBlock * pitchY - GAP;
  const blockW = LABEL_W + svgW;
  // El sobrante del ancho va entre bloques, para que ocupen toda la tarjeta.
  const blockGap = blocks > 1 ? Math.max(BLOCK_GAP, (width - blocks * blockW) / (blocks - 1)) : 0;
  const blockX = (b) => b * (blockW + blockGap);
  const radius = Math.max(1, Math.min(4, rowH / 4));
  const every = Math.ceil(LABEL_MIN / pitchY); // rotular 1 de cada `every` días

  const noun = (k) => (k === 1 ? unit[0] : unit[1]);
  const num = new Intl.NumberFormat("es-MX");
  const fill = (lv) =>
    lv === 0
      ? "color-mix(in oklab, var(--color-foreground) 7%, var(--color-card))"
      : `color-mix(in oklab, ${color} ${MIX[lv]}%, var(--color-card))`;
  const describe = (r, h) => `${num.format(rows[r].values[h])} ${noun(rows[r].values[h])}, ${rows[r].label}, ${h} h`;

  function move(r, h) {
    const row = Math.max(0, Math.min(n - 1, r));
    const hour = Math.max(0, Math.min(HOURS - 1, h));
    setActive({ row, hour });
    setAnnounce(describe(row, hour));
  }
  function tap(r, h) {
    const key = `${r}:${h}`;
    if (pointerType.current !== "touch" || touched === key) {
      setTouched(null);
      return onCell?.(r, h);
    }
    setTouched(key);
    setActive({ row: r, hour: h });
  }
  function onKeyDown(e) {
    const cur = active ?? { row: 0, hour: HOURS - 1 };
    if (e.key === "Escape") return setActive(null);
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return onCell?.(cur.row, cur.hour);
    }
    const map = {
      ArrowRight: [cur.row, cur.hour + 1],
      ArrowLeft: [cur.row, cur.hour - 1],
      ArrowDown: [cur.row + 1, cur.hour],
      ArrowUp: [cur.row - 1, cur.hour],
      Home: [cur.row, 0],
      End: [cur.row, HOURS - 1],
    };
    if (!(e.key in map)) return;
    e.preventDefault();
    move(...map[e.key]);
  }

  // Si la rejilla se encoge (30 → 7 días) con algo señalado, ese cuadro ya no existe.
  const shown = active && active.row < n ? active : null;
  const tipX = shown ? blockX(Math.floor(shown.row / perBlock)) + LABEL_W + shown.hour * pitchX + cellW / 2 : 0;
  const tipY = shown ? HEAD_H + (shown.row % perBlock) * pitchY : 0;
  const align = tipX < 90 ? "start" : tipX > width - 90 ? "end" : "center";
  const outline = (x, y, w, h) => (
    <rect className="pointer-events-none fill-none stroke-foreground" height={h + 2} rx={radius + 1} strokeWidth={1.5} width={w + 2} x={x - 1} y={y - 1} />
  );

  return (
    <section aria-label={title} ref={sectionRef} className={cn("@container w-full rounded-2xl border bg-card p-5 text-card-foreground shadow-xs/5", className)}>
      {(title || action) && (
        <header className="flex flex-wrap items-start justify-between gap-3 gap-y-2">
          <div className="min-w-0">
            <h3 className="font-medium text-sm">{title}</h3>
            {caption && <p className="text-pretty text-muted-foreground text-xs">{caption}</p>}
          </div>
          {action}
        </header>
      )}

      <div className="w-fit max-w-full">
      {/* Reserva el alto tope: en el teléfono el ancho manda y con 7 días la rejilla mide menos; así la tarjeta no brinca. */}
      <div className="relative mt-4" style={{ minHeight: HEAD_H + GRID_H }}>
        <div
          aria-label={`${title}. Usa las flechas para moverte y Enter para elegir.`}
          className="-mx-[3px] flex rounded-md px-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setActive(null)}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => { pointerType.current = e.pointerType; }}
          onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          ref={scrollRef}
          role="application"
          style={{ columnGap: blockGap }}
          tabIndex={0}
        >
          {Array.from({ length: blocks }, (_, b) => {
            const first = b * perBlock;
            const slice = rows.slice(first, first + perBlock);
            const local = (row) => row - first;
            const inBlock = (row) => row >= first && row < first + slice.length;
            return (
              <div className="shrink-0" key={b} style={{ width: blockW }}>
                <svg aria-hidden className="block" height={HEAD_H} width={blockW}>
                  <text className="fill-muted-foreground text-[10px]" x={0} y={10}>Día</text>
                  {hourTicks.map((h) => (
                    <text className="fill-muted-foreground text-[10px] tabular-nums" key={h} x={LABEL_W + h * pitchX} y={10}>
                      {h}
                    </text>
                  ))}
                </svg>
                <div className="flex">
                  {/* Toda la fila del nombre se puede tocar; el texto solo va 1 de cada `every` (y en la elegida). */}
                  <div className="grid shrink-0 content-start" style={{ width: LABEL_W, gridAutoRows: pitchY, height: Math.max(svgH, 0) }}>
                    {slice.map((r, j) => {
                      const i = first + j;
                      return (
                        <button
                          aria-label={`Elegir el ${r.label} entero`}
                          aria-pressed={selected?.row === i && selected.hour === null}
                          className={cn(
                            "relative min-h-0 rounded-sm text-start text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                            selected?.row === i && "font-medium text-foreground",
                          )}
                          key={r.key}
                          onClick={() => onRow?.(i)}
                          title={r.label}
                          type="button"
                        >
                          {j % every === 0 || selected?.row === i ? (
                            <span className="-translate-y-1/2 pointer-events-none absolute top-1/2 left-0 whitespace-nowrap text-[11px] tabular-nums leading-none">{r.label}</span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                  <svg aria-hidden className="block" height={Math.max(svgH, 0)} width={svgW}>
                    {slice.map((r, j) => {
                      const row = first + j;
                      return (
                        <motion.g
                          animate={{ opacity: 1 }}
                          initial={{ opacity: 0 }}
                          key={r.key}
                          transition={{ duration: reduce ? 0 : 0.3, delay: reduce ? 0 : Math.min(0.3, row * 0.012), ease: "easeOut" }}
                        >
                          {r.values.map((v, hour) => {
                            const lv = level(v);
                            return (
                              <rect
                                className="cursor-pointer transition-opacity duration-150 ease-out"
                                height={rowH}
                                key={hour}
                                onClick={() => tap(row, hour)}
                                onPointerEnter={(e) => e.pointerType === "mouse" && setActive({ row, hour })}
                                opacity={focusLevel !== null && focusLevel !== lv ? 0.22 : 1}
                                rx={radius}
                                // Trazo invisible: el área de toque cubre también el hueco entre cuadros.
                                stroke="transparent"
                                strokeWidth={GAP}
                                style={{ fill: fill(lv) }}
                                width={cellW}
                                x={hour * pitchX}
                                y={j * pitchY}
                              />
                            );
                          })}
                        </motion.g>
                      );
                    })}
                    {selected && inBlock(selected.row)
                      ? selected.hour === null
                        ? outline(0, local(selected.row) * pitchY, svgW, rowH)
                        : outline(selected.hour * pitchX, local(selected.row) * pitchY, cellW, rowH)
                      : null}
                    {shown && inBlock(shown.row) ? outline(shown.hour * pitchX, local(shown.row) * pitchY, cellW, rowH) : null}
                  </svg>
                </div>
              </div>
            );
          })}
        </div>
        <AnimatePresence>
          {shown ? (
            <motion.div
              animate={{ opacity: 1, scale: 1 }}
              className={cn(
                "pointer-events-none absolute z-10 whitespace-nowrap rounded-lg border bg-popover px-2.5 py-1.5 text-popover-foreground text-xs shadow-md/5",
                align === "center" && "-translate-x-1/2",
                align === "end" && "-translate-x-full",
                "-translate-y-full",
              )}
              exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }}
              initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }}
              style={{
                left: tipX + (align === "start" ? -cellW / 2 - 4 : align === "end" ? cellW / 2 + 4 : 0),
                top: tipY - 6,
                originX: align === "start" ? 0 : align === "end" ? 1 : 0.5,
                originY: 1,
              }}
              transition={{ duration: reduce ? 0 : 0.14, ease: [0.23, 1, 0.32, 1] }}
            >
              <div className="tabular-nums">
                <span className="font-medium">
                  {num.format(rows[shown.row].values[shown.hour])} {noun(rows[shown.row].values[shown.hour])}
                </span>
                <span className="text-muted-foreground">{`, ${rows[shown.row].label}, ${shown.hour} h`}</span>
              </div>
              {touched === `${shown.row}:${shown.hour}` ? (
                <div className="mt-0.5 text-muted-foreground">Toca otra vez para elegir</div>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
        <span aria-live="polite" className="sr-only">
          {announce}
        </span>
      </div>

      <footer className="mt-3 flex items-center justify-end gap-3 text-muted-foreground text-xs">
        <div className="flex items-center gap-1.5">
          <span>Menos</span>
          <div className="flex gap-0.5" onPointerLeave={() => setFocusLevel(null)}>
            {MIX.map((_, lv) => (
              <span
                aria-hidden
                className="size-2.5 rounded-[calc(var(--radius)*0.3)] transition-transform duration-150 ease-out hover:scale-125"
                key={lv}
                onPointerEnter={() => setFocusLevel(lv)}
                style={{ background: fill(lv) }}
              />
            ))}
          </div>
          <span>Más</span>
        </div>
      </footer>
      </div>
    </section>
  );
}
