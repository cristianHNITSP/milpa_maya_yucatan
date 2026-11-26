"use client";;
import { ArrowDownIcon, ChevronRightIcon, PauseIcon, PlayIcon, SearchIcon, XIcon } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Hojita } from "@/simdes/Hojita";
import { BarraVentana, BotonCopiar, Caret, Estado, Prompt, Spinner } from "./terminal";

const sinAcentos = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const LEVELS = [
  { id: "debug", label: "Detalle", short: "DET", text: "text-muted-foreground", dot: "bg-muted-foreground/60" },
  { id: "info", label: "Normal", short: "NOR", text: "text-info-foreground", dot: "bg-info" },
  { id: "warn", label: "Aviso", short: "AVI", text: "text-warning-foreground", dot: "bg-warning" },
  { id: "error", label: "Grave", short: "GRV", text: "text-destructive-foreground", dot: "bg-destructive" },
];
const levelInfo = Object.fromEntries(LEVELS.map((l) => [l.id, l]));
// SIMDES: en vez de «NOR/AVI/GRV» (nadie sabía qué era NOR), lo normal no se rotula y lo
// que importa lleva su palabra; en modo terminal, el glifo dice cómo terminó cada paso.
const CHIP = { warn: "bg-warning/14 text-warning-foreground", error: "bg-destructive/12 text-destructive-foreground" };
const GLIFO = {
  debug: ["·", "text-muted-foreground"],
  info: ["✓", "text-success-foreground"],
  warn: ["!", "font-semibold text-warning-foreground"],
  error: ["✗", "text-destructive-foreground"],
};
function Nivel({ level }) {
  if (!CHIP[level]) return null;
  return <span className={cn("me-1.5 inline-flex rounded-[calc(var(--radius)*0.35)] px-1 align-[1px] font-medium font-sans text-[10.5px] leading-4", CHIP[level])}>{levelInfo[level].label.toLowerCase()}</span>;
}
function Glifo({ level, girando }) {
  if (girando) return <Spinner />;
  const [g, c] = GLIFO[level];
  return <span aria-label={levelInfo[level].label} className={c}>{g}</span>;
}
/**
 * SIMDES: Pausar/Reanudar DE VERDAD (detiene al bot, no solo la vista). `control`:
 * { estado, pidiendo, bloqueadaHasta, alternar(pausar) }. Mientras el servidor y el worker
 * confirman, dice «Pausando…»/«Reanudando…» y no se puede volver a pulsar; si el servidor
 * castiga por insistir, cuenta los segundos que faltan.
 */
function BotonPausa({ control }) {
  const { estado, pidiendo, bloqueadaHasta, alternar } = control;
  // Su cuenta atrás es suya: el reloj solo corre mientras dura el castigo y no repinta la lista.
  const ahora = useAhora(Boolean(bloqueadaHasta) && Date.now() < bloqueadaHasta);
  const pausada = estado === "pausada";
  const transito = pidiendo || estado === "pausando" || estado === "reanudando";
  const espera = bloqueadaHasta ? Math.ceil((bloqueadaHasta - ahora) / 1000) : 0;
  const etiqueta = estado === "pausando" ? "Pausando…" : estado === "reanudando" ? "Reanudando…"
    : pidiendo ? (pausada ? "Reanudando…" : "Pausando…") : espera > 0 ? `Espera ${espera} s` : pausada ? "Reanudar" : "Pausar";
  return (
    <button
      data-pausa=""
      aria-busy={transito}
      aria-label={espera > 0 && !transito ? `${pausada ? "Reanudar" : "Pausar"}: espera ${espera} segundos` : etiqueta}
      aria-pressed={pausada}
      title={etiqueta}
      // Angosta: solo el ícono (el título de la ventana necesita ese lugar), salvo mientras dice algo que
      // importa leer («Pausando…», «Espera 12 s»).
      className={cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs outline-none transition-[background-color,color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:text-muted-foreground [@media(hover:hover)]:enabled:hover:bg-accent", !(transito || espera > 0) && "@max-[24rem]/log:size-8 @max-[24rem]/log:justify-center @max-[24rem]/log:px-0")}
      disabled={transito || espera > 0}
      onClick={() => alternar(!pausada)}
      type="button"
    >
      <span className="grid size-3 place-items-center font-mono">
        {transito ? <Spinner /> : pausada ? <PlayIcon className="size-3" /> : <PauseIcon className="size-3" />}
      </span>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span animate={{ opacity: 1, y: 0 }} className={cn("min-w-[5.5rem] text-start tabular-nums", !(transito || espera > 0) && "@max-[24rem]/log:sr-only")} exit={{ opacity: 0, y: -5 }} initial={{ opacity: 0, y: 5 }} key={etiqueta} transition={{ duration: 0.15 }}>
          {etiqueta}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}

/** Un reloj de 1 s que SOLO corre mientras `activo`; en reposo no hay temporizador. */
function useAhora(activo) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (!activo) return;
    setAhora(Date.now());
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activo]);
  return ahora;
}

