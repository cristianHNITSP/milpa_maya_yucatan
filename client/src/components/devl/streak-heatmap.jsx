"use client";
/* Streak Heatmap de devl.dev (https://devl.dev/r/streak-heatmap.json), adaptado a SIMDES:
 * solo la rejilla de cuadritos, SIN las tarjetas de racha (racha actual, más larga, mejor día).
 *
 * El original es un año de días (semanas × días de la semana). Aquí las columnas son días (el más
 * reciente a la derecha) y las filas las 24 horas, más una fila de arriba con el total del día:
 * el alto no cambia con 7, 14 o 30 días, solo el ancho. Del original se conservan el tamaño de
 * celda calculado del ancho (con tope), los cinco niveles por cuantiles con color-mix, el recorrido
 * con flechas, el tooltip, el desvanecido al desplazar y la leyenda «Menos / Más».
 *
 * columns: [{ key, label, tick?, values: number[24] }] del más viejo al más nuevo.
 * selected: { col, row } (row = null: el día entero). onCell(col, row), onColumn(col). */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const GAP = 2;
const LABEL_W = 28;
const HEAD_H = 16;
const TOTAL_GAP = 6; // separa la fila del total del día de las horas
const HOURS = 24;
const FIT = 30; // la celda se mide como si siempre hubiera 30 días: con 7 o 14 no crece y el alto no cambia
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
  columns = [],
  color = "var(--chart-1)",
  unit = ["producto", "productos"],
  totalLabel = "Día",
  hourTicks = [0, 6, 12, 18],
  selected = null,
  onCell,
  onColumn,
  className,
}) {
  const reduce = useReducedMotion();
  const scrollRef = useRef(null);
  const sectionRef = useRef(null);
  // Táctil: los cuadritos miden 8 a 12 px. El primer toque solo señala (tooltip); el segundo en el mismo cuadro elige.
  const pointerType = useRef("mouse");
  const touched = useRef(null);
  const [width, setWidth] = useState(560);
  const [active, setActive] = useState(null); // { col, row } (row = -1: total del día)
  const [focusLevel, setFocusLevel] = useState(null);
  const [announce, setAnnounce] = useState("");
  const [scrollX, setScrollX] = useState(0);

  // Se mide la tarjeta, no la rejilla: la rejilla toma el ancho de sus cuadritos y se retroalimentaría.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width - LABEL_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Como el original: arranca mostrando lo más reciente (a la derecha).
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [columns.length]);

  const model = useMemo(() => {
    const totals = columns.map((c) => c.values.reduce((a, b) => a + b, 0));
    return { totals, hourLevel: levelsFor(columns.flatMap((c) => c.values)), dayLevel: levelsFor(totals) };
  }, [columns]);

  const cols = columns.length;
  const cell = Math.max(8, Math.min(12, (width + GAP) / Math.max(cols, FIT) - GAP));
  const pitch = cell + GAP;
  const radius = Math.max(2, Math.round(cell / 4));
  const yOf = (row) => (row < 0 ? HEAD_H : HEAD_H + pitch + TOTAL_GAP + row * pitch);
  const svgW = cols * pitch - GAP;
  const svgH = yOf(HOURS - 1) + cell;

  const noun = (n) => (n === 1 ? unit[0] : unit[1]);
  const num = new Intl.NumberFormat("es-MX");
  const fill = (level) =>
    level === 0
      ? "color-mix(in oklab, var(--color-foreground) 7%, var(--color-card))"
      : `color-mix(in oklab, ${color} ${MIX[level]}%, var(--color-card))`;
  const countOf = (col, row) => (row < 0 ? model.totals[col] : columns[col].values[row]);
  const levelOf = (col, row) => (row < 0 ? model.dayLevel(model.totals[col]) : model.hourLevel(columns[col].values[row]));
  const describe = (col, row) =>
    `${num.format(countOf(col, row))} ${noun(countOf(col, row))}, ${columns[col].label}${row < 0 ? ", todo el día" : `, ${row} h`}`;

  function move(col, row) {
    const c = Math.max(0, Math.min(cols - 1, col));
    const r = Math.max(-1, Math.min(HOURS - 1, row));
    setActive({ col: c, row: r });
    setAnnounce(describe(c, r));
    const el = scrollRef.current;
    if (el) {
      const x = c * pitch;
      if (x < el.scrollLeft) el.scrollLeft = x - pitch;
      else if (x + pitch > el.scrollLeft + el.clientWidth) el.scrollLeft = x + pitch * 2 - el.clientWidth;
    }
  }
  const choose = (col, row) => (row < 0 ? onColumn?.(col) : onCell?.(col, row));
  function tap(col, row) {
    const key = `${col}:${row}`;
    if (pointerType.current !== "touch" || touched.current === key) {
      touched.current = null;
      return choose(col, row);
    }
    touched.current = key;
    setActive({ col, row });
  }

  function onKeyDown(e) {
    const cur = active ?? { col: cols - 1, row: -1 };
    if (e.key === "Escape") return setActive(null);
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return choose(cur.col, cur.row);
    }
    const map = {
      ArrowRight: [cur.col + 1, cur.row],
      ArrowLeft: [cur.col - 1, cur.row],
      ArrowDown: [cur.col, cur.row + 1],
      ArrowUp: [cur.col, cur.row - 1],
      Home: [0, cur.row],
      End: [cols - 1, cur.row],
    };
    if (!(e.key in map)) return;
    e.preventDefault();
    move(...map[e.key]);
  }

  // Si la rejilla se encoge (30 → 7 días) con algo señalado, ese cuadro ya no existe.
  const shown = active && active.col < cols ? active : null;
  const tipX = shown ? shown.col * pitch + cell / 2 : 0;
  const tipY = shown ? yOf(shown.row) : 0;
  const visibleX = LABEL_W + tipX - scrollX;
  const align = visibleX < 90 ? "start" : visibleX > LABEL_W + width - 90 ? "end" : "center";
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
      <div className="relative mt-4 flex">
        <svg aria-hidden className="block shrink-0" height={svgH} width={LABEL_W}>
          <text className="fill-muted-foreground text-[10px]" dominantBaseline="central" x={0} y={yOf(-1) + cell / 2}>
            {totalLabel}
          </text>
          {hourTicks.map((h) => (
            <text className="fill-muted-foreground text-[10px] tabular-nums" dominantBaseline="central" key={h} x={0} y={yOf(h) + cell / 2}>
              {`${h} h`}
            </text>
          ))}
        </svg>
        <div
          aria-label={`${title}. Usa las flechas para moverte y Enter para elegir.`}
          className="-m-[3px] min-w-0 flex-1 overflow-x-auto overscroll-x-contain rounded-md p-[3px] outline-none ring-offset-2 ring-offset-card [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring"
          onBlur={() => setActive(null)}
          onFocus={(e) => e.target === e.currentTarget && active === null && cols && move(cols - 1, -1)}
          onKeyDown={onKeyDown}
          onPointerDown={(e) => { pointerType.current = e.pointerType; }}
          onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          onScroll={(e) => setScrollX(e.currentTarget.scrollLeft)}
          ref={scrollRef}
          role="application"
          tabIndex={0}
        >
          <svg aria-hidden className="block" height={svgH} width={Math.max(svgW, 0)}>
            {columns.map((c, col) =>
              // Sin rótulo si no cabe a la izquierda («30 nov» mide unos 30 px): el SVG lo recortaría.
              c.tick && col * pitch + cell >= 30 ? (
                <text className="fill-muted-foreground text-[10px]" key={`t-${c.key}`} textAnchor="end" x={col * pitch + cell} y={10}>
                  {c.tick}
                </text>
              ) : null,
            )}
            {columns.map((c, col) => (
              <motion.g
                animate={{ opacity: 1 }}
                initial={{ opacity: 0 }}
                key={c.key}
                transition={{ duration: reduce ? 0 : 0.3, delay: reduce ? 0 : Math.min(0.45, col * 0.012), ease: "easeOut" }}
              >
                {[-1, ...c.values.keys()].map((row) => {
                  const level = levelOf(col, row);
                  return (
                    <rect
                      className="cursor-pointer transition-opacity duration-150 ease-out"
                      height={cell}
                      key={row}
                      onClick={() => tap(col, row)}
                      onPointerEnter={(e) => e.pointerType === "mouse" && setActive({ col, row })}
                      opacity={focusLevel !== null && focusLevel !== level ? 0.22 : 1}
                      rx={radius}
                      style={{ fill: fill(level) }}
                      width={cell}
                      x={col * pitch}
                      y={yOf(row)}
                    />
                  );
                })}
              </motion.g>
            ))}
            {selected && selected.col >= 0 && selected.col < cols
              ? selected.row === null
                ? outline(selected.col * pitch, yOf(-1), cell, svgH - yOf(-1))
                : outline(selected.col * pitch, yOf(selected.row), cell, cell)
              : null}
            {shown ? outline(tipX - cell / 2, tipY, cell, cell) : null}
          </svg>
        </div>
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 w-5 bg-linear-to-r from-card to-transparent transition-opacity duration-150",
            scrollX > 2 ? "opacity-100" : "opacity-0",
          )}
          style={{ left: LABEL_W }}
        />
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
                left: visibleX + (align === "start" ? -cell / 2 - 4 : align === "end" ? cell / 2 + 4 : 0),
                top: tipY - 8,
                originX: align === "start" ? 0 : align === "end" ? 1 : 0.5,
                originY: 1,
              }}
              transition={{ duration: reduce ? 0 : 0.14, ease: [0.23, 1, 0.32, 1] }}
            >
              <div className="tabular-nums">
                <span className="font-medium">
                  {num.format(countOf(shown.col, shown.row))} {noun(countOf(shown.col, shown.row))}
                </span>
                <span className="text-muted-foreground">
                  {", "}
                  {columns[shown.col].label}
                  {shown.row < 0 ? ", todo el día" : `, ${shown.row} h`}
                </span>
              </div>
              {touched.current === `${shown.col}:${shown.row}` ? (
                <div className="mt-0.5 text-muted-foreground">Toca otra vez para elegir</div>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
        <span aria-live="polite" className="sr-only">
          {announce}
        </span>
      </div>

      <footer className="mt-3 flex items-center justify-end gap-1.5 text-muted-foreground text-xs">
        <span>Menos</span>
        <div className="flex gap-0.5" onPointerLeave={() => setFocusLevel(null)}>
          {MIX.map((_, level) => (
            <span
              aria-hidden
              className="size-2.5 rounded-[calc(var(--radius)*0.3)] transition-transform duration-150 ease-out hover:scale-125"
              key={level}
              onPointerEnter={() => setFocusLevel(level)}
              style={{ background: fill(level) }}
            />
          ))}
        </div>
        <span>Más</span>
      </footer>
      </div>
    </section>
  );
}
