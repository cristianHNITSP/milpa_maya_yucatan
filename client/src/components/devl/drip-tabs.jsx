"use client";;
import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// Líquido por movimiento, sin filtro: la gota es UNA sola, definida por sus dos bordes. El borde que va en la dirección del
// viaje llega primero (firme, sin rebasarse): la gota se estira de la pestaña vieja a la nueva; unos 110 ms después el
// de atrás la alcanza con poco amortiguamiento y rebota al llegar.
const FIRME = { type: "spring", stiffness: 900, damping: 60 };
const REBOTE = { type: "spring", stiffness: 380, damping: 24 }; // rebota ~10 % como la maqueta (con 18 dejaba la etiqueta fuera un instante)
const RETRASO_MS = 110;

export function DripTabs({
  items,
  value: valueProp,
  defaultValue,
  onValueChange,
  className,
  // SIMDES: en fila, no en columna. La gota se mueve y se estira de lado, y la posición se
  // mide DENTRO de la lista (offsetLeft), no en la pantalla: por eso no le afecta que la
  // página esté desplazada ni que la barra sea pegajosa, que es lo que hacía que el
  // subrayado de Mi perfil llegara en diagonal cuando se había bajado un poco.
  orientation = "vertical",
  "aria-label": ariaLabel = "Sections"
}) {
  const fila = orientation === "horizontal";
  const reduce = useReducedMotion();
  const [internal, setInternal] = useState(defaultValue ?? items[0]?.value);
  const value = valueProp ?? internal;
  const listRef = useRef(null);
  const tabRefs = useRef(new Map());
  const ready = useRef(false);

  // `ini`/`fin` son "a lo largo": en fila, el borde izquierdo y el derecho.
  const ini = useMotionValue(0);
  const fin = useMotionValue(0);
  const gotaY = useTransform(() => Math.min(ini.get(), fin.get()));
  const gotaH = useTransform(() => Math.abs(fin.get() - ini.get()));
  const centroPrevio = useRef(null);
  const retraso = useRef(undefined);
  useEffect(() => () => clearTimeout(retraso.current), []);

  const place = useCallback(
    (instant) => {
      const el = value ? tabRefs.current.get(value) : undefined;
      if (!el) return;
      const desde = fila ? el.offsetLeft : el.offsetTop;
      const hasta = desde + (fila ? el.offsetWidth : el.offsetHeight);
      const centro = (desde + hasta) / 2;
      clearTimeout(retraso.current);
      if (instant) {
        ini.jump(desde);
        fin.jump(hasta);
        // SIMDES: la gota (derivada con useTransform) también, sin esperar al cuadro siguiente. Ese
        // cuadro lo cancela `motion` al limpiar el efecto (StrictMode monta, limpia y vuelve a
        // montar), y la segunda colocación anima a los MISMOS números, así que nada vuelve a
        // avisar: la pastilla quedaba en 0 px al llegar a la página hasta tocar otra pestaña.
        gotaY.jump(desde);
        gotaH.jump(hasta - desde);
      } else {
        const dir = Math.sign(centro - (centroPrevio.current ?? centro));
        const delante = dir >= 0 ? [fin, hasta] : [ini, desde];
        const detras = dir >= 0 ? [ini, desde] : [fin, hasta];
        animate(delante[0], delante[1], FIRME);
        if (dir === 0) animate(detras[0], detras[1], FIRME);
        else retraso.current = setTimeout(() => animate(detras[0], detras[1], REBOTE), RETRASO_MS);
      }
      centroPrevio.current = centro;
    },
    [fila, value, ini, fin, gotaY, gotaH],
  );

  useLayoutEffect(() => {
    place(!ready.current || !!reduce);
    ready.current = true;
  }, [place, reduce]);

  const placeRef = useRef(place);
  useLayoutEffect(() => {
    placeRef.current = place;
  }, [place]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // SIMDES: se observa la lista Y cada pestaña. Mirando solo la lista, una pestaña que
    // cambiaba de ancho sin mover la lista (llega su cuenta: «en calma» pasa a «4», o
    // aparece el «64» de Seguridad) dejaba la gota con el tamaño viejo, encimada sobre
    // la pestaña de al lado.
    const medida = () => [list, ...tabRefs.current.values()].map((e) => `${e.offsetLeft},${e.offsetTop},${e.offsetWidth}x${e.offsetHeight}`).join("|");
    let size = medida();
    const ro = new ResizeObserver(() => {
      const next = medida();
      if (next === size) return;
      size = next;
      placeRef.current(true);
    });
    ro.observe(list);
    for (const el of tabRefs.current.values()) ro.observe(el);
    return () => ro.disconnect();
  }, [items.length]);

  const change = (next) => {
    if (valueProp === undefined) setInternal(next);
    onValueChange?.(next);
  };

  return (
    <TabsPrimitive.Root
      className={cn("@container/drip-tabs flex w-full overflow-hidden rounded-2xl border bg-card shadow-xs/5", fila && "flex-col", className)}
      onValueChange={(v) => change(v)}
      orientation={orientation}
      value={value}
    >
      <TabsPrimitive.List
        aria-label={ariaLabel}
        className={cn("relative isolate flex shrink-0 gap-0.5 p-2", fila ? "border-b" : "flex-col border-r")}
        ref={listRef}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 [--drip-fill:color-mix(in_srgb,var(--color-foreground)_7%,var(--color-card))] dark:[--drip-fill:color-mix(in_srgb,var(--color-foreground)_10%,var(--color-card))]"
        >
          {fila
            ? <motion.span className="absolute inset-y-2 left-0 rounded-lg bg-(--drip-fill)" style={{ x: gotaY, width: gotaH }} />
            : <motion.span className="absolute inset-x-2 top-0 rounded-lg bg-(--drip-fill)" style={{ y: gotaY, height: gotaH }} />}
        </span>
        {items.map((item) => (
          <TabsPrimitive.Tab
            className={cn(
              "relative flex h-9 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded-lg px-2.5 font-medium text-muted-foreground text-sm outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
              "data-active:text-foreground",
            )}
            key={item.value}
            ref={(el) => {
              if (el) tabRefs.current.set(item.value, el);
              else tabRefs.current.delete(item.value);
            }}
            value={item.value}
          >
            {item.icon}
            {/* SIMDES: en fila, angosta y con más de tres, solo la elegida dice su nombre; las demás,
                su icono (y el nombre para el lector de pantalla). Así cinco caben sin desplazarse. */}
            <span className={fila ? (item.value === value || !item.icon || items.length <= 3 ? undefined : "sr-only @[34rem]/drip-tabs:not-sr-only") : "sr-only @[26rem]/drip-tabs:not-sr-only"}>{item.label}</span>
          </TabsPrimitive.Tab>
        ))}
      </TabsPrimitive.List>
      {items.some((i) => i.content) && items.map((item) => (
        <TabsPrimitive.Panel className="min-w-0 flex-1 p-4 outline-none" key={item.value} value={item.value}>
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            initial={{ opacity: 0, y: 3 }}
            transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1], y: reduce ? { duration: 0 } : undefined }}
          >
            {item.content}
          </motion.div>
        </TabsPrimitive.Panel>
      ))}
    </TabsPrimitive.Root>
  );
}
