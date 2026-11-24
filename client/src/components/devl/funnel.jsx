"use client";

import { ArrowDownRightIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { Tabs, TabsList, TabsTab } from "@/components/coss/tabs";
import { cn } from "@/lib/utils";
import { resortes } from "@/lib/resortes"

/**
 * El «Funnel» de devl.dev (registry/items/funnel), en JSX. Cada barra guarda un fantasma rayado de
 * lo que tenía el paso anterior: la caída se lee de un vistazo.
 *
 * SIMDES:
 *   · `onPaso(i)` y `onCaida(i)`: tocar una barra o su tramo rayado (lo que se quedó en ese paso)
 *     filtra; `activo` = { tipo: 'paso'|'caida', i } se queda resaltado.
 *   · `sinCabecera`: la tarjeta de fuera ya pone el título; queda solo el «Cuenta | %».
 *   · `caidaLabel(i)`: cómo se llama lo que se quedó en el paso i (va en la ayuda y el pie).
 *   · `compacto`: cada paso en UN renglón (número, nombre, barra, cifra y su %), sin el cambio
 *     Cuenta | %: para tarjetas de media columna.
 *   · Textos en español; sin el reparto por canal de la demo.
 */
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const TIP_W = 216;

function RollingNumber({ text, className }) {
  const reduce = useReducedMotion();
  let d = 0;
  let o = 0;
  const glyphs = [...text]
    .reverse()
    .map((ch) => {
      const isDigit = ch >= "0" && ch <= "9";
      return { ch, key: isDigit ? `d${d++}` : `s${o++}${ch}`, digit: isDigit ? Number(ch) : null };
    })
    .reverse();
  return (
    <span className={cn("relative inline-flex whitespace-nowrap tabular-nums leading-none", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex [--row:1.15em]">
        {glyphs.map((g) =>
          g.digit === null ? (
            <span className="inline-block h-(--row) leading-(--row)" key={g.key}>{g.ch}</span>
          ) : (
            <span className="relative inline-block h-(--row) overflow-hidden" key={g.key}
              style={{ maskImage: "linear-gradient(transparent, black 18%, black 82%, transparent)" }}>
              <span className="invisible block leading-(--row)">0</span>
              <motion.span animate={{ y: `${-g.digit * 10}%` }} className="absolute inset-x-0 top-0 flex flex-col items-center" initial={false}
                transition={reduce ? { duration: 0 } : resortes.suave}>
                {DIGITS.map((n) => <span className="block h-(--row) leading-(--row)" key={n}>{n}</span>)}
              </motion.span>
            </span>
          ),
        )}
      </span>
    </span>
  );
}

export function Funnel({
  title = "Embudo",
  steps = [],
  defaultMode = "count",
  locale = "es-MX",
  onPaso,
  onCaida,
  activo = null,
  caidaLabel = () => "Se quedaron aquí",
  sinCabecera = false,
  compacto = false,
  className,
}) {
  const reduce = useReducedMotion();
  const listRef = useRef(null);
  const rowRefs = useRef([]);
  const [mode, setMode] = useState(defaultMode);
  const [active, setActive] = useState(null);
  const [tip, setTip] = useState({ x: 0, y: 0, above: false });

  const num = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const pct = (v, digits = 0) => `${(v * 100).toFixed(digits)} %`;
  const top = steps[0]?.value || 1;
  const drops = steps.map((s, i) => (i === 0 ? 0 : 1 - s.value / (steps[i - 1].value || 1)));
  const worst = drops.reduce((w, d, i) => (d > drops[w] ? i : w), 1);

  function show(i) {
    setActive(i);
    const row = rowRefs.current[i];
    const list = listRef.current;
    if (!row || !list) return;
    const bar = (steps[i].value / top) * list.clientWidth;
    const below = row.offsetTop + row.offsetHeight / 2 < list.clientHeight * 0.6;
    setTip({ x: Math.max(0, Math.min(bar - 24, list.clientWidth - TIP_W)), y: below ? row.offsetTop + row.offsetHeight + 8 : row.offsetTop - 8, above: !below });
  }
  function onKeyDown(e, i) {
    const next = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? steps.length - 1 : null;
    if (e.key === "Escape") setActive(null);
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPaso?.(i); return; }
    if (next === null || next < 0 || next >= steps.length) return;
    e.preventDefault();
    rowRefs.current[next]?.focus();
  }
  const step = active === null ? null : steps[active];
  const hayFiltro = activo !== null;

  if (steps.length === 0) return <p className={cn("py-6 text-center text-muted-foreground text-xs", className)}>Aún no hay nadie en este embudo.</p>;

  return (
    <section aria-label={title} className={cn("flex w-full flex-col", className)}>
      {!compacto && <div className={cn("flex items-center justify-end", sinCabecera ? "-mt-1 mb-2" : "mb-4")}>
        <Tabs onValueChange={setMode} value={mode}>
          <TabsList aria-label="Ver como">
            <TabsTab className="px-2 text-xs sm:text-xs" value="count">Cuenta</TabsTab>
            <TabsTab className="px-2 text-xs sm:text-xs" value="percent">%</TabsTab>
          </TabsList>
        </Tabs>
      </div>}

      <div className="relative">
        <ol aria-label={`${title}, pasos`} className={cn("flex flex-col", compacto ? "gap-0.5" : "gap-2")} onPointerLeave={() => setActive(null)} ref={listRef}>
          {steps.map((s, i) => {
            const share = s.value / top;
            const prevShare = i === 0 ? share : steps[i - 1].value / top;
            const lost = i === 0 ? 0 : steps[i - 1].value - s.value;
            const pasoOn = activo?.tipo === "paso" && activo.i === i;
            const caidaOn = activo?.tipo === "caida" && activo.i === i;
            const dim = (active !== null && active !== i) || (hayFiltro && !pasoOn && !caidaOn);
            const value = mode === "count" ? num.format(s.value) : pct(share);
            const etiquetaCaida = mode === "count" ? num.format(lost) : pct(drops[i]);
            const ancha = (prevShare - share) * 100 > 16;
            return (
              <li aria-label={`${i + 1}. ${s.label}: ${num.format(s.value)}, ${pct(share)}${i ? `; ${num.format(lost)} se quedaron en el paso anterior` : ""}. Enter para filtrar.`}
                className="group/step relative cursor-pointer rounded-lg outline-none ring-offset-4 ring-offset-card focus-visible:ring-2 focus-visible:ring-ring"
                key={s.id} onBlur={() => setActive(null)} onFocus={() => show(i)} onKeyDown={(e) => onKeyDown(e, i)} onPointerEnter={() => show(i)}
                onClick={() => onPaso?.(i)} ref={(el) => { rowRefs.current[i] = el; }} tabIndex={0}>
                <div className={cn(compacto ? "grid h-7 grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5rem] items-center gap-3" : "contents")}>
                <div className={cn("flex items-baseline justify-between gap-3 transition-opacity duration-150", compacto ? "text-sm" : "mb-1 text-xs", dim && "opacity-50")}>
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="w-3 shrink-0 text-muted-foreground text-xs tabular-nums">{i + 1}</span>
                    <span className={cn("truncate", !compacto && "font-medium", pasoOn && "underline decoration-2 underline-offset-4")}>{s.label}</span>
                  </span>
                  {!compacto && <RollingNumber className="shrink-0 font-medium" text={value} />}
                </div>
                <div className={cn("relative", compacto ? "h-3" : "ms-5 h-4")}>
                  {i > 0 && lost > 0 ? (
                    <motion.button type="button" aria-label={`${caidaLabel(i)}: ${num.format(lost)}. Toca para filtrar.`} aria-pressed={caidaOn}
                      onClick={(e) => { e.stopPropagation(); onCaida?.(i); }}
                      animate={{ opacity: 1 }} initial={{ opacity: 0 }}
                      className={cn("absolute inset-y-0 flex items-center justify-end rounded-e-md pe-1.5 outline-none transition-[opacity,box-shadow] duration-150 hover:shadow-[inset_0_0_0_1px_var(--color-border)] focus-visible:ring-2 focus-visible:ring-ring",
                        dim && !caidaOn && "opacity-40", caidaOn && "shadow-[inset_0_0_0_1.5px_var(--color-ring)]")}
                      style={{ left: `${share * 100}%`, width: `${(prevShare - share) * 100}%`,
                        backgroundImage: "repeating-linear-gradient(135deg, color-mix(in oklab, var(--color-foreground) 16%, transparent) 0 1px, transparent 1px 5px)" }}
                      transition={{ duration: reduce ? 0 : 0.25, delay: reduce ? 0 : 0.35 + i * 0.04 }}>
                      {ancha ? (
                        <span className={cn("inline-flex items-center gap-0.5 rounded-sm bg-card/90 px-1 text-[11px] tabular-nums leading-4", i === worst ? "text-destructive-foreground" : "text-muted-foreground")}>
                          <ArrowDownRightIcon className="size-3" />{etiquetaCaida}
                        </span>
                      ) : null}
                    </motion.button>
                  ) : null}
                  <motion.div animate={{ clipPath: `inset(0 0% 0 0 round ${i === 0 ? "6px" : "6px 0 0 6px"})` }}
                    className={cn("absolute inset-y-0 left-0 bg-primary transition-opacity duration-150", i === 0 || lost === 0 ? "rounded-md" : "rounded-s-md", dim && !pasoOn && "opacity-40")}
                    initial={{ clipPath: `inset(0 100% 0 0 round ${i === 0 ? "6px" : "6px 0 0 6px"})` }}
                    style={{ width: `${Math.max(share * 100, s.value ? 1.5 : 0)}%` }}
                    transition={reduce ? { duration: 0 } : { duration: 0.5, delay: i * 0.04, ease: [0.23, 1, 0.32, 1] }} />
                  {i > 0 && lost > 0 && !ancha ? (
                    <span className={cn("pointer-events-none absolute top-1/2 inline-flex -translate-y-1/2 items-center gap-0.5 ps-1.5 text-[11px] tabular-nums", i === worst ? "text-destructive-foreground" : "text-muted-foreground")}
                      style={{ left: `${prevShare * 100}%` }}>
                      <ArrowDownRightIcon className="size-3" />{etiquetaCaida}
                    </span>
                  ) : null}
                </div>
                {compacto && (
                  <span className={cn("flex items-baseline justify-end gap-1.5 text-xs tabular-nums transition-opacity", dim && "opacity-50")}>
                    <RollingNumber className="font-medium text-sm" text={num.format(s.value)} />
                    <span className="w-11 text-right text-muted-foreground">{Math.round(share * 100)} %</span>
                  </span>
                )}
                </div>
              </li>
            );
          })}
        </ol>

        <AnimatePresence>
          {step && active !== null ? (
            <motion.div animate={{ opacity: 1, scale: 1 }}
              className={cn("pointer-events-none absolute z-10 rounded-xl border bg-popover p-3 text-popover-foreground text-xs shadow-lg/5", tip.above && "-translate-y-full")}
              exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.1 } }} initial={{ opacity: 0, scale: reduce ? 1 : 0.96 }}
              style={{ width: TIP_W, left: tip.x, top: tip.y, originX: 0, originY: tip.above ? 1 : 0 }}
              transition={{ duration: reduce ? 0 : 0.14, ease: [0.23, 1, 0.32, 1] }}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium">{step.label}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">Paso {active + 1}</span>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 tabular-nums">
                <div className="rounded-lg bg-muted px-2 py-1.5">
                  <div className="text-muted-foreground">{active ? "Siguieron" : "Son"}</div>
                  <div className="font-medium">{active ? pct(1 - drops[active]) : num.format(step.value)}</div>
                </div>
                <div className="rounded-lg bg-muted px-2 py-1.5">
                  <div className="truncate text-muted-foreground">{active ? "Se quedaron" : "Del total"}</div>
                  <div className={cn("font-medium", active === worst && "text-destructive-foreground")}>{active ? num.format(steps[active - 1].value - step.value) : "100 %"}</div>
                </div>
              </div>
              {active && steps[active - 1].value > step.value ? <p className="mt-2 text-muted-foreground">Lo rayado: {caidaLabel(active).toLowerCase()}. Tócalo para verlas.</p> : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {steps.length > 1 && drops[worst] > 0 ? (
        <footer className="mt-auto flex items-center gap-1.5 pt-3 text-muted-foreground text-xs">
          <span className="inline-block size-2 shrink-0 rounded-full bg-destructive" />
          <span className="shrink-0">La mayor caída:</span>
          <span className="truncate font-medium text-foreground">{caidaLabel(worst)}</span>
          <span className="shrink-0 tabular-nums">({pct(drops[worst])})</span>
        </footer>
      ) : null}
    </section>
  );
}