/**
 * Renglones por segundo (últimos 5 s) y reloj del pie. Vive aparte para que el segundero repinte
 * SOLO el pie, nunca la lista. El temporizador nace cuando hay algo que contar (una línea reciente
 * o una corrida en marcha) y se apaga solo al quedar todo quieto: en reposo, 0 trabajo.
 */
function useRitmo(linesRef, ultimoTs, reloj) {
  const [v, setV] = useState(() => ({ rate: 0, ahora: Date.now() }));
  const timer = useRef(null);
  const relojRef = useRef(reloj);
  relojRef.current = reloj;
  useEffect(() => {
    if (timer.current || !(reloj || Date.now() - ultimoTs < 5000)) return;
    const tick = () => {
      const now = Date.now();
      const ls = linesRef.current;
      let n = 0;
      for (let i = ls.length - 1; i >= 0 && now - ls[i].ts < 5000; i--) if (!ls[i].separador) n++;
      setV((p) => (p.rate === n / 5 && !relojRef.current ? p : { rate: n / 5, ahora: now }));
      if (n === 0 && !relojRef.current) { clearInterval(timer.current); timer.current = null; }
    };
    tick();
    timer.current = setInterval(tick, 1000);
  }, [reloj, ultimoTs, linesRef]);
  useEffect(() => () => { clearInterval(timer.current); timer.current = null; }, []);
  return v;
}

const hoyEs = (ts) => new Date(ts).toDateString() === new Date().toDateString();

/** Escribe `texto` letra por letra al montar (como la terminal de devl); sin movimiento, de golpe. */
function useTecleo(texto, reduce) {
  const [n, setN] = useState(reduce ? texto.length : 0);
  useEffect(() => {
    if (reduce) { setN(texto.length); return; }
    setN(0);
    let i = 0;
    const t = setInterval(() => { i += 1; setN(i); if (i >= texto.length) clearInterval(t); }, Math.max(12, Math.min(34, 700 / Math.max(1, texto.length))));
    return () => clearInterval(t);
  }, [texto, reduce]);
  return n;
}

const template = (m) => m.replace(/\b[0-9a-f]{6,}\b/gi, "#").replace(/\d+(\.\d+)?/g, "#");

