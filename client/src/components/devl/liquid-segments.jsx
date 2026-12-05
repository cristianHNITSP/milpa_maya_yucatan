"use client";;
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { resortes } from "@/lib/resortes";

// El borde delantero: firme y sin rebasarse. El trasero: poco amortiguamiento, rebota al llegar.
const FIRME = { type: "spring", stiffness: 900, damping: 60 };
const REBOTE = { type: "spring", stiffness: 380, damping: 24 }; // rebota ~10 % como la maqueta (con 18 dejaba la etiqueta fuera un instante)
const RETRASO_MS = 110;

export function LiquidSegments(
  {
    options,
    value: valueProp,
    defaultValue,
    onValueChange,
    size = "default",
    fullWidth = false,
    // SIMDES: solo el icono (la etiqueta queda para lectores de pantalla y como título al pasar el dedo): con texto
    // grande o poco ancho las etiquetas no caben y desbordaban; el icono siempre cabe.
    iconOnly = false,
    className,
    "aria-label": ariaLabel = "Options"
  }
) {
  const [inner, setInner] = useState(defaultValue ?? options[0]?.value);
  const value = valueProp ?? inner;
  // SIMDES: `value={null}` = ninguna elegida (p. ej. dos filas que eligen UN valor entre las dos):
  // sin píldora y sin texto resaltado.
  const ninguno = valueProp === null;
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const reduce = useReducedMotion();
  // Las opciones que llegan DESPUÉS del primer cuadro brotan (resorte de la gota); las del arranque ya están.
  const montado = useRef(false);
  useEffect(() => { montado.current = true; }, []);

  const trackRef = useRef(null);
  const buttonRefs = useRef([]);
  const [rects, setRects] = useState([]);
  const [trackWidth, setTrackWidth] = useState(0);
  const drag = useRef(null);
  const suppressClick = useRef(false);
  const [dragX, setDragX] = useState(null);

  const measure = useCallback(() => {
    setRects(buttonRefs.current.map((b) => (b ? { x: b.offsetLeft, w: b.offsetWidth } : { x: 0, w: 0 })));
    setTrackWidth(trackRef.current?.offsetWidth ?? 0);
  }, []);

  useLayoutEffect(() => {
    measure();
    const track = trackRef.current;
    if (!track) return;
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    for (const b of buttonRefs.current) if (b) observer.observe(b);
    return () => observer.disconnect();
  }, [measure, options.length]);

  const select = (index) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (valueProp === undefined) setInner(option.value);
    onValueChange?.(option.value);
  };

  const nearestIndex = (x) => {
    let best = selectedIndex;
    let bestDistance = Number.POSITIVE_INFINITY;
    rects.forEach((r, i) => {
      if (options[i]?.disabled) return;
      const d = Math.abs(r.x + r.w / 2 - x);
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    });
    return best;
  };

  // SIMDES: + scrollLeft: si la propia barra se desplaza de lado, los centros (offsetLeft) van en
  // coordenadas de su contenido, no de lo visible (con la barra corrida elegía el de la orilla).
  const localX = (event) => {
    const t = trackRef.current;
    return t ? event.clientX - t.getBoundingClientRect().left + t.scrollLeft : 0;
  };

  // SIMDES: con el dedo, el arrastre de la píldora solo empieza donde el navegador NO se queda el
  // gesto de lado: sobre la píldora elegida (lleva `touch-pan-y`) o en una barra que no se desplaza
  // de lado. Si no, el navegador desplaza la tira, manda `pointercancel` (a veces con clientX = 0) y
  // la píldora brincaba al dedo y luego al primero o al último.
  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    suppressClick.current = false;
    const enPildora = !ninguno && event.target.closest?.("button") === buttonRefs.current[selectedIndex];
    const ladoLibre = !/pan-x|auto|manipulation/.test(getComputedStyle(event.currentTarget).touchAction);
    if (event.pointerType !== "mouse" && !enPildora && !ladoLibre) { drag.current = null; return; }
    drag.current = { startX: event.clientX, moved: false };
  };

  const onPointerMove = (event) => {
    const state = drag.current;
    if (!state) return;
    if (!state.moved && Math.abs(event.clientX - state.startX) > 4) {
      state.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (state.moved) setDragX(localX(event));
  };

  const endDrag = (event) => {
    const state = drag.current;
    drag.current = null;
    if (!state?.moved) return;
    suppressClick.current = true;
    select(nearestIndex(localX(event)));
    setDragX(null);
  };
  // SIMDES: un gesto CANCELADO (el navegador se quedó con él) no elige nada: la píldora vuelve a su
  // sitio. Antes elegía con el clientX del cancel, que en WebKit/Chrome puede llegar en 0.
  const cancelDrag = () => {
    drag.current = null;
    setDragX(null);
  };

  const onKeyDown = (event, index) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    let next = index;
    if (step) {
      for (let i = 1; i <= options.length; i++) {
        const candidate = (index + step * i + options.length) % options.length;
        if (!options[candidate]?.disabled) {
          next = candidate;
          break;
        }
      }
    } else if (event.key === "Home") next = options.findIndex((o) => !o.disabled);
    else if (event.key === "End") next = options.findLastIndex((o) => !o.disabled);
    else return;
    event.preventDefault();
    select(next);
    buttonRefs.current[next]?.focus();
  };

  const activeIndex = dragX === null ? selectedIndex : nearestIndex(dragX);
  const settled = rects[activeIndex];
  const lead = settled && dragX !== null ? { x: Math.min(Math.max(dragX - settled.w / 2, rects[0].x), (rects.at(-1)?.x ?? 0) + (rects.at(-1)?.w ?? 0) - settled.w), w: settled.w } : settled;

  // La píldora es UNA sola, definida por sus dos bordes (izquierdo y derecho), sin filtros. Al cambiar de opción:
  //  1. el borde que va en la dirección del viaje llega primero al borde de la opción nueva, firme y sin rebasarse
  //     (la píldora cubre desde la vieja hasta la nueva: el estirón);
  //  2. unos 110 ms después el borde de atrás lo alcanza con poco amortiguamiento y rebota al llegar (el asiento).
  // Solo cambian x y width (el radio queda fijo); sin aplastamiento a lo alto.
  const borde = {
    izq: useMotionValue(0),
    der: useMotionValue(0),
  };
  const pillX = useTransform(() => Math.min(borde.izq.get(), borde.der.get()));
  const pillW = useTransform(() => Math.abs(borde.der.get() - borde.izq.get()));
  const placed = useRef(false);
  const centroPrevio = useRef(null);
  const retraso = useRef(undefined);
  useEffect(() => () => clearTimeout(retraso.current), []);

  useLayoutEffect(() => {
    if (!lead || !settled || !settled.w) return;
    const izq = lead.x, der = lead.x + lead.w, centro = lead.x + lead.w / 2
    clearTimeout(retraso.current);
    if (!placed.current || reduce) {
      borde.izq.jump(izq); borde.der.jump(der);
    } else {
      const dir = Math.sign(centro - (centroPrevio.current ?? centro));
      const delante = dir >= 0 ? [borde.der, der] : [borde.izq, izq];
      const detras = dir >= 0 ? [borde.izq, izq] : [borde.der, der];
      animate(delante[0], delante[1], FIRME);
      // Arrastrando con el dedo, el borde de atrás sigue enseguida; al cambiar de opción espera su turno.
      if (dragX !== null || dir === 0) animate(detras[0], detras[1], dir === 0 ? FIRME : REBOTE);
      else retraso.current = setTimeout(() => animate(detras[0], detras[1], REBOTE), RETRASO_MS);
    }
    centroPrevio.current = centro;
    placed.current = true;
  }, [lead?.x, lead?.w, settled?.x, settled?.w, reduce, dragX !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  // The selected labels sit in a copy of the row, clipped to the blob, so text under the pill always reads.
  const clipPath = useTransform([pillX, pillW], ([x, w]) => {
    // SIMDES: el borde derecho contra el ancho de la COPIA (100%), no el visible: si la barra se
    // desplaza, la copia es más ancha y las etiquetas de la orilla salían en blanco.
    return `inset(4px calc(100% - ${x + w}px) 4px ${x}px round 999px)`;
  });

  const segmentClass = cn(
    "relative inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-full font-medium [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
    iconOnly ? (size === "sm" ? "h-8 min-w-0 px-0" : "h-9 min-w-0 px-0") : size === "sm" ? "h-7 px-3 text-xs" : "h-8 px-3.5 text-sm",
    // Ancho justo (letra grande, pantalla angosta): menos relleno y letra un poco menor, sin cortar palabras.
    fullWidth && "flex-1 @max-[19rem]:px-1.5 @max-[19rem]:text-[0.6875rem]",
  );
  const content = (option, selected) => (
    <>
      {option.icon}
      <span className={cn("inline-flex items-center gap-1.5", (iconOnly && option.icon) ? "sr-only" : fullWidth && option.icon && "@max-sm:sr-only")}>{option.label}</span>
      {option.count !== undefined && (
        <span
          className={cn(
            "min-w-5 rounded-full px-1.5 py-px text-center font-mono text-[10px] tabular-nums leading-4",
            selected ? "bg-primary-foreground/16" : "bg-foreground/8",
          )}
        >
          {option.count}
        </span>
      )}
    </>
  );

  return (
    <div
      aria-label={ariaLabel}
      className={cn(
        "relative isolate inline-flex touch-pan-y select-none rounded-full bg-muted p-1",
        fullWidth && "@container flex w-full",
        className,
      )}
      onPointerCancel={cancelDrag}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      ref={trackRef}
      role="radiogroup"
    >
      <span
        aria-hidden
        className={cn("pointer-events-none absolute inset-y-1 left-0 -z-10 w-full", (!settled || (ninguno && dragX === null)) && "hidden")}
      >
        <motion.span className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ x: pillX, width: pillW }} />
      </span>
      {options.map((option, index) => {
        const checked = !ninguno && index === selectedIndex;
        return (
          <motion.button
            animate={{ scale: 1 }}
            initial={montado.current && !reduce ? { scale: 0.6 } : false}
            transition={resortes.gota}
            aria-checked={checked}
            className={cn(
              segmentClass,
              "cursor-pointer text-muted-foreground outline-none transition-colors duration-200 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
              // SIMDES: la elegida YA es clara por sí misma. La copia recortada de encima (clip-path)
              // no aparecía en el iPhone y quedaba la etiqueta gris sobre el verde, casi invisible
              // (reportado con captura en «Aspersión / Goteo»). Arrastrando, manda la copia.
              checked && dragX === null && "text-primary-foreground hover:text-primary-foreground",
              // SIMDES: la elegida se arrastra de lado con el dedo; lo vertical sigue moviendo la página.
              checked && "touch-pan-y",
            )}
            disabled={option.disabled}
            key={option.value}
            title={iconOnly ? String(option.label) : undefined}
            aria-label={iconOnly ? String(option.label) : undefined}
            onClick={() => {
              if (suppressClick.current) {
                suppressClick.current = false;
                return;
              }
              select(index);
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
            ref={(node) => {
              buttonRefs.current[index] = node;
            }}
            role="radio"
            tabIndex={checked || (ninguno && index === 0) ? 0 : -1}
            type="button"
          >
            {content(option, false)}
          </motion.button>
        );
      })}
      <motion.div
        aria-hidden
        // SIMDES: tan ancha como el contenido (no como lo visible): si la barra no cabe y se desplaza,
        // la copia de las etiquetas debe quedar encima de las de verdad o la activa se ve vacía.
        className={cn("pointer-events-none absolute inset-y-0 left-0 flex w-max min-w-full p-1 text-primary-foreground", (!settled || (ninguno && dragX === null)) && "hidden")}
        style={{ clipPath }}
      >
        {options.map((option, index) => (
          <span className={segmentClass} key={option.value}>
            {content(option, true)}
          </span>
        ))}
      </motion.div>
    </div>
  );
}
