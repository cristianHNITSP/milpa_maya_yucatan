"use client";;
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Tabs, TabsList, TabsTab } from "@/components/coss/tabs";
import { cn } from "@/lib/utils";

const CELL_W = 38;
const CELL_H = 30;
// Modo conteo (calendario por hora): celdas de al menos 44 px para el dedo.
const CELL_W_N = 44;
const CELL_H_N = 40;
const LABEL_W = 56;
const SIZE_W = 50;

function mulberry(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sampleCohorts() {
  const rand = mulberry(42);
  const weeks = ["Aug 24", "Aug 31", "Sep 7", "Sep 14", "Sep 21", "Sep 28", "Oct 5", "Oct 12", "Oct 19"];
  return weeks.map((label, i) => {
    const size = Math.round(980 + rand() * 420 + i * 24);
    const lift = 1 + i * 0.018;
    const retained = Array.from({ length: weeks.length - i }, (_, w) => {
      if (w === 0) return size;
      const curve = 0.2 + 0.3 * Math.exp(-(w - 1) / 2.4);
      return Math.round(size * Math.min(0.95, curve * lift * (0.93 + rand() * 0.14)));
    });
    return { label, size, retained };
  });
}

const defaultCohorts = sampleCohorts();

export function CohortGrid({
  title = "Retención por semana de registro",
  caption = "Usuarios activos cada semana tras registrarse",
  cohorts = defaultCohorts,
  periodPrefix = "S",
  periodName = "Semana",
  defaultMode = "percent",
  color = "var(--color-violet-500)",
  locale = "es-MX",
  className,
  // Modo conteo: cada celda es un número (no una tasa), sin fila de promedio ni
  // conmutador %/usuarios. Filas = `cohorts[i].label`, columnas = índices de `retained`.
  count = false,
  unit = "productos",
  headLabel = "Cohorte",
  sizeLabel = "Usuarios",
  columnLabel = (c) => `${periodPrefix}${c}`,
  cellTitle,          // (r, c, n) => texto del tooltip en modo conteo
  selected = null,    // { r, c } (c = null: fila entera) marcada como elegida
  onCell,             // (r, c) al tocar una celda
  onRow,              // (r) al tocar la etiqueta de la fila
  dense = false,      // denso: celdas de 24 px que llenan el ancho, sin número (va en el tooltip), horas cada 3
  action = null,      // en modo conteo: lo que va a la derecha del título (en vez del conmutador %/usuarios)
}) {
  const reduce = useReducedMotion();
  const wrapRef = useRef(null);
  const scrollRef = useRef(null);
  const [mode, setMode] = useState(count ? "count" : defaultMode);
  const cw = count ? CELL_W_N : CELL_W;
  const ch = dense ? 24 : count ? CELL_H_N : CELL_H;
  const [active, setActive] = useState(null);
  const [tip, setTip] = useState({ x: 0, y: 0 });
  const [announce, setAnnounce] = useState("");
  const [moreRight, setMoreRight] = useState(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const check = () => setMoreRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, []);
  const num = useMemo(() => new Intl.NumberFormat(locale), [locale]);

  const periods = Math.max(...cohorts.map((c) => c.retained.length));
  const avg = useMemo(
    () =>
      Array.from({ length: periods }, (_, p) => {
        let kept = 0;
        let base = 0;
        for (const c of cohorts) {
          if (c.retained[p] === undefined) continue;
          kept += c.retained[p];
          base += c.size;
        }
        return base ? kept / base : 0;
      }),
    [cohorts, periods],
  );

  const maxCount = Math.max(...cohorts.flatMap((co) => co.retained), 1);
  const rate = (r, c) => (count ? cohorts[r].retained[c] / maxCount : r === cohorts.length ? avg[c] : cohorts[r].retained[c] / (cohorts[r].size || 1));
  const has = (r, c) => (count ? cohorts[r].retained[c] !== undefined : r === cohorts.length ? avg[c] > 0 : cohorts[r].retained[c] !== undefined);
  const maxLater = Math.max(...cohorts.flatMap((co) => co.retained.slice(1).map((v) => v / (co.size || 1))), 0.01);
  const strength = (r, c) => (count ? rate(r, c) : c === 0 ? 1 : Math.min(1, rate(r, c) / maxLater));
  const label = (r, c) => {
    if (count) return cohorts[r].retained[c] > 0 ? String(cohorts[r].retained[c]) : "";
    if (mode === "percent") return `${Math.round(rate(r, c) * 100)}%`;
    if (r === cohorts.length) return `${Math.round(rate(r, c) * 100)}%`;
    const v = cohorts[r].retained[c];
    return v >= 10000 ? `${Math.round(v / 1000)}k` : num.format(v);
  };

  function describe(r, c) {
    if (count) return cellTitle ? cellTitle(r, c, cohorts[r].retained[c]) : `${cohorts[r].label}, ${columnLabel(c)}: ${cohorts[r].retained[c]} ${unit}`;
    if (r === cohorts.length) return `Promedio, ${periodName.toLowerCase()} ${c}: ${(avg[c] * 100).toFixed(1)}% retenido`;
    const co = cohorts[r];
    return `Cohorte ${co.label}, ${periodName.toLowerCase()} ${c}: ${num.format(co.retained[c])} de ${num.format(co.size)} activos, ${(rate(r, c) * 100).toFixed(1)}%`;
  }

  function placeAt(r, c) {
    const wrap = wrapRef.current;
    const scroller = scrollRef.current;
    const cell = wrap?.querySelector(`[data-cell="${r}-${c}"]`);
    if (!wrap || !cell || !scroller) return;
    const sb = scroller.getBoundingClientRect();
    let b = cell.getBoundingClientRect();
    const leftEdge = sb.left + LABEL_W + (count ? 0 : SIZE_W);
    if (b.left < leftEdge) scroller.scrollLeft -= leftEdge - b.left + 4;
    else if (b.right > sb.right) scroller.scrollLeft += b.right - sb.right + 4;
    b = cell.getBoundingClientRect();
    const a = wrap.getBoundingClientRect();
    setTip({ x: b.left - a.left + b.width / 2, y: b.top - a.top });
  }

  function onPointerMove(e) {
    const target = (e.target).closest("[data-cell]");
    if (!target || !wrapRef.current) {
      setActive(null);
      return;
    }
    const [r, c] = target.dataset.cell.split("-").map(Number);
    if (active?.r === r && active?.c === c) return;
    const a = wrapRef.current.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    setActive({ r, c });
    setTip({ x: b.left - a.left + b.width / 2, y: b.top - a.top });
  }

  function onKeyDown(e) {
    const cur = active ?? { r: 0, c: count ? 0 : 1 };
    let { r, c } = cur;
    if (e.key === "ArrowRight") c += 1;
    else if (e.key === "ArrowLeft") c -= 1;
    else if (e.key === "ArrowDown") r += 1;
    else if (e.key === "ArrowUp") r -= 1;
    else if (e.key === "Home") c = 0;
    else if (e.key === "End") c = periods - 1;
    else if (e.key === "Escape") return setActive(null);
    else if (count && (e.key === "Enter" || e.key === " ") && active) {
      e.preventDefault();
      return onCell?.(active.r, active.c);
    }
    else return;
    e.preventDefault();
    r = Math.max(0, Math.min(count ? cohorts.length - 1 : cohorts.length, r));
    c = Math.max(0, Math.min(periods - 1, c));
    while (c > 0 && !has(r, c)) c -= 1;
    setActive({ r, c });
    placeAt(r, c);
    setAnnounce(describe(r, c));
  }

  const cellBg = (s) =>
    `color-mix(in oklab, ${color} calc(8% + var(--lift) + ${s.toFixed(3)} * (72% - var(--lift))), var(--color-card))`;
  const rows = [...cohorts.map((c, i) => ({ key: c.label, i })), ...(count ? [] : [{ key: "avg", i: cohorts.length }])];
  const wrapW = wrapRef.current?.clientWidth ?? 480;
  const below = tip.y < 120;
  const tipAlign = tip.x < 110 ? "start" : tip.x > wrapW - 110 ? "end" : "center";
  const activeRate = active ? rate(active.r, active.c) : 0;
  const vsAvg = active && active.r < cohorts.length ? (activeRate - avg[active.c]) * 100 : null;

  return (
    <section
      aria-label={title}
      className={cn("w-full max-w-[540px] rounded-2xl [--lift:0%] dark:[--lift:14%] border bg-card p-5 text-card-foreground shadow-xs/5", className)}
    >
      <header className={cn("flex items-start justify-between gap-3", dense && "flex-wrap gap-y-2")}>
        <div className={cn("flex min-w-0 flex-col gap-0.5", dense && "min-w-[14rem] flex-1")}>
          <h3 className="font-medium text-sm">{title}</h3>
          <p className="text-pretty text-muted-foreground text-xs">{caption}</p>
        </div>
        {count ? action : <Tabs onValueChange={(v) => setMode(v)} value={mode}>
          <TabsList aria-label="Mostrar celdas como">
            <TabsTab className="px-2 text-muted-foreground text-xs sm:text-xs" value="percent">
              %
            </TabsTab>
            <TabsTab className="px-2 text-muted-foreground text-xs sm:text-xs" value="count">
              {sizeLabel}
            </TabsTab>
          </TabsList>
        </Tabs>}
      </header>

      <div className={cn("relative", dense ? "mt-2" : "mt-4")} ref={wrapRef}>
        <div
          aria-label={`${title}. Usa las flechas para moverte entre celdas.`}
          className="overflow-x-auto overscroll-x-contain rounded-lg outline-none ring-offset-2 ring-offset-card [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring"
          onBlur={() => setActive(null)}
          onFocus={(e) => {
            if (e.target === e.currentTarget && !active) {
              setActive({ r: 0, c: count ? 0 : 1 });
              requestAnimationFrame(() => placeAt(0, count ? 0 : 1));
            }
          }}
          onKeyDown={onKeyDown}
          onPointerLeave={() => setActive(null)}
          onPointerMove={onPointerMove}
          ref={scrollRef}
          role="application"
          tabIndex={0}
        >
          <div
            className={cn("grid gap-[3px] text-xs tabular-nums", dense ? "w-full min-w-[36rem]" : "w-max")}
            style={{ gridTemplateColumns: dense ? `${LABEL_W}px repeat(${periods}, minmax(0, 1fr))` : `${LABEL_W}px ${count ? "" : `${SIZE_W}px `}repeat(${periods}, ${cw}px)` }}
          >
            <div className="sticky left-0 z-[1] bg-card text-muted-foreground">{headLabel}</div>
            {count ? null : <div className="pe-2 text-right text-muted-foreground">{sizeLabel}</div>}
            {Array.from({ length: periods }, (_, c) => (
              <div
                className={cn("text-center text-muted-foreground", active?.c === c && "text-foreground")}
                key={c}
              >
                {dense && c % 3 !== 0 && active?.c !== c ? null : columnLabel(c)}
              </div>
            ))}

            {rows.map(({ key, i: r }) => {
              const isAvg = r === cohorts.length;
              const rowOn = active?.r === r;
              return (
                <div className="contents" key={key}>
                  {isAvg ? <div className="col-span-full my-1 h-px bg-border" /> : null}
                  <div
                    className={cn(
                      "sticky left-0 z-[1] flex items-center bg-card text-muted-foreground",
                      (rowOn || (count && selected?.r === r)) && "text-foreground",
                      count && selected?.r === r && selected.c == null && "font-medium",
                      count && onRow && "cursor-pointer",
                    )}
                    onClick={count && onRow ? () => onRow(r) : undefined}
                    onKeyDown={count && onRow ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onRow(r); } } : undefined}
                    role={count && onRow ? "button" : undefined}
                    tabIndex={count && onRow ? 0 : undefined}
                    style={{ height: ch }}
                  >
                    {isAvg ? "Promedio" : cohorts[r].label}
                  </div>
                  {count ? null : <div
                    className="flex items-center justify-end pe-2 text-muted-foreground"
                    style={{ height: ch }}
                  >
                    {isAvg ? num.format(Math.round(cohorts.reduce((s, c) => s + c.size, 0) / (cohorts.length || 1))) : num.format(cohorts[r].size)}
                  </div>}
                  {Array.from({ length: periods }, (_, c) => {
                    if (!has(r, c)) return <div key={c} />;
                    const s = c === 0 && !count ? 0 : strength(r, c);
                    const chosen = count && selected?.r === r && (selected.c == null || selected.c === c);
                    const empty = count && cohorts[r].retained[c] === 0;
                    const dim = active && active.r !== r && active.c !== c;
                    const on = active?.r === r && active?.c === c;
                    return (
                      <div className={cn(dim && "opacity-50")} key={c}>
                        <motion.div
                          animate={{ opacity: 1, scale: 1 }}
                          className={cn(
                            "relative flex items-center justify-center rounded-sm text-[11px]",
                            c === 0 && !count ? "text-muted-foreground" : "text-foreground",
                            isAvg && "font-medium",
                            count && onCell && "cursor-pointer",
                            chosen && "ring-2 ring-primary ring-offset-1 ring-offset-card font-medium",
                            on && "ring-2 ring-foreground ring-offset-1 ring-offset-card",
                          )}
                          data-cell={`${r}-${c}`}
                          onClick={count && onCell ? () => onCell(r, c) : undefined}
                          initial={{ opacity: 0, scale: 0.95 }}
                          style={{ height: ch, background: (c === 0 && !count) || empty ? "var(--color-muted)" : cellBg(s) }}
                          transition={{ duration: reduce ? 0 : 0.25, delay: reduce ? 0 : Math.min(0.4, (r + c) * 0.025), ease: [0.23, 1, 0.32, 1] }}
                        >
                          <AnimatePresence initial={false} mode="popLayout">
                            <motion.span
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: reduce ? 0 : -4 }}
                              initial={{ opacity: 0, y: reduce ? 0 : 4 }}
                              key={label(r, c)}
                              transition={{ duration: 0.15 }}
                            >
                              {dense ? null : label(r, c)}
                            </motion.span>
                          </AnimatePresence>
                        </motion.div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-card to-transparent transition-opacity duration-150",
            moreRight ? "opacity-100" : "opacity-0",
          )}
        />
        <AnimatePresence>
          {active ? (
            <motion.div
              animate={{ opacity: 1, scale: 1 }}
              className={cn(
                "pointer-events-none absolute z-10 w-max max-w-[240px] rounded-lg border bg-popover px-2.5 py-2 text-popover-foreground text-xs shadow-md/5",
                tipAlign === "center" && "-translate-x-1/2",
                tipAlign === "end" && "-translate-x-full",
                !below && "-translate-y-full",
              )}
              exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }}
              initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }}
              style={{
                left: tip.x + (tipAlign === "start" ? -12 : tipAlign === "end" ? 12 : 0),
                top: below ? tip.y + ch + 6 : tip.y - 6,
                originX: tipAlign === "start" ? 0 : tipAlign === "end" ? 1 : 0.5,
                originY: below ? 0 : 1,
              }}
              transition={{ duration: reduce ? 0 : 0.14, ease: [0.23, 1, 0.32, 1] }}
            >
              {count ? <div className="font-medium tabular-nums">{describe(active.r, active.c)}</div> : <>
              <div className="font-medium">
                {active.r === cohorts.length ? "Todas las cohortes" : `Se registraron la semana del ${cohorts[active.r].label}`}
                <span className="font-normal text-muted-foreground">, {periodName} {active.c}</span>
              </div>
              <div className="mt-1 text-muted-foreground tabular-nums">
                {active.r === cohorts.length ? (
                  <>
                    <span className="text-foreground">{(activeRate * 100).toFixed(1)}%</span> siguen activos en promedio
                  </>
                ) : (
                  <>
                    <span className="text-foreground">{num.format(cohorts[active.r].retained[active.c])}</span> of{" "}
                    {num.format(cohorts[active.r].size)} activos, {(activeRate * 100).toFixed(1)}%
                  </>
                )}
              </div>
              {vsAvg !== null && active.c > 0 ? (
                <div
                  className={cn(
                    "mt-0.5 tabular-nums",
                    vsAvg >= 2 ? "text-success-foreground" : vsAvg <= -2 ? "text-destructive-foreground" : "text-muted-foreground",
                  )}
                >
                  {vsAvg >= 0 ? "+" : "−"}
                  {Math.abs(vsAvg).toFixed(1)} pts sobre el promedio
                </div>
              ) : null}
              </>}
            </motion.div>
          ) : null}
        </AnimatePresence>
        <span aria-live="polite" className="sr-only">
          {announce}
        </span>
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-muted-foreground text-xs">
        {count ? <span /> : <span className="tabular-nums">
          {periodName} 4, retención{" "}
          <span className="font-medium text-foreground">{avg[4] !== undefined ? `${(avg[4] * 100).toFixed(1)}%` : "–"}</span>
        </span>}
        <div aria-hidden className="flex items-center gap-1.5">
          <span>{count ? "0" : "0%"}</span>
          <span className="h-1.5 w-20 rounded-full" style={{ background: `linear-gradient(to right, ${cellBg(0)}, ${cellBg(1)})` }} />
          <span className="tabular-nums">{count ? maxCount : `${Math.round(maxLater * 100)}%+`}</span>
        </div>
      </footer>
    </section>
  );
}
