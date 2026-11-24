"use client";;
import { direccion, pasaElUmbral, salidaDeslizada } from "@/lib/gestoCerrar";
import { AlertTriangleIcon, CheckIcon, InfoIcon, XIcon } from "lucide-react";
import { ANIMO_DE, Hojita } from "@/simdes/Hojita";
import { AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import { useGelatina } from "@/lib/resortes";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { DripLoader } from "@/components/devl/drip-loaders";

let counter = 0;

export function useToastDeck({
  limit = 4
} = {}) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const show = useCallback((input) => {
    const id = input.id ?? `t${++counter}`;
    setToasts((list) => {
      const exists = list.some((t) => t.id === id);
      return exists ? list.map((t) => (t.id === id ? { ...t, ...input, id } : t)) : [...list, { ...input, id }].slice(-limit);
    });
    return id;
  }, [limit]);

  const promise = useCallback(
    async (task, messages) => {
      const id = show({ title: messages.loading, description: messages.description, tone: "loading", duration: Infinity });
      try {
        const value = await task;
        const title = typeof messages.success === "function" ? messages.success(value) : messages.success;
        show({ id, title, tone: "success", description: undefined, duration: 4000 });
        return value;
      } catch (error) {
        const title = typeof messages.error === "function" ? messages.error(error) : messages.error;
        show({ id, title, tone: "error", description: undefined, duration: 5000 });
        throw error;
      }
    },
    [show],
  );

  return useMemo(() => ({ toasts, show, dismiss, promise }), [toasts, show, dismiss, promise]);
}

// SIMDES: los avisos los DICE Hojita (pedido: «los avisos se ven muy de plantilla de IA»). El tono
// vive en su cara (ANIMO_DE: bien → feliz, falló → triste, dato → pensativa), no en chips de color
// ni en barras que se vacían; la tarjeta es el vidrio del Dock, como todo lo que flota en la app.
// Trabajando: la gota de devl (drip-loaders) en lugar de la cara.
// Énfasis por TIPO (pedido: «no hay énfasis en info, éxito, peligro, advertencia»): el aviso entero
// toma el tinte de su tipo (fondo y borde, sin franjas) y Hojita lleva una insignia con su símbolo
// (✓ ✕ ! i), que se lee aunque no se distinga el color.
const TINTE = {
  success: "border-success/40 bg-[color-mix(in_srgb,var(--success)_10%,var(--background))]",
  error: "border-destructive/40 bg-[color-mix(in_srgb,var(--destructive)_8%,var(--background))]",
  warning: "border-warning/50 bg-[color-mix(in_srgb,var(--warning)_13%,var(--background))]",
  info: "border-info/35 bg-[color-mix(in_srgb,var(--info)_8%,var(--background))]",
};
const INSIGNIA = {
  success: ["bg-success text-white", <CheckIcon key="s" strokeWidth={3.2} />],
  error: ["bg-destructive text-white", <XIcon key="e" strokeWidth={3.2} />],
  warning: ["bg-warning text-warning-foreground", <AlertTriangleIcon key="w" strokeWidth={2.6} />],
  info: ["bg-info text-white", <InfoIcon key="i" strokeWidth={2.8} />],
};
// PERSONALIDADES: dentro de cada tipo, Hojita cambia de cara según lo que dice (y, si nada la delata,
// una de sus caras de ese tipo, siempre la misma para el mismo mensaje).
const CARAS_TIPO = {
  success: ["feliz", "festejando", "saludo"], error: ["triste", "mareada", "preocupado"],
  warning: ["preocupado", "sorprendido", "acalorada"], info: ["pensativo", "saludo", "contento"], loading: ["pensativo"], default: ["contento"],
};
function caraDe(tone, titulo = "") {
  const t = String(titulo).toLowerCase();
  if (tone === "error" && /calcul|dimension/.test(t)) return "mareada";
  if (tone === "success" && /guard|listo|lista|propuesta|recuperad/.test(t)) return "festejando";
  if (/papelera|borrad|elimin/.test(t)) return tone === "success" ? "contento" : "sorprendido";
  if (tone === "warning" && /calor|seca|agua/.test(t)) return "acalorada";
  const opciones = CARAS_TIPO[tone] ?? CARAS_TIPO.default ?? [ANIMO_DE[tone]];
  let h = 0;
  for (const c of t) h = (h * 31 + c.charCodeAt(0)) | 0;
  return opciones[Math.abs(h) % opciones.length];
}

const PEEK = 12; // SIMDES: la asomada del card-pile de devl
const GAP = 8;
const VISIBLE = 3;

