"use client";
// Deploy Pipeline de devl (devl.dev/r/deploy-pipeline), ADAPTADO para SIMDES: solo lo necesario.
// Etapas que se encienden y se unen al pasar, reloj en vivo, una línea con lo que hace ahora (en vez
// del panel de logs), reintentar en el mismo lugar si falla y un botón para abrir lo que salió al
// terminar. En el teléfono las etapas se encogen (ícono y reloj) y el nombre va en la línea de abajo.
import { CheckIcon, PackageIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Fragment, useEffect, useState } from "react";
import { Button } from "@/components/coss/button";
import { cn } from "@/lib/utils";

const ease = [0.23, 1, 0.32, 1];

function useAhora(activo) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!activo) return undefined;
    setAhora(Date.now());
    const t = setInterval(() => setAhora(Date.now()), 500);
    return () => clearInterval(t);
  }, [activo]);
  return ahora;
}

export const segundos = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
};

const ESTADO = { queued: "en espera", running: "en curso", success: "listo", failed: "falló" };

function Nodo({ etapa, transcurrido }) {
  const reduce = useReducedMotion();
  const Icono = etapa.icon ?? PackageIcon;
  const s = etapa.status;
  return (
    <div aria-label={`${etapa.name}: ${ESTADO[s] ?? s}`} className="relative z-10 flex w-11 shrink-0 flex-col items-center gap-1 @md:w-20" role="listitem">
      <span className="relative grid size-9 place-items-center">
        <span className={cn(
          "absolute inset-0 rounded-full border bg-card transition-[background-color,border-color] duration-300",
          s === "success" && "border-success bg-success",
          s === "failed" && "border-destructive bg-destructive",
          s === "running" && "border-info/30",
          s === "queued" && "border-dashed",
        )} />
        {s === "running" && (
          <motion.svg animate={reduce ? undefined : { rotate: 360 }} aria-hidden className="absolute -inset-px size-[38px] text-info"
            transition={{ duration: 1, ease: "linear", repeat: Number.POSITIVE_INFINITY }} viewBox="0 0 38 38">
            <circle cx="19" cy="19" fill="none" r="18" stroke="currentColor" strokeDasharray="28 200" strokeLinecap="round" strokeWidth="2" />
          </motion.svg>
        )}
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} initial={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
            key={s === "success" ? "ok" : s === "failed" ? "x" : "icono"} transition={{ type: "spring", stiffness: 600, damping: 24 }}
            className={cn("relative grid place-items-center", s === "success" || s === "failed" ? "text-white" : s === "running" ? "text-foreground" : "text-muted-foreground/70")}>
            {s === "success" ? <CheckIcon className="size-4" strokeWidth={3} /> : s === "failed" ? <XIcon className="size-4" strokeWidth={3} /> : <Icono className="size-4" />}
          </motion.span>
        </AnimatePresence>
      </span>
      <span className={cn("hidden text-center font-medium text-xs leading-tight @md:block", s === "running" ? "text-foreground" : "text-muted-foreground")}>{etapa.name}</span>
      <span className={cn("h-4 text-[11px] tabular-nums", s === "failed" ? "text-destructive-foreground" : "text-muted-foreground")}>
        {etapa.nota ?? (s === "running" && transcurrido != null ? segundos(transcurrido) : s === "queued" ? "–" : "")}
      </span>
    </div>
  );
}

/**
 * `stages`: [{ id, name, status: queued|running|success|failed, icon?, startedAt?, nota?, espera? }]
 * `titulo`, `detalle`: el encabezado. `desde`: cuándo se pidió (reloj total). `ahora`: la línea de
 * lo que hace en este momento. `listo`: { etiqueta, href | onClick } cuando terminó.
 */
