"use client";;
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useEscalaTexto } from "@/simdes/escala";

const LAUNCH_MS = 1100;

export function MagnifyDock({
  apps,
  trailing = [],
  size = 40,
  magnification = 64,
  reach = 120,
  onOpen,
  className
}) {
  const k = useEscalaTexto();
  size = size * k;
  magnification = magnification * k;
  const reduce = useReducedMotion();
  const pointerX = useMotionValue(Number.POSITIVE_INFINITY);
  // SIMDES: el puntito es la pantalla EN LA QUE ESTÁS (lo dice `app.running`), no «las que ya abriste»: como
  // en macOS se iban sumando y, con las pantallas guardadas ocultas (App.jsx, <Activity>), parecía que todas
  // seguían corriendo (reportado). Las ocultas no gastan: sin efectos, sin cuadros, solo su estado.
  const running = new Set([...apps, ...trailing].filter((a) => a.running).map((a) => a.id));
  const [launching, setLaunching] = useState(null);
  const [label, setLabel] = useState(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const warm = useRef(false);
  const labelTimer = useRef(undefined);
  const launchTimer = useRef(undefined);
  const refs = useRef([]);
  useEffect(
    () => () => {
      clearTimeout(labelTimer.current);
      clearTimeout(launchTimer.current);
    },
    [],
  );

  const all = [...apps, ...trailing];

  const showLabel = (id) => {
    clearTimeout(labelTimer.current);
    if (warm.current) return setLabel(id);
    labelTimer.current = window.setTimeout(() => {
      warm.current = true;
      setLabel(id);
    }, 220);
  };
  const hideLabels = () => {
    clearTimeout(labelTimer.current);
    warm.current = false;
    setLabel(null);
  };

  const open = (app) => {
    if (app.deshabilitada) return; // SIMDES: deshabilitada un momento (p. ej. mientras nace un mapa)
    if (running.has(app.id) || reduce) {
      onOpen?.(app);
      return;
    }
    // SIMDES: la pantalla se abre YA (antes esperaba a que terminara el rebote: se sentía retraso);
    // el saltito se queda como acuse, corto, mientras cambia la pantalla.
    onOpen?.(app);
    setLaunching(app.id);
    clearTimeout(launchTimer.current);
    launchTimer.current = window.setTimeout(() => setLaunching(null), 360);
  };

  const magnifyAround = (index) => {
    const el = refs.current[index];
    if (!el) return;
    const r = el.getBoundingClientRect();
    pointerX.set(r.left + r.width / 2);
  };

  const onKeyDown = (event) => {
    const n = all.length;
    let next = -1;
    if (event.key === "ArrowRight") next = (focusIndex + 1) % n;
    else if (event.key === "ArrowLeft") next = (focusIndex - 1 + n) % n;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = n - 1;
    if (next < 0) return;
    event.preventDefault();
    setFocusIndex(next);
    refs.current[next]?.focus();
  };

  const tile = (app, index) => (
    <DockTile
      app={app}
      focusable={index === focusIndex}
      key={app.id}
      label={label === app.id}
      labelAnimated={!warm.current}
      launching={launching === app.id}
      magnification={reduce ? size : magnification}
      onBlur={() => {
        pointerX.set(Number.POSITIVE_INFINITY);
        hideLabels();
      }}
      onFocus={(event) => {
        setFocusIndex(index);
        if (event.currentTarget.matches(":focus-visible")) {
          magnifyAround(index);
          warm.current = true;
          setLabel(app.id);
        }
      }}
      onHover={() => showLabel(app.id)}
      onOpen={() => open(app)}
      pointerX={pointerX}
      reach={reach}
      ref={(el) => {
        refs.current[index] = el;
      }}
      reduce={!!reduce}
      running={running.has(app.id)}
      size={size}
    />
  );

  return (
    <div
      aria-label="Dock"
      aria-orientation="horizontal"
      className={cn(
        "relative flex w-max max-w-full items-end gap-1 rounded-2xl border bg-background/70 px-1.5 pt-1.5 pb-2.5 shadow-lg/5 backdrop-blur-xl",
        "before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-2xl)-1px)] before:shadow-[inset_0_1px_--theme(--color-white/40%)] dark:before:shadow-[inset_0_1px_--theme(--color-white/8%)]",
        className,
      )}
      onKeyDown={onKeyDown}
      onPointerLeave={() => {
        pointerX.set(Number.POSITIVE_INFINITY);
        hideLabels();
      }}
      onPointerMove={(event) => {
        if (event.pointerType !== "touch") pointerX.set(event.clientX);
      }}
      role="toolbar"
      style={{ height: size + 18 }}
    >
      {apps.map((app, i) => tile(app, i))}
      {trailing.length > 0 && <div aria-hidden className="mx-1 w-px self-stretch bg-border" />}
      {trailing.map((app, i) => tile(app, apps.length + i))}
    </div>
  );
}

function DockTile({
  app,
  pointerX,
  size,
  magnification,
  reach,
  running,
  launching,
  label,
  labelAnimated,
  focusable,
  reduce,
  onOpen,
  onHover,
  onFocus,
  onBlur,
  ref
}) {
  const local = useRef(null);
  const bounce = useAnimationControls();

  const distance = useTransform(pointerX, (x) => {
    const r = local.current?.getBoundingClientRect();
    if (!r || !Number.isFinite(x)) return reach * 2;
    return x - (r.left + r.width / 2);
  });
  const target = useTransform(distance, [-reach, 0, reach], [size, magnification, size], { clamp: true });
  const width = useSpring(target, { stiffness: 380, damping: 32, mass: 0.6 });

  useEffect(() => {
    if (!launching) return;
    bounce.start({
      y: [0, -size * 0.22, 0],
      transition: { duration: 0.32, times: [0, 0.4, 1], ease: ["easeOut", "easeIn"] },
    });
  }, [launching, bounce, size]);

  return (
    <motion.div className="relative flex shrink-0 flex-col items-center" style={{ width }}>
      <AnimatePresence>
        {label && !launching && (
          <motion.span
            animate={{ opacity: 1, y: 0 }}
            className="pointer-events-none absolute bottom-full z-10 mb-2.5 inline-flex h-6 items-center whitespace-nowrap rounded-md border bg-popover px-2.5 font-medium text-popover-foreground text-xs leading-none shadow-md/5"
            exit={{ opacity: 0, transition: { duration: 0.08 } }}
            initial={labelAnimated && !reduce ? { opacity: 0, y: 3 } : false}
            transition={{ duration: 0.14, ease: [0.23, 1, 0.32, 1] }}
          >
            {app.name}
          </motion.span>
        )}
      </AnimatePresence>
      <motion.button
        // SIMDES: `app.origen` — la pantalla que abre este botón crece desde él (y regresa a él)
        // con un recorte; el botón mismo no se toca (con layoutId quedaba deformado al cerrar).
        data-origen-nueva={app.origen ? "" : undefined}
        data-guia={`nav-${app.id}`}
        animate={bounce}
        aria-busy={launching || undefined}
        aria-label={`${app.name}${running ? ", abierta" : ""}${app.badge ? `, ${app.badge} pendientes` : ""}${app.deshabilitada && app.motivo ? `, ${app.motivo}` : ""}`}
        // SIMDES: `app.deshabilitada` — no responde un momento (aria-disabled y no `disabled`: así conserva el foco
        // del teclado en la barra y se anuncia por qué).
        aria-disabled={app.deshabilitada || undefined}
        className={cn(
          "group/tile relative flex aspect-square w-full cursor-pointer items-center justify-center rounded-[22%] outline-none",
          "shadow-[0_1px_2px_--theme(--color-black/12%),inset_0_1px_--theme(--color-white/25%)] transition-[filter] duration-150",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "active:brightness-90 [&_svg]:size-[52%] [&_svg]:drop-shadow-[0_1px_1px_--theme(--color-black/18%)]",
          app.tile ?? "bg-muted text-foreground",
          app.deshabilitada && "cursor-wait opacity-55",
        )}
        onBlur={onBlur}
        onClick={onOpen}
        onFocus={onFocus}
        onPointerEnter={(event) => event.pointerType !== "touch" && onHover()}
        ref={(el) => {
          local.current = el;
          ref(el);
        }}
        tabIndex={focusable ? 0 : -1}
        type="button"
        whileTap={reduce ? undefined : { scale: 0.97 }}
      >
        {app.icon}
        {app.badge ? (
          <span className="absolute -top-1 -right-1 flex h-[38%] min-w-[38%] items-center justify-center rounded-full bg-destructive px-[0.3em] font-semibold text-[max(10px,22%)] text-white tabular-nums leading-none shadow-xs">
            {app.badge}
          </span>
        ) : null}
      </motion.button>
      <motion.span
        animate={{ opacity: running ? 1 : 0, scale: running ? 1 : 0.5 }}
        aria-hidden
        className="absolute -bottom-2 size-1 rounded-full bg-foreground/70"
        initial={false}
        transition={{ duration: 0.2, ease: "easeOut" }}
      />
    </motion.div>
  );
}
