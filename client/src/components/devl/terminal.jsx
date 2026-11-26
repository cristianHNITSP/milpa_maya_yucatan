"use client";

import { CheckIcon, CopyIcon, FastForwardIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/coss/button";
import { cn } from "@/lib/utils";

/*
 * Terminal de devl.dev (https://devl.dev/r/terminal.json), en JSX y en español.
 * SIMDES: los colores salen de la paleta (success/info/warning/destructive) y se
 * exportan las piezas (Spinner, Caret, Prompt, Ansi, Estado) para que la bitácora
 * en vivo (log-stream, modo `terminal`) se vea como esta misma terminal.
 *
 * steps: [{ type: "command", text } | { type: "output", text, pace? }
 *        | { type: "spinner", text, duration, done, ok? } | { type: "wait", ms }]
 */

const fg = {
  30: "text-foreground",
  31: "text-destructive-foreground",
  32: "text-success-foreground",
  33: "text-warning-foreground",
  34: "text-info-foreground",
  35: "text-primary",
  36: "text-info-foreground",
  37: "text-foreground",
  90: "text-muted-foreground",
};

export function Ansi({ text }) {
  const parts = [];
  let color = "";
  let bold = false;
  let dim = false;
  let k = 0;
  for (const chunk of text.split(/(\x1b\[[\d;]*m)/)) {
    const code = chunk.match(/^\x1b\[([\d;]*)m$/);
    if (code) {
      for (const n of (code[1] || "0").split(";").map(Number)) {
        if (n === 0) { color = ""; bold = false; dim = false; }
        else if (n === 1) bold = true;
        else if (n === 2) dim = true;
        else if (n === 22) { bold = false; dim = false; }
        else if (n === 39) color = "";
        else if (fg[n] || fg[n - 60]) color = fg[n] ?? fg[n - 60];
      }
      continue;
    }
    if (!chunk) continue;
    parts.push(<span className={cn(color, bold && "font-semibold", dim && "opacity-75")} key={k++}>{chunk}</span>);
  }
  return <>{parts}</>;
}

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export function Spinner({ className }) {
  const reduce = useReducedMotion();
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const t = setInterval(() => setI((n) => (n + 1) % FRAMES.length), 80);
    return () => clearInterval(t);
  }, [reduce]);
  return <span aria-hidden className={cn("text-info-foreground", className)}>{FRAMES[i]}</span>;
}

export function Caret({ idle }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      animate={idle && !reduce ? { opacity: [1, 1, 0, 0] } : { opacity: 1 }}
      aria-hidden
      className="ms-px inline-block h-[1.1em] w-[0.55em] translate-y-[0.2em] bg-foreground/80"
      transition={idle ? { duration: 1.1, repeat: Number.POSITIVE_INFINITY, times: [0, 0.5, 0.5, 1], ease: "linear" } : undefined}
    />
  );
}

export function Prompt({ cwd, branch, ok = true }) {
  return (
    <span className="select-none">
      <span className="text-info-foreground">{cwd}</span>
      {branch && <span className="text-primary"> {branch}</span>}
      <span className={ok ? "text-success-foreground" : "text-destructive-foreground"}> ❯ </span>
    </span>
  );
}

/**
 * Las tres bolitas de la ventana y el título al centro; `derecha` va en la orilla.
 * Angosta (bitácora del bot dentro de una hoja en el teléfono, o letra al 140 %): las bolitas son
 * solo adorno y se van, y el título toma ese lugar entero (antes se leía «asisten…»). La consulta es
 * del contenedor `log` (log-stream.jsx) y en rem: crece con la letra.
 */
export function BarraVentana({ titulo, derecha }) {
  return (
    <div className="grid h-10 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b ps-3.5 pe-1.5 @max-[24rem]/log:grid-cols-[minmax(0,1fr)_auto]">
      <div aria-hidden className="flex gap-1.5 @max-[24rem]/log:hidden">
        <span className="size-2.5 rounded-full bg-muted-foreground/20" />
        <span className="size-2.5 rounded-full bg-muted-foreground/20" />
        <span className="size-2.5 rounded-full bg-muted-foreground/20" />
      </div>
      <span title={typeof titulo === "string" ? titulo : undefined} className="min-w-0 truncate font-mono text-muted-foreground text-xs">{titulo}</span>
      <div className="flex justify-end">{derecha}</div>
    </div>
  );
}

/**
 * Copia `texto` al portapapeles. `navigator.clipboard` solo existe en contextos seguros (en la LAN por
 * HTTP no está): ahí se usa el respaldo clásico (textarea + execCommand) devolviendo el foco a donde estaba.
 */