export function DeployPipeline({ stages, titulo, detalle, desde, ahora: lineaAhora, error, listo, onRetry, etiquetaReintento = "Reintentar", className }) {
  const reduce = useReducedMotion();
  const corriendo = stages.find((s) => s.status === "running");
  const fallo = stages.find((s) => s.status === "failed");
  const terminado = stages.every((s) => s.status === "success");
  const ahora = useAhora(!terminado && !fallo);
  const total = desde ? ahora - desde : null;
  // Una etapa de ESPERA en curso (la fila) no es «trabajando».
  const general = fallo ? "fallo" : terminado ? "listo" : corriendo && !corriendo.espera ? "trabajando" : "fila";

  return (
    <div className={cn("@container flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border bg-card text-sm shadow-xs/5", className)}>
      <div className="flex items-start gap-3 px-4 pt-3.5 pb-2">
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{titulo}</p>
          {detalle && <p className="mt-0.5 truncate text-muted-foreground text-xs">{detalle}</p>}
        </div>
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.95 }} key={general} transition={{ duration: 0.18, ease }}
            className={cn("inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-xs tabular-nums",
              general === "listo" && "bg-success/10 text-success-foreground", general === "fallo" && "bg-destructive/10 text-destructive-foreground",
              general === "trabajando" && "bg-info/10 text-info-foreground", general === "fila" && "bg-muted text-muted-foreground")}>
            <span className={cn("size-1.5 rounded-full", general === "listo" && "bg-success", general === "fallo" && "bg-destructive", general === "trabajando" && "animate-pulse bg-info", general === "fila" && "bg-muted-foreground/60")} />
            {general === "listo" ? "Listo" : general === "fallo" ? "No salió" : general === "trabajando" ? "Trabajando" : "En fila"}
            {total != null && !terminado && <span>{segundos(total)}</span>}
          </motion.span>
        </AnimatePresence>
      </div>

      <div className="relative flex items-start justify-between px-3 pt-1 pb-2 @md:px-5" role="list">
        {stages.map((etapa, i) => {
          const sig = stages[i + 1];
          return (
            <Fragment key={etapa.id}>
              <Nodo etapa={etapa} transcurrido={etapa.status === "running" && etapa.startedAt ? ahora - etapa.startedAt : null} />
              {sig && (
                <div aria-hidden className="relative mt-[17px] h-0.5 min-w-2 flex-1 overflow-hidden rounded-full bg-border">
                  <motion.span animate={{ scaleX: etapa.status === "success" ? 1 : 0 }} className="absolute inset-0 origin-left rounded-full bg-success" initial={false} transition={reduce ? { duration: 0 } : { duration: 0.45, ease }} />
                </div>
              )}
            </Fragment>
          );
        })}
      </div>

      {/* Lo que hace ahora (la «mirada al log» de devl, en una línea) o lo que falló, con reintentar. */}
      <AnimatePresence initial={false} mode="popLayout">
        {fallo ? (
          <motion.div animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center gap-3 border-t bg-destructive/[0.04] px-4 py-3" exit={{ opacity: 0 }} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }} key="fallo" transition={{ duration: 0.2, ease }}>
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-medium text-destructive-foreground text-xs">Falló en «{fallo.name}»</p>
              <p className="text-pretty text-muted-foreground text-xs">{error ?? "Intenta de nuevo."}</p>
            </div>
            {onRetry && <Button className="shrink-0" onClick={onRetry} size="sm"><RotateCcwIcon />{etiquetaReintento}</Button>}
          </motion.div>
        ) : terminado && listo ? (
          <motion.div animate={{ opacity: 1, y: 0 }} className="flex items-center gap-2 border-t px-4 py-2.5" exit={{ opacity: 0 }} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }} key="listo" transition={{ duration: 0.22, ease }}>
            <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{lineaAhora ?? "Terminado."}</span>
            <Button className="shrink-0" size="sm" variant="outline" {...(listo.href ? { render: <a href={listo.href} rel="noreferrer" target="_blank" /> } : { onClick: listo.onClick })}>
              {listo.icono}{listo.etiqueta}
            </Button>
          </motion.div>
        ) : (
          <motion.div animate={{ opacity: 1 }} aria-live="polite" className="flex items-center gap-2 border-t px-4 py-2.5 text-xs" exit={{ opacity: 0 }} initial={reduce ? false : { opacity: 0 }} key="ahora" transition={{ duration: 0.18, ease }}>
            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", general === "fila" ? "bg-muted-foreground/60" : "animate-pulse bg-info")} />
            <span className="min-w-0 flex-1 text-pretty text-muted-foreground">{lineaAhora}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