const pad = (n, w = 2) => String(n).padStart(w, "0");
// Un solo formateador y el «hoy» recalculado solo al cruzar la medianoche: antes cada
// renglón creaba un Intl.DateTimeFormat y dos toDateString (2.6 s con 2000 renglones, CPU ×4).
const FECHA = new Intl.DateTimeFormat("es-MX", { day: "2-digit", month: "short" });
let hoyDesde = 0, hoyHasta = 0;
const esHoy = (t) => {
  const ahora = Date.now();
  if (ahora >= hoyHasta || ahora < hoyDesde) {
    const d = new Date(ahora); d.setHours(0, 0, 0, 0); hoyDesde = d.getTime();
    d.setDate(d.getDate() + 1); hoyHasta = d.getTime();
  }
  return t >= hoyDesde && t < hoyHasta;
};
const clock = (ts) => {
  const d = new Date(ts);
  // SIMDES: lo de hoy con segundos; lo de otro día, con su fecha (la bitácora trae historia).
  if (esHoy(d.getTime())) return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  return `${FECHA.format(d).replace(".", "")} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function Mark({
  text,
  q
}) {
  if (!q) return <>{text}</>;
  const out = [];
  const lower = text.toLowerCase();
  let at = 0;
  let hit = lower.indexOf(q);
  while (hit !== -1) {
    out.push(text.slice(at, hit));
    out.push(
      <mark className="rounded-[calc(var(--radius)*0.3)] bg-warning/30 px-px text-inherit dark:bg-warning/35" key={hit}>
        {text.slice(hit, hit + q.length)}
      </mark>,
    );
    at = hit + q.length;
    hit = lower.indexOf(q, at);
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

// Con memo y solo valores simples (`terminal` llega como booleano): un renglón se repinta si CAMBIA, no
// cada vez que entra otro o que quien usa la bitácora vuelve a pintarse.
const Row = memo(function Row({
  line,
  q,
  nested,
  fresh,
  terminal,
  servicio,
  girando,
  reduce
}) {
  return (
    <motion.div
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        // Los renglones fuera de la vista no se maquetan; `auto` recuerda su alto real.
        "grid grid-cols-(--log-cols) items-baseline gap-x-2.5 px-3 py-[3px] [contain-intrinsic-size:auto_1.6rem] [content-visibility:auto] sm:grid-cols-(--log-cols-sm)",
        line.level === "error" && !nested && "bg-destructive/[0.06]",
        line.level === "warn" && !nested && "bg-warning/[0.06]",
        nested && "ps-6",
      )}
      initial={fresh && !reduce ? { opacity: 0, y: 4 } : false}
      transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
    >
      {terminal && <Glifo girando={girando} level={line.level} />}
      <span className="text-muted-foreground tabular-nums">{clock(line.ts)}</span>
      {servicio && <span className="truncate text-muted-foreground max-sm:hidden">{line.service}</span>}
      <span className={cn("min-w-0 break-words", line.level === "debug" && "text-muted-foreground", girando && "text-foreground")}>
        <Nivel level={line.level} />
        <Mark q={q} text={line.message} />
      </span>
    </motion.div>
  );
});

/** Separa una corrida de la anterior sin borrar nada: «Nueva búsqueda, 14:12». */
const Separador = memo(function Separador({ line }) {
  return (
    <div className="flex items-center gap-2.5 px-3 py-1.5 font-sans text-[11px] text-muted-foreground" role="separator">
      <span aria-hidden className="h-px flex-1 bg-border" />
      <span className="shrink-0 tabular-nums">{line.message}</span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
});

const reales = (ls) => { let n = 0; for (const l of ls) if (!l.separador) n++; return n; };
const hms = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };

/** El pie: estado, ritmo y reloj. Es el ÚNICO que se repinta cada segundo. */
function Pie({ terminal, paused, follow, q, n, linesRef, ultimoTs, haciendo }) {
  const { rate, ahora } = useRitmo(linesRef, ultimoTs, Boolean(terminal?.desde && !terminal?.hasta));
  const cuenta = q ? `${n.filtradas} de ${n.visibles}` : `${n.lineas.toLocaleString("es-MX")} renglones`;
  if (terminal) {
    // `vivo`: una bitácora que no termina (Auditoría): dice si sigue o mira atrás, y cuántos renglones.
    return (
      <Estado
        estado={terminal.vivo && paused ? "quieto" : terminal.estado}
        haciendo={terminal.vivo ? (follow ? "En vivo, siguiendo" : "En vivo, mirando atrás") : haciendo}
        resumen={terminal.vivo ? "En pausa, guardando lo nuevo" : terminal.resumen}
        ms={terminal.desde ? (terminal.hasta ?? ahora) - terminal.desde : null}
        extra={terminal.vivo
          ? <span className="shrink-0 text-muted-foreground tabular-nums">{rate > 0 && `${rate.toFixed(1)}/s, `}{cuenta}</span>
          : paused && <span className="shrink-0 text-muted-foreground">en pausa</span>}
      />
    );
  }
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-t px-3 text-muted-foreground text-xs">
      <span className="relative flex size-2 shrink-0">
        {!paused && <span className="absolute inset-0 animate-ping rounded-full bg-success/50 motion-reduce:hidden" />}
        <span className={cn("relative size-2 rounded-full", paused ? "bg-muted-foreground/50" : "bg-success")} />
      </span>
      <span className="min-w-0 flex-1 truncate">
        {paused ? "En pausa, guardando" : follow ? "En vivo, siguiendo" : "En vivo, mirando atrás"}
        {rate > 0 && <span className="tabular-nums">, {rate.toFixed(1)} por segundo</span>}
      </span>
      <span className="shrink-0 tabular-nums">{cuenta}</span>
    </div>
  );
}

export function LogStream({
  vacio,
  // SIMDES: lo de antes se trae solo al subir hasta arriba (`anteriores()` → renglones más viejos,
  // o [] si ya no hay), sin mover lo que se está leyendo.
  anteriores,
  hayAnteriores = false,
  initialLines = [],
  subscribe,
  limit = 500,
  foldAfter = 3,
  title = "Logs",
  // SIMDES: la bitácora como la terminal de devl (ventana, orden tecleada, paso en curso
  // girando y línea de estado con reloj): { titulo, comando, cwd, enCurso, estado
  // ('corriendo'|'listo'|'fallo'), resumen, desde, hasta }.
  terminal,
  // SIMDES: `llena` = ocupa el alto de su caja (la lista crece y rueda por dentro) en vez de
  // un alto fijo. Así una pantalla puede caber entera en la ventana: la bitácora toma lo que
  // sobre y la página no tiene que desplazarse.
  llena = false,
  // SIMDES: `natural` = sin caja propia: la lista mide lo que mide, la página es la única que
  // rueda y lo más nuevo va ARRIBA (para el teléfono, donde una caja que rueda dentro de una
  // página que rueda atrapa el dedo). Lo de antes se pide con un botón al final.
  natural = false,
  // SIMDES: «ventanas» de la terminal, como las de tmux, en su barra de abajo:
  // [{ id, nombre, filtro?(línea) }]. Cada una es la misma bitácora vista de otra forma (lo que
  // pide atención, lo que cambió…): no ocupa sitio aparte ni abre nada encima.
  ventanas,
  // SIMDES: ventanas que se piden al SERVIDOR (cada una entera): `ventana` + `onVentana` la
  // controlan desde fuera, `cuentas` son sus totales de verdad y `cargando` (el id de la que
  // se está trayendo) pinta la línea girando de la terminal mientras llega.
  ventana: ventanaFuera,
  onVentana,
  cuentas,
  // `cargando`: { ventana?, texto } mientras el servidor trae otra ventana o una búsqueda.
  cargando,
  // SIMDES: la búsqueda CONTROLADA desde fuera (`consulta` + `onConsulta`): quien la usa la
  // manda al servidor; aquí se sigue filtrando lo que ya está, al instante, mientras llega.
  consulta,
  onConsulta,
  // SIMDES: `version` cambia = llegó otra tanda entera (otra ventana, otra búsqueda): se
  // reemplazan los renglones EN SU SITIO, sin desmontar (no se pierde el foco del buscador).
  version,
  // SIMDES: `corrida` (texto) identifica la corrida en curso (p. ej. la hora en que arrancó la búsqueda).
  // Cuando CAMBIA no se vacía la terminal ni se remonta: entra un renglón separador
  // («{textoCorrida}, 14:12», hora local), lo anterior se queda (hasta `limit`, se recortan los más
  // viejos) y los `initialLines` de la corrida nueva se agregan debajo. Sin `corrida`, todo igual que antes.
  corrida,
  textoCorrida = "Nueva búsqueda",
  className
}) {
  const reduce = useReducedMotion();
  const uid = useId();
  const [lines, setLines] = useState(initialLines);
  const [shownCount, setShownCount] = useState(initialLines.length);
  const [paused, setPaused] = useState(false);
  const [follow, setFollow] = useState(true);
  const [levels, setLevels] = useState(new Set(["debug", "info", "warn", "error"]));
  const [queryLocal, setQueryLocal] = useState("");
  const query = consulta ?? queryLocal;
  const setQuery = (v) => { setQueryLocal(v); onConsulta?.(v); };
  const [open, setOpen] = useState(new Set());
  const listRef = useRef(null);
  const [trayendo, setTrayendo] = useState(false);
  const [quedan, setQuedan] = useState(hayAnteriores);
  const ancla = useRef(null); // alto del scroll antes de meter los de antes (para no saltar)
  const traerAnteriores = async () => {
    if (!anteriores || trayendo || !quedan) return;
    setTrayendo(true);
    try {
      const viejas = (await anteriores()).filter((l) => !seen.current.has(l.id));
      viejas.forEach((l) => seen.current.add(l.id));
      if (!viejas.length) { setQuedan(false); return; }
      ancla.current = listRef.current ? listRef.current.scrollHeight - listRef.current.scrollTop : null;
      setLines((ls) => [...viejas, ...ls]);
      setShownCount((n) => n + viejas.length);
    } catch { /* quien la usa avisa; se puede volver a intentar subiendo */ } finally { setTrayendo(false); }
  };
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && ancla.current != null) { el.scrollTop = el.scrollHeight - ancla.current; ancla.current = null; }
  });
  const seen = useRef(new Set(initialLines.map((l) => l.id)));
  const primeraVersion = useRef(version);
  useEffect(() => {
    if (version === primeraVersion.current) return;
    primeraVersion.current = version;
    seen.current = new Set(initialLines.map((l) => l.id));
    setLines(initialLines);
    setShownCount(initialLines.length);
    setQuedan(hayAnteriores);
    setFollow(true);
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  // Con `corrida`, los ids se prefijan con ella: dos corridas pueden repetir ids y las claves de React
  // (y lo «ya visto») no se pueden pisar.
  const corridaRef = useRef(corrida);
  corridaRef.current = corrida;
  const recortar = (ls) => (ls.length > limit ? ls.slice(ls.length - limit) : ls);
  const corridaPrevia = useRef(corrida);
  useEffect(() => {
    if (corrida === corridaPrevia.current) return;
    corridaPrevia.current = corrida;
    if (corrida == null) return;
    const nuevas = initialLines.map((l) => ({ ...l, id: `${corrida}:${l.id}` }));
    for (const l of nuevas) seen.current.add(l.id);
    const ahoraTs = Date.now();
    const sep = { id: `sep:${corrida}`, ts: ahoraTs, level: "info", separador: true, message: `${textoCorrida}, ${pad(new Date(ahoraTs).getHours())}:${pad(new Date(ahoraTs).getMinutes())}` };
    setLines((ls) => recortar([...ls, sep, ...nuevas]));
    setFollow(true);
  }, [corrida]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!subscribe) return;
    if (corridaRef.current == null) setLines(initialLines);
    return subscribe((line) => {
      const c = corridaRef.current;
      const nueva = c == null ? line : { ...line, id: `${c}:${line.id}` };
      setLines((ls) => recortar([...ls, nueva]));
    });
  }, [subscribe, limit]); // eslint-disable-line react-hooks/exhaustive-deps

  const linesRef = useRef(lines);
  linesRef.current = lines;
  useEffect(() => {
    if (!paused) setShownCount(lines.length);
  }, [lines.length, paused]);
  const visible = paused ? lines.slice(0, Math.min(shownCount, lines.length)) : lines;
  const newWhilePaused = paused ? Math.max(0, lines.length - shownCount) : 0;

  const q = sinAcentos(query.trim());
  const counts = useMemo(() => {
    const c = { debug: 0, info: 0, warn: 0, error: 0 };
    for (const l of visible) if (!l.separador) c[l.level]++;
    return c;
  }, [visible]);

  const [ventanaLocal, setVentanaLocal] = useState(ventanas?.[0]?.id ?? null);
  const ventana = ventanaFuera ?? ventanaLocal;
  const setVentana = (id) => { if (cargando?.ventana) return; setVentanaLocal(id); onVentana?.(id); };
  const filtroVentana = ventanas?.find((v) => v.id === ventana)?.filtro;
  const filtered = useMemo(
    () => visible.filter((l) => l.separador || (levels.has(l.level) && (!filtroVentana || filtroVentana(l)) && (!q || sinAcentos(`${l.message} ${l.service}`).includes(q)))),
    [visible, levels, q, filtroVentana],
  );
  // Lo que hay en cada ventana, sobre TODO lo cargado (no sobre lo que filtra la búsqueda).
  const cuentaVentana = useMemo(() => Object.fromEntries((ventanas ?? []).map((v) => [v.id, v.filtro ? lines.filter((l) => !l.separador && v.filtro(l)).length : reales(lines)])), [ventanas, lines]);

  const items = useMemo(() => {
    const out = [];
    const filtered_ = natural ? [...filtered].reverse() : filtered;
    let i = 0;
    while (i < filtered_.length) {
      const first = filtered_[i];
      if (first.separador) { out.push({ kind: "line", line: first }); i++; continue; }
      const key = `${first.level}|${first.service}|${template(first.message)}`;
      let j = i + 1;
      while (j < filtered_.length && !filtered_[j].separador && `${filtered_[j].level}|${filtered_[j].service}|${template(filtered_[j].message)}` === key) j++;
      if (j - i >= foldAfter) out.push({ kind: "group", id: first.id, lines: filtered_.slice(i, j) });
      else for (let k = i; k < j; k++) out.push({ kind: "line", line: filtered_[k] });
      i = j;
    }
    return out;
  }, [filtered, foldAfter, natural]);

  const freshIds = useMemo(() => {
    const fresh = new Set();
    for (const l of filtered) if (!seen.current.has(l.id)) fresh.add(l.id);
    return fresh;
  }, [filtered]);
  useEffect(() => {
    for (const id of freshIds) seen.current.add(id);
  }, [freshIds]);

  const [behind, setBehind] = useState(0);
  const lastLen = useRef(filtered.length);
  useLayoutEffect(() => {
    const el = listRef.current;
    const added = filtered.length - lastLen.current;
    lastLen.current = filtered.length;
    if (!el) return;
    if (follow && !paused) {
      el.scrollTop = el.scrollHeight;
      setBehind(0);
    } else if (added > 0 && !paused) setBehind((b) => b + added);
  }, [filtered.length, follow, paused, items.length]);

  const jump = () => {
    setPaused(false);
    setFollow(true);
    setBehind(0);
    requestAnimationFrame(() => {
      const el = listRef.current;
      if (el) el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
    });
  };

  const toggleLevel = (lvl) =>
    setLevels((s) => {
      const n = new Set(s);
      if (n.has(lvl) && n.size > 1) n.delete(lvl);
      else n.add(lvl);
      return n;
    });

  const pending = paused ? newWhilePaused : behind;
  // «Detalle» solo sale si hubo detalle. Cuántas fichas hay decide dónde dejan de caber sus nombres.
  const niveles = LEVELS.filter((l) => l.id !== "debug" || counts.debug > 0);

  // Columnas: el glifo (terminal), la hora (con fecha si hay de otro día) y el servicio solo si hay más de uno.
  const servicio = useMemo(() => new Set(lines.filter((l) => !l.separador).map((l) => l.service)).size > 1, [lines]);
  const largo = useMemo(() => lines.some((l) => !l.separador && !hoyEs(l.ts)), [lines]);
  const cols = [terminal && "1.1ch", largo ? "88px" : "60px"].filter(Boolean);
  const colsVars = {
    "--log-cols": [...cols, "minmax(0,1fr)"].join(" "),
    "--log-cols-sm": [...cols, servicio && "64px", "minmax(0,1fr)"].filter(Boolean).join(" "),
  };
  const ultimo = lines[lines.length - 1]?.id;
  const n = useMemo(() => ({ lineas: reales(lines), visibles: reales(visible), filtradas: reales(filtered) }), [lines, visible, filtered]);
  let ultimoTs = 0;
  for (let i = lines.length - 1; i >= 0; i--) if (!lines[i].separador) { ultimoTs = lines[i].ts; break; }
  const girando = (id) => Boolean(terminal?.enCurso) && id === ultimo;
  const tecleado = useTecleo(terminal?.comando ?? "", reduce);
  const cwd = terminal?.cwd ?? "simdes";

  // La rueda del mouse: si la lista no se desplaza (cabe entera, p. ej. con los «parecidos»
  // plegados) o ya está arriba, subir la rueda trae lo de antes; y si lo traído no llena la caja,
  // se trae otra tanda (hasta 4) para que haya por dónde desplazarse.
  const rellenos = useRef(0);
  useEffect(() => {
    const el = listRef.current;
    if (!el || !anteriores || !quedan || trayendo || rellenos.current >= 4) return;
    if (el.scrollHeight <= el.clientHeight + 4) { rellenos.current += 1; traerAnteriores(); }
  }, [items.length, quedan, trayendo]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lo que se ve con los filtros de ahora (en orden cronológico), en texto plano: «hh:mm:ss  nivel  texto».
  // Lo de otro día lleva su fecha delante; los separadores de corrida van tal cual.
  const textoParaCopiar = () => filtered.map((l) => {
    if (l.separador) return l.message;
    const d = new Date(l.ts);
    const dia = hoyEs(l.ts) ? "" : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `;
    return `${dia}${hms(l.ts)}  ${levelInfo[l.level].label.toLowerCase().padEnd(7)}  ${l.message}`;
  }).join("\n");
  const pausar = (
    <button
      aria-label={paused ? "Reanudar" : "Pausar"}
      aria-pressed={paused}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-xs shadow-xs/5 outline-none transition-[background-color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] dark:bg-input/32 [@media(hover:hover)]:hover:bg-accent"
      onClick={() => (paused ? jump() : setPaused(true))}
      type="button"
    >
      {paused ? <PlayIcon className="size-3" /> : <PauseIcon className="size-3" />}
      <span className="text-start">{paused ? (newWhilePaused ? `Seguir, ${newWhilePaused} ${newWhilePaused === 1 ? "nuevo" : "nuevos"}` : "Seguir") : "Pausar"}</span>
    </button>
  );

  return (
    <div className={cn("@container/log flex w-full min-w-0 max-w-[640px] flex-col overflow-hidden rounded-2xl border bg-card text-sm shadow-xs/5", llena && "h-full min-h-0", className)} style={colsVars}>
      {terminal && <BarraVentana titulo={ventanas && ventana !== ventanas[0]?.id ? `${terminal.titulo}, ${ventanas.find((v) => v.id === ventana)?.nombre}` : terminal.titulo} derecha={terminal.control ? <BotonPausa control={terminal.control} />
        : <span className="[&>button]:h-7 [&>button]:border-transparent [&>button]:bg-transparent [&>button]:shadow-none">{pausar}</span>} />}
      {/* SIMDES: la fila se acomoda al ANCHO DE LA BITÁCORA, no al de la pantalla (vive en hojas
          y columnas angostas). Consultas en rem: el corte crece con la letra (140 %). La barra mide
          SIEMPRE lo mismo (una sola línea, la página no brinca): angosta, los niveles quedan en
          glifo y cifra (el nombre sigue para el lector de pantalla), el buscador se encoge hasta su
          mínimo y, si ni así cabe, la barra se desliza de lado. */}
      <div className="relative flex h-13 shrink-0 flex-nowrap items-center gap-2 overflow-x-auto border-b px-3 [scrollbar-width:none]">
        <div aria-label="Niveles" className="flex shrink-0 items-center gap-1" role="group">
          {niveles.map((l) => {
            const on = levels.has(l.id);
            return (
              <button
                aria-pressed={on}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-xs outline-none @max-[21rem]/log:px-2 transition-[background-color,border-color,color,scale] duration-150 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97]",
                  on ? "border-border bg-background text-foreground shadow-xs/5 dark:bg-input/32" : "border-transparent text-muted-foreground/70 [@media(hover:hover)]:hover:text-foreground",
                )}
                key={l.id}
                title={l.label}
                onClick={() => toggleLevel(l.id)}
                type="button"
              >
                {terminal ? <span aria-hidden className={cn("font-mono transition-opacity", GLIFO[l.id][1], !on && "opacity-40")}>{GLIFO[l.id][0]}</span>
                  : <span className={cn("size-1.5 rounded-full transition-opacity", niveles.length > 3 ? "max-sm:@min-[27rem]/log:hidden" : "max-sm:@min-[21rem]/log:hidden", l.dot, !on && "opacity-40")} />}
                <span className={niveles.length > 3 ? "@max-[27rem]/log:sr-only" : "@max-[21rem]/log:sr-only"}>{l.label}</span>
                <span className="text-muted-foreground tabular-nums">{counts[l.id]}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-1 shrink-0 items-center gap-1.5">
          <label className="relative flex h-8 w-0 min-w-[5.5rem] flex-1 items-center rounded-lg border border-input bg-background shadow-xs/5 ring-ring/24 transition-shadow has-focus-visible:border-ring has-focus-visible:ring-[3px] dark:bg-input/32">
            <SearchIcon className="ms-2 size-3.5 shrink-0 text-muted-foreground" />
            <input
              aria-label="Buscar en la bitácora"
              className="h-full min-w-0 flex-1 bg-transparent px-1.5 text-xs outline-none placeholder:text-muted-foreground/72"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
              placeholder="Buscar"
              value={query}
            />
            {query && (
              <button aria-label="Borrar búsqueda" className="me-1 grid size-6 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onClick={() => setQuery("")} type="button">
                <XIcon className="size-3" />
              </button>
            )}
          </label>
          {!terminal && pausar}
          <BotonCopiar disabled={n.filtradas === 0} obtener={textoParaCopiar} />
        </div>
      </div>

      <div className={cn("relative", llena && "min-h-0 flex-1")}>
        <div
          aria-label={title}
          aria-live="off"
          className={cn(natural ? "" : llena ? "h-full overflow-y-auto" : "h-[var(--alto-log,320px)] overflow-y-auto", cargando && "[&>:not([role=status])]:opacity-35! [&>*]:transition-opacity", " overscroll-y-contain py-1 font-mono text-[11.5px] leading-[18px] outline-none [scrollbar-width:thin] focus-visible:shadow-[inset_0_0_0_2px_var(--color-ring)]", terminal && "bg-code")}
          onWheel={(e) => { if (!natural && e.deltaY < 0 && e.currentTarget.scrollTop <= 0) traerAnteriores(); }}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.scrollTop < 60) traerAnteriores();
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 12;
            if (atBottom !== follow) setFollow(atBottom);
            if (atBottom) setBehind(0);
          }}
          ref={listRef}
          role="log"
          tabIndex={0}
        >
          {/* SIMDES: la fila de arriba dice qué hay antes (y se puede tocar si la lista no se desplaza) */}
          {anteriores && items.length > 0 && (
            <div className="flex h-8 items-center justify-center gap-2 font-sans text-[11px] text-muted-foreground">
              {trayendo ? <><span className="size-1.5 animate-pulse rounded-full bg-primary" />Trayendo lo de antes…</>
                : quedan ? <button type="button" onClick={traerAnteriores} className="rounded-full px-2 py-0.5 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">Sube para ver lo de antes</button>
                  : <span>Aquí empieza la bitácora</span>}
            </div>
          )}
          {terminal?.comando && (
            <div className="whitespace-pre-wrap break-words px-3 pt-1 pb-1.5">
              <Prompt cwd={cwd} />
              <span className="text-foreground">{terminal.comando.slice(0, tecleado)}</span>
              {tecleado < terminal.comando.length && <Caret idle={false} />}
            </div>
          )}
          {items.length === 0 && !terminal && (
            <div className="grid h-full place-items-center px-6 text-center font-sans">
              <div>
                {/* SIMDES: los textos del vacío vienen de quien la usa (`vacio`), con Hojita. */}
                <Hojita tam={56} animo={q ? 'pensativo' : 'contento'} sombra={false} className="mx-auto mb-2" />
                <p className="font-medium text-sm">{q ? (vacio?.buscando?.(query.trim())[0] ?? `Nada coincide con «${query.trim()}»`) : (vacio?.titulo ?? 'Todavía no hay nada aquí')}</p>
                <p className="mx-auto mt-1 max-w-[36ch] text-muted-foreground text-xs">{q ? (vacio?.buscando?.(query.trim())[1] ?? 'Prueba con menos palabras o enciende más niveles.') : (vacio?.nota ?? 'Lo nuevo aparece aquí al momento.')}</p>
              </div>
            </div>
          )}
          {/* SIMDES: otra tanda (otra ventana, otra búsqueda) entra fundiéndose, sin desmontar nada. */}
          <div key={version ?? "v"} className={cn(version != null && !reduce && "fade-in-0 slide-in-from-bottom-1 animate-in duration-300 ease-out")}>
          {items.map((item) => {
            if (item.kind === "line") {
              if (item.line.separador) return <Separador key={item.line.id} line={item.line} />;
              return <Row fresh={freshIds.has(item.line.id)} girando={girando(item.line.id)} key={item.line.id} line={item.line} q={q} reduce={reduce} servicio={servicio} terminal={Boolean(terminal)} />;
            }
            const isOpen = open.has(item.id);
            const last = item.lines[item.lines.length - 1];
            const freshGroup = item.lines.some((l) => freshIds.has(l.id));
            return (
              <div className={cn(last.level === "error" ? "bg-destructive/[0.06]" : last.level === "warn" ? "bg-warning/[0.06]" : "")} key={item.id}>
                <button
                  aria-expanded={isOpen}
                  className="grid w-full grid-cols-(--log-cols) items-baseline gap-x-2.5 px-3 py-[3px] text-start outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-ring)] sm:grid-cols-(--log-cols-sm) [@media(hover:hover)]:hover:bg-accent/40"
                  onClick={() =>
                    setOpen((s) => {
                      const n = new Set(s);
                      if (n.has(item.id)) n.delete(item.id);
                      else n.add(item.id);
                      return n;
                    })
                  }
                  type="button"
                >
                  {terminal && <Glifo girando={girando(last.id)} level={last.level} />}
                  <span className="text-muted-foreground tabular-nums">{clock(last.ts)}</span>
                  {servicio && <span className="truncate text-muted-foreground max-sm:hidden">{last.service}</span>}
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className="min-w-0 truncate">
                      <Nivel level={last.level} />
                      <Mark q={q} text={last.message} />
                    </span>
                    <motion.span
                      animate={{ scale: 1 }}
                      className={cn(
                        "inline-flex shrink-0 items-center gap-0.5 self-center rounded-full px-1.5 font-sans font-medium text-[10.5px] tabular-nums leading-4",
                        last.level === "error" ? "bg-destructive/12 text-destructive-foreground" : "bg-muted text-muted-foreground",
                      )}
                      initial={freshGroup && !reduce ? { scale: 1.15 } : false}
                      key={item.lines.length}
                      transition={{ type: "spring", stiffness: 600, damping: 20 }}
                    >
                      <motion.span animate={{ rotate: isOpen ? 90 : 0 }} className="grid place-items-center" transition={{ duration: 0.15 }}>
                        <ChevronRightIcon className="size-2.5" />
                      </motion.span>
                      {item.lines.length} parecidos
                    </motion.span>
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      animate={{ height: "auto", opacity: 1 }}
                      className="overflow-hidden border-destructive/20 border-s-2 ms-3"
                      exit={{ height: 0, opacity: 0 }}
                      initial={{ height: 0, opacity: 0 }}
                      transition={reduce ? { duration: 0 } : { duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
                    >
                      {item.lines.map((l) => (
                        <Row fresh={false} key={l.id} line={l} nested q={q} reduce={reduce} servicio={servicio} terminal={Boolean(terminal)} />
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          </div>
          {/* SIMDES: cambiando de ventana, la terminal dice qué está trayendo, girando (lo de antes, tenue). */}
          {cargando && (
            <div role="status" className={cn("sticky z-10 flex items-center gap-2 bg-code px-3 py-1.5", natural ? "top-0 border-b" : "bottom-0 border-t shadow-[0_-8px_16px_-12px_rgb(0_0_0/0.25)]")}>
              <Spinner />
              <span className="min-w-0 truncate text-foreground">{cargando.texto}</span>
            </div>
          )}
          {terminal && terminal.estado !== "corriendo" && (
            <div className="px-3 pt-1.5"><Prompt cwd={cwd} ok={terminal.estado !== "fallo"} /><Caret idle /></div>
          )}
          {/* SIMDES: sin caja propia no hay «subir hasta arriba» que pida lo de antes; va al final. */}
          {natural && anteriores && quedan && (
            <button type="button" onClick={traerAnteriores} disabled={trayendo}
              className="mx-3 my-2 flex h-10 w-[calc(100%-1.5rem)] items-center justify-center rounded-lg border font-sans text-muted-foreground text-sm transition-colors enabled:hover:bg-accent disabled:opacity-60">
              {trayendo ? "Trayendo lo de antes…" : "Traer lo de antes"}
            </button>
          )}
        </div>

        <AnimatePresence>
          {pending > 0 && (
            <motion.button
              animate={{ opacity: 1, y: 0, scale: 1 }}
              className="absolute bottom-3 left-1/2 inline-flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full bg-primary px-3 font-medium text-primary-foreground text-xs shadow-lg/10 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 active:scale-[0.97]"
              exit={{ opacity: 0, y: 6, scale: 0.96 }}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              onClick={jump}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              type="button"
            >
              <ArrowDownIcon className="size-3" />
              <span className="tabular-nums">
                {pending} {pending === 1 ? "nueva" : "nuevas"}
              </span>
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* SIMDES: la barra de ventanas de tmux, con la ventana en curso invertida. */}
      {ventanas?.length > 1 && (
        <nav aria-label="Ventanas de la bitácora" className={cn("relative flex shrink-0 items-center gap-px overflow-x-auto border-t px-1.5 py-1 font-mono text-[11.5px] [scrollbar-width:none]", terminal && "bg-code")}>
          {ventanas.map((v, i) => {
            const on = v.id === ventana;
            return (
              <button key={v.id} type="button" aria-pressed={on} onClick={() => setVentana(v.id)}
                className={cn("relative isolate shrink-0 rounded-sm px-1.5 py-0.5 outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-ring",
                  on ? "text-background" : "text-muted-foreground hover:bg-foreground/8 hover:text-foreground")}>
                {on && <motion.span aria-hidden layoutId={`ventana-${uid}`} className="absolute inset-0 -z-0 rounded-sm bg-foreground" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40 }} />}
                <span className="relative"><span className={on ? undefined : "text-muted-foreground/70"}>{i}:</span>{v.nombre}{on ? "*" : ""}</span>
                {cargando?.ventana === v.id ? <Spinner className="relative ms-1 text-current" />
                  : <span className={cn("relative ms-1 tabular-nums", on ? "opacity-70" : "text-muted-foreground/70")}>{(cuentas?.[v.id] ?? cuentaVentana[v.id] ?? 0).toLocaleString("es-MX")}</span>}
              </button>
            );
          })}
        </nav>
      )}

      <Pie follow={follow} haciendo={lines[lines.length - 1]?.message} linesRef={linesRef} n={n} paused={paused} q={q} terminal={terminal} ultimoTs={ultimoTs} />
    </div>
  );
}