export async function copiarTexto(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch { /* sin API o sin permiso: respaldo */ }
  const previo = document.activeElement;
  const ta = document.createElement("textarea");
  ta.value = texto;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none;font-size:16px";
  document.body.appendChild(ta);
  try {
    ta.select();
    ta.setSelectionRange(0, texto.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
    previo?.focus?.({ preventScroll: true });
  }
}

/**
 * «Copiar» de toda terminal: `obtener()` devuelve el texto plano. Confirma ~1,5 s con un check y lo
 * anuncia (aria-live). Angosta, solo el ícono (la palabra sigue para el lector de pantalla).
 */
export function BotonCopiar({ obtener, disabled }) {
  const [estado, setEstado] = useState(null);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copiar = async () => {
    const ok = await copiarTexto(obtener());
    setEstado(ok ? "ok" : "fallo");
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setEstado(null), 1500);
  };
  const ok = estado === "ok";
  return (
    <>
      <button
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-xs shadow-xs/5 outline-none transition-[background-color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:text-muted-foreground/60 @max-[34rem]/log:px-2 dark:bg-input/32 [@media(hover:hover)]:enabled:hover:bg-accent"
        disabled={disabled}
        onClick={copiar}
        title={ok ? "Copiado" : "Copiar lo que se ve"}
        type="button"
      >
        <span className="relative grid size-3.5 place-items-center">
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span animate={{ opacity: 1, scale: 1 }} className="grid place-items-center" exit={{ opacity: 0, scale: 0.6 }} initial={{ opacity: 0, scale: 0.6 }} key={ok ? "y" : "n"} transition={{ duration: 0.15 }}>
              {ok ? <CheckIcon className="size-3.5 text-success-foreground" /> : <CopyIcon className="size-3.5" />}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="min-w-[3.25rem] text-start @max-[34rem]/log:sr-only">{ok ? "Copiado" : "Copiar"}</span>
      </button>
      <span aria-live="polite" className="sr-only" role="status">{estado === "ok" ? "Copiado" : estado === "fallo" ? "No se pudo copiar" : ""}</span>
    </>
  );
}

export const reloj = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** La línea de estado de abajo: corriendo (con lo que hace), listo o falló; el reloj a la derecha. */
export function Estado({ estado, haciendo, resumen, ms, extra }) {
  const reduce = useReducedMotion();
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t px-3.5 text-xs">
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          animate={{ opacity: 1, scale: 1 }}
          className="flex min-w-0 flex-1 items-center gap-2"
          exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
          key={estado}
          transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        >
          {estado === "corriendo" && (
            <>
              <span className="relative flex size-2 shrink-0">
                <span className="absolute inset-0 animate-ping rounded-full bg-info/60 motion-reduce:hidden" />
                <span className="relative size-2 rounded-full bg-info" />
              </span>
              <span className="truncate text-muted-foreground">
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.span animate={{ opacity: 1, y: 0 }} className="inline-block font-mono text-foreground" exit={{ opacity: 0, y: -6 }}
                    initial={reduce ? false : { opacity: 0, y: 6 }} key={haciendo ?? ""} transition={{ duration: 0.16 }}>
                    {haciendo ?? "…"}
                  </motion.span>
                </AnimatePresence>
              </span>
            </>
          )}
          {(estado === "listo" || estado === "fallo") && (
            <>
              <motion.span
                animate={{ scale: 1, opacity: 1 }}
                className={cn("grid size-4 shrink-0 place-items-center rounded-full text-white", estado === "listo" ? "bg-success" : "bg-destructive")}
                initial={reduce ? { opacity: 0 } : { scale: 0.6, opacity: 0 }}
                transition={{ type: "spring", stiffness: 600, damping: 32 }}
              >
                {estado === "listo" ? <CheckIcon className="size-2.5" strokeWidth={3.5} /> : <XIcon className="size-2.5" strokeWidth={3.5} />}
              </motion.span>
              <span className="truncate">{resumen}</span>
            </>
          )}
          {estado === "quieto" && <span className="truncate text-muted-foreground">{resumen}</span>}
        </motion.span>
      </AnimatePresence>
      {extra}
      {ms != null && <span className="shrink-0 font-mono text-muted-foreground tabular-nums">{reloj(ms)}</span>}
    </div>
  );
}