export function ToastDeck({
  deck,
  // SIMDES: arriba al centro; la pila crece hacia abajo y la gota nace en el centro.
  arriba = false,
  className
}) {
  const { toasts, dismiss } = deck;
  const [expanded, setExpanded] = useState(false);
  const [heights, setHeights] = useState({});
  const reduce = useReducedMotion();

  const newestFirst = [...toasts].reverse();
  const frontHeight = heights[newestFirst[0]?.id] ?? 64;
  const offsets = [];
  let running = 0;
  for (const t of newestFirst) {
    offsets.push(running);
    running += (heights[t.id] ?? 64) + GAP;
  }
  const stackHeight = expanded
    ? Math.max(running - GAP, 0)
    : frontHeight + PEEK * Math.min(Math.max(newestFirst.length - 1, 0), VISIBLE - 1);

  useEffect(() => {
    if (toasts.length === 0) setExpanded(false);
  }, [toasts.length]);

  const setHeight = useCallback((id, h) => {
    setHeights((prev) => (prev[id] === h ? prev : { ...prev, [id]: h }));
  }, []);

  return (
    <section
      aria-label="Avisos"
      className={cn("pointer-events-none absolute inset-x-3 z-10", arriba ? "top-3" : "bottom-3", className)}
    >
      <motion.ol
        animate={{ height: toasts.length ? stackHeight : 0 }}
        className="pointer-events-auto relative"
        initial={false}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
        }}
        onFocus={() => setExpanded(true)}
        onMouseEnter={() => setExpanded(true)}
        onMouseLeave={() => setExpanded(false)}
        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 400, damping: 36 }}
      >
        <AnimatePresence initial={false}>
          {newestFirst.map((toast, index) => (
            <ToastItem
              arriba={arriba}
              expanded={expanded}
              frontHeight={frontHeight}
              index={index}
              key={toast.id}
              offset={offsets[index]}
              onDismiss={() => dismiss(toast.id)}
              onHeight={setHeight}
              total={newestFirst.length}
              onAlternar={() => setExpanded((v) => !v)}
              paused={expanded}
              toast={toast}
            />
          ))}
        </AnimatePresence>
      </motion.ol>
    </section>
  );
}

