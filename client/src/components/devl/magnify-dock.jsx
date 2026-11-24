"use client";;
import {
  AnimatePresence,
  motion,
  useAnimationControls,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { goo } from "@/components/devl/goo-defs";
import { DripBadge } from "@/components/devl/drip-badge";
import { APRIETA } from "@/lib/resortes";
import { useEscalaTexto } from "@/simdes/escala";

const LAUNCH_MS = 1100;
// El prensado de las teselas: se aplastan contra la barra y rebotan al soltar.
const SQUASH = { type: "spring", stiffness: 650, damping: 15, mass: 0.5 };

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
  const [dockEl, setDockEl] = useState(null); // en estado: el punto se monta cuando la barra ya existe (sin un cuadro mal puesto)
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
      ref={setDockEl}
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
      {dockEl && <PuntoActivo activo={all.findIndex((a) => a.running)} dock={dockEl} reduce={!!reduce} refs={refs} />}
    </div>
  );
}

// SIMDES: el punto de la pantalla en la que estás. UN solo punto en la barra que VIAJA al tocar otra: dos gotas (la
// de adelante firme, la de atrás blanda) que el filtro funde; al arrancar se estiran y al llegar la de atrás cae sobre
// la otra. En reposo son una sola, idéntica al punto de antes (el 70 % va en el conjunto, no en cada gota: las gotas
// son opacas para que el filtro deje la orilla limpia). Solo transform; los resortes se duermen al llegar.
function PuntoActivo({ activo, dock, refs, reduce }) {
  const objetivo = useMotionValue(0);
  const lider = useSpring(objetivo, { stiffness: 560, damping: 36, mass: 0.7 });
  const cola = useSpring(objetivo, { stiffness: 440, damping: 30, mass: 0.75 });
  const vel = useVelocity(lider);
  const estira = useTransform(vel, (v) => 1 + Math.min(Math.abs(v) / 1800, 0.9));
  const listo = useRef(false);
  const medir = useRef(null);
  medir.current = (salto) => {
    const t = refs.current[activo], d = dock;
    if (!t || !d) return;
    const a = t.getBoundingClientRect(), b = d.getBoundingClientRect();
    const x = a.left + a.width / 2 - b.left - d.clientLeft - 2;
    objetivo.set(x);
    if (salto) { lider.jump(x); cola.jump(x); }
  };
  useLayoutEffect(() => {
    if (activo < 0) return;
    medir.current(!listo.current || reduce);
    listo.current = true;
    // Los íconos crecen y se corren al pasar el cursor (y el Dock se ensancha): el punto los sigue.
    const ro = new ResizeObserver(() => medir.current(false));
    ro.observe(dock);
    const el = refs.current[activo]?.parentElement;
    if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [activo, reduce, dock, refs]);
  return (
    <motion.span
      animate={{ opacity: activo < 0 ? 0 : 0.7 }}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 bottom-0.5 h-1"
      initial={false}
      style={{ filter: reduce ? undefined : goo.punto }}
      transition={{ duration: 0.2 }}
    >
      <motion.span className="absolute top-0 left-0 size-1 rounded-full bg-foreground" style={{ x: cola }} />
      <motion.span className="absolute top-0 left-0 size-1 rounded-full bg-foreground" style={{ x: lider, scaleX: estira }} />
    </motion.span>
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
          // El «+» (Nueva parcela) da un cuarto de vuelta con rebote mientras se aprieta.
          app.id === "nueva" && "[&_svg]:transition-transform [&_svg]:duration-500 [&_svg]:ease-(--resorte) active:[&_svg]:rotate-90 motion-reduce:[&_svg]:transition-none",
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
        style={{ originY: 1 }}
        transition={SQUASH}
        whileTap={reduce ? undefined : APRIETA}
      >
        {app.icon}
        {/* SIMDES: la cuenta es la gota de devl (drip-badge): al subir cae una gotita, al bajar se parte. */}
        {app.badge ? <DripBadge className="absolute top-0 right-0" count={Number(app.badge)} /> : null}
      </motion.button>
    </motion.div>
  );
}