export function Terminal({
  steps,
  title = "bash",
  cwd = "~/simdes",
  branch,
  autoPlay = true,
  speed = 1,
  onDone,
  className,
}) {
  const [lines, setLines] = useState([]);
  const [status, setStatus] = useState("idle");
  const [run, setRun] = useState(autoPlay ? 1 : 0);
  const [elapsed, setElapsed] = useState(0);
  const [current, setCurrent] = useState(null);
  const bodyRef = useRef(null);
  const stick = useRef(true);
  const skip = useRef(false);
  const wakers = useRef(new Set());
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const commands = steps.filter((s) => s.type === "command").length;

  useEffect(() => {
    if (!run) return;
    let alive = true;
    const timers = new Set();
    skip.current = false;
    stick.current = true;
    const sleep = (ms) =>
      new Promise((resolve) => {
        if (skip.current || ms <= 0) return resolve();
        const wake = () => { clearTimeout(t); timers.delete(t); wakers.current.delete(wake); resolve(); };
        const t = setTimeout(wake, ms / speed);
        timers.add(t);
        wakers.current.add(wake);
      });
    const patchLast = (fn) => setLines((ls) => (ls.length ? [...ls.slice(0, -1), fn(ls[ls.length - 1])] : ls));

    const started = performance.now();
    const tick = setInterval(() => setElapsed(performance.now() - started), 100);

    (async () => {
      setLines([]);
      setStatus("running");
      setElapsed(0);
      let ok = true;
      await sleep(350);
      for (const step of steps) {
        if (!alive) return;
        if (step.type === "command") {
          setLines((ls) => [...ls, { kind: "prompt", text: step.text, typed: 0, ok }]);
          await sleep(380);
          for (let i = 1; i <= step.text.length && alive; i++) {
            patchLast((l) => (l.kind === "prompt" ? { ...l, typed: i } : l));
            await sleep(step.text[i - 1] === " " ? 70 : 28 + Math.random() * 46);
          }
          setCurrent(step.text);
          await sleep(260);
        } else if (step.type === "output") {
          for (const text of step.text.split("\n")) {
            if (!alive) return;
            setLines((ls) => [...ls, { kind: "out", text }]);
            await sleep(step.pace ?? 45);
          }
        } else if (step.type === "spinner") {
          setLines((ls) => [...ls, { kind: "spin", text: step.text }]);
          await sleep(step.duration);
          const passed = step.ok ?? true;
          if (!passed) ok = false;
          patchLast((l) => (l.kind === "spin" ? { ...l, done: step.done, ok: passed } : l));
          await sleep(120);
        } else {
          await sleep(step.ms);
        }
      }
      if (!alive) return;
      clearInterval(tick);
      setElapsed(performance.now() - started);
      setLines((ls) => [...ls, { kind: "prompt", text: "", typed: 0, ok }]);
      setCurrent(null);
      setStatus(ok ? "done" : "failed");
      doneRef.current?.();
    })();

    return () => {
      alive = false;
      clearInterval(tick);
      timers.forEach(clearTimeout);
      wakers.current.clear();
    };
  }, [run, steps, speed]);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const fastForward = () => {
    skip.current = true;
    for (const wake of [...wakers.current]) wake();
  };

  const running = status === "running";

  return (
    <div className={cn("flex w-full min-w-0 max-w-[540px] flex-col overflow-hidden rounded-2xl border bg-card text-sm shadow-xs/5", className)}>
      <BarraVentana
        titulo={`${cwd.split("/").pop()}: ${title}`}
        derecha={
          <Button
            aria-label={running ? "Saltar al final" : status === "idle" ? "Correr" : "Volver a correr"}
            className="gap-1.5 text-muted-foreground text-xs transition-[color,background-color,scale] active:scale-[0.97] sm:text-xs [@media(hover:hover)]:hover:text-foreground"
            onClick={() => (running ? fastForward() : setRun((n) => n + 1))}
            size="sm"
            variant="ghost"
          >
            {running ? <FastForwardIcon className="size-3.5" /> : status === "idle" ? <PlayIcon className="size-3.5" /> : <RotateCcwIcon className="size-3.5" />}
            <span className="w-14 text-start">{running ? "Saltar" : status === "idle" ? "Correr" : "Repetir"}</span>
          </Button>
        }
      />

      <div
        aria-busy={running}
        aria-label="Salida de la terminal"
        aria-live="off"
        className="h-[300px] overflow-auto overscroll-contain bg-code px-4 py-3 font-mono text-[12.5px] leading-5 outline-none [scrollbar-width:thin] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
        ref={bodyRef}
        role="log"
        tabIndex={0}
      >
        {lines.map((line, i) => {
          const isLast = i === lines.length - 1;
          if (line.kind === "prompt") {
            return (
              <div className={cn("whitespace-pre-wrap break-all", i > 0 && "mt-2")} key={i}>
                <Prompt branch={branch} cwd={cwd} ok={line.ok} />
                <span className="text-foreground">{line.text.slice(0, line.typed)}</span>
                {isLast && <Caret idle={!running || line.typed === 0 || line.typed === line.text.length} />}
              </div>
            );
          }
          if (line.kind === "spin") {
            return (
              <div className="whitespace-pre-wrap" key={i}>
                {line.done ? (
                  <>
                    <span className={line.ok ? "text-success-foreground" : "text-destructive-foreground"}>{line.ok ? "✓" : "✗"}</span>{" "}
                    <Ansi text={line.done} />
                  </>
                ) : (
                  <><Spinner /> <span className="text-muted-foreground">{line.text}</span></>
                )}
              </div>
            );
          }
          return (
            <div className="min-h-5 w-max min-w-full whitespace-pre text-foreground/90" key={i}>
              <Ansi text={line.text} />
            </div>
          );
        })}
        {status === "idle" && (
          <div><Prompt branch={branch} cwd={cwd} ok /><Caret idle /></div>
        )}
      </div>

      <Estado
        estado={running ? "corriendo" : status === "done" ? "listo" : status === "failed" ? "fallo" : "quieto"}
        haciendo={current}
        ms={elapsed}
        resumen={status === "idle" ? "Lista, toca Correr" : <>{status === "done" ? "Todo salió bien" : "Algo falló"}<span className="text-muted-foreground">, {commands} {commands === 1 ? "orden" : "órdenes"}</span></>}
      />
    </div>
  );
}