function ToastItem({
  arriba,
  toast,
  index,
  offset,
  expanded,
  frontHeight,
  paused,
  onDismiss,
  onHeight,
  total,
  onAlternar
}) {
  const reduce = useReducedMotion();
  const contentRef = useRef(null);
  const [natural, setNatural] = useState(null); // null hasta medirse: sin altura que animar antes de tiempo
  const [swipe, setSwipe] = useState(0);
  const tone = toast.tone ?? "default";
  const duration = toast.duration ?? 4000;

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      setNatural(el.offsetHeight);
      onHeight(toast.id, el.offsetHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [toast.id, onHeight]);

  const remaining = useRef(duration);
  useEffect(() => {
    remaining.current = duration;
  }, [duration, toast.title]);
  useEffect(() => {
    if (paused || !Number.isFinite(remaining.current)) return;
    const started = Date.now();
    const id = window.setTimeout(onDismiss, remaining.current);
    return () => {
      clearTimeout(id);
      remaining.current -= Date.now() - started;
    };
  }, [paused, onDismiss, toast.title, duration]);

  const hidden = !expanded && index >= VISIBLE;
  const y = (expanded ? -offset : -index * PEEK) * (arriba ? -1 : 1);
  const scale = expanded ? 1 : 1 - index * 0.05;
  const height = expanded || index === 0 ? natural : frontHeight;
  const conAltura = natural != null ? { height } : null; // medida en el layout effect, antes de pintar

  // SIMDES: se lanza hacia CUALQUIER lado (lib/gestoCerrar.js). El arrastre va en la tarjeta de adentro: el
  // <li> ya mueve su `y` para formar el mazo, y el arrastre la devolvía a 0 al soltar.
  const onDragEnd = (_, info) => {
    if (pasaElUmbral(info)) {
      setSwipe(direccion(info));
      onDismiss();
    }
  };

  const caida = { type: "spring", stiffness: 420, damping: 22, mass: 0.9 };
  const spring = reduce ? { duration: 0 } : { ...caida, scaleX: { type: "spring", stiffness: 300, damping: 10, delay: 0.1 }, scaleY: { type: "spring", stiffness: 300, damping: 10, delay: 0.1 } };
  // SIMDES: gelatina al deslizarla (se estira hacia donde la lanzan y tiembla al soltar).
  const gx = useMotionValue(0), gy = useMotionValue(0);
  const gel = useGelatina(gx, gy, 0.07);

  return (
    <motion.li
      animate={{ y, scale, scaleX: 1, scaleY: 1, ...conAltura, opacity: hidden ? 0 : 1 }}
      className={cn("absolute inset-x-0", arriba ? "top-0 origin-top" : "bottom-0 origin-bottom")}
      exit={
        swipe
          ? salidaDeslizada(swipe, y)
          : { y: y + (arriba ? -16 : 16), opacity: 0, scale: scale * 0.94, transition: { duration: 0.2 } }
      }
      // Cae como GOTA: llega estirada, se aplasta al tocar (el resorte de la escala, flojo, rebota DESPUÉS de caer) y se asienta.
      initial={reduce ? false : { y: arriba ? -34 : 44, opacity: 0, scaleX: 0.84, scaleY: 1.2 }}
      style={{ zIndex: 100 - index }}
      transition={spring}
    >
      {/* SIMDES: la tarjeta del card-pile de devl (chip del tono, título, texto, su acción y
          la ✕ siempre a la vista); detrás, las demás asoman como un mazo. */}
      <motion.div
        drag={!reduce}
        dragElastic={0.6}
        dragSnapToOrigin
        onDragEnd={onDragEnd}
        style={{ x: gx, y: gy, ...gel }}
        whileDrag={{ scale: 1.02 }}
        aria-live={tone === "error" ? "assertive" : "polite"}
        className={cn(
          "group/toast relative h-full cursor-grab overflow-hidden rounded-[22px] border bg-background/92 text-foreground shadow-lg/10 active:cursor-grabbing",
          "before:pointer-events-none before:absolute before:inset-0 before:rounded-[21px] before:shadow-[inset_0_1px_--theme(--color-white/40%)] dark:before:shadow-[inset_0_1px_--theme(--color-white/8%)]",
          TINTE[tone],
        )}
        role="status"
      >
        <motion.div
          animate={{ opacity: expanded || index === 0 ? 1 : 0 }}
          className="grid gap-1.5 py-2.5 ps-2.5 pe-3"
          initial={false}
          ref={contentRef}
          transition={{ duration: 0.15 }}
        >
          <div className="flex items-center gap-2.5">
            {/* Quien habla: Hojita con la cara del tono (salta sola al cambiar de «trabajando» a «listo»). */}
            <span className="relative grid size-11 shrink-0 place-items-center">
              <Hojita animo={caraDe(tone, toast.title)} tam={40} sombra={false} />
              {tone === "loading" ? (
                <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-background shadow-sm">
                  <DripLoader variant="split" size={14} label="Trabajando" siempre className="text-primary" />
                </span>
              ) : INSIGNIA[tone] && (
                <motion.span key={tone} initial={reduce ? false : { scale: 0, x: -7, y: -7 }} animate={{ scale: 1, x: 0, y: 0 }} transition={{ type: "spring", stiffness: 460, damping: 15, delay: 0.22 }}
                  className={cn("absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full ring-2 ring-background [&_svg]:size-3", INSIGNIA[tone][0])}>
                  {INSIGNIA[tone][1]}
                </motion.span>
              )}
            </span>
            <div className="grid min-w-0 flex-1 gap-0.5 pe-9">
              <AnimatePresence initial={false} mode="popLayout">
                <motion.p
                  animate={{ opacity: 1, y: 0 }}
                  className="text-pretty font-medium text-sm leading-snug"
                  exit={{ opacity: 0, y: -6 }}
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  key={`${tone}`}
                >
                  {toast.title}
                </motion.p>
              </AnimatePresence>
              {toast.description && <p className="line-clamp-3 text-pretty text-muted-foreground text-[13px] leading-snug">{toast.description}</p>}
            </div>
          </div>
          {(toast.action || (index === 0 && total > 1)) && (
            <div className="flex items-center gap-3 ps-[50px]">
              {index === 0 && total > 1 && (
                <button
                  className="cursor-pointer rounded-md text-muted-foreground text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={onAlternar}
                  onPointerDownCapture={(e) => e.stopPropagation()}
                  type="button"
                >
                  {expanded ? "Juntar los avisos" : `${total - 1} ${total - 1 === 1 ? "aviso más" : "avisos más"} debajo`}
                </button>
              )}
              {toast.action && (
                <button
                  className="ms-auto -my-1 shrink-0 cursor-pointer rounded-md px-1.5 py-1 font-semibold text-primary text-sm outline-none transition-[background-color,scale] hover:bg-primary/8 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]"
                  onClick={() => {
                    toast.action?.onClick();
                    onDismiss();
                  }}
                  onPointerDownCapture={(e) => e.stopPropagation()}
                  type="button"
                >
                  {toast.action.label}
                </button>
              )}
            </div>
          )}
        </motion.div>
        {/* La ✕ solo en el de arriba (o con el mazo abierto): las de atrás se transparentaban. */}
        {(index === 0 || expanded) && <button
          aria-label="Descartar"
          className="absolute top-1/2 right-2.5 flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none transition-[background-color,scale] hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-90 [&_svg]:size-4"
          onClick={onDismiss}
          onPointerDownCapture={(e) => e.stopPropagation()}
          type="button"
        >
          <XIcon />
        </button>}
      </motion.div>
    </motion.li>
  );
}
