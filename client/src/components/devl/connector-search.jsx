"use client";;
import {
  ArrowLeftIcon,
  CheckIcon,
  ChevronRightIcon,
  CornerDownLeftIcon,
  PlugIcon,
  RefreshCwIcon,
  SearchIcon,
  SearchXIcon,
  Settings2Icon,
  UnplugIcon,
  XIcon,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/coss/badge";
import { Button } from "@/components/coss/button";
import { Kbd } from "@/components/coss/kbd";
import { cn } from "@/lib/utils";
import { DripLoader } from "@/components/devl/drip-loaders";

const press = "transition-[scale,box-shadow,background-color] duration-150 ease-out active:scale-[0.97]";

const toneClass = {
  orange: "bg-orange-500 text-white",
  teal: "bg-teal-600 text-white",
  violet: "bg-violet-500 text-white",
  rose: "bg-rose-500 text-white",
  // SIMDES: fichas tintadas del tema (se adaptan a cada paleta y al modo oscuro).
  info: "bg-info/14 text-info-foreground",
  success: "bg-success/14 text-success-foreground",
  warning: "bg-warning/16 text-warning-foreground",
};

function ServiceIcon({
  item,
  size = "sm"
}) {
  const Icon = item.icon;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center shadow-xs/5",
        toneClass[item.tone ?? "info"],
        size === "sm" ? "size-7 rounded-lg" : "size-10 rounded-xl",
      )}
    >
      <Icon className={size === "sm" ? "size-3.5" : "size-5"} strokeWidth={2.25} />
    </span>
  );
}

function SyncBars({
  values,
  reduce
}) {
  const max = Math.max(...values, 1);
  return (
    <svg aria-hidden className="h-7 w-full" preserveAspectRatio="none" viewBox={`0 0 ${values.length * 6} 28`}>
      {values.map((v, i) => {
        const h = Math.max(2, (v / max) * 26);
        return (
          <motion.rect
            animate={{ height: h, y: 28 - h }}
            className={i === values.length - 1 ? "fill-foreground" : "fill-foreground/20"}
            initial={reduce ? false : { height: 0, y: 28 }}
            key={i}
            rx={1}
            transition={{ type: "spring", stiffness: 260, damping: 26, delay: reduce ? 0 : i * 0.02 }}
            width={4}
            x={i * 6 + 1}
          />
        );
      })}
    </svg>
  );
}

function Tile({
  label,
  children,
  className
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-background p-3 dark:bg-input/16", className)}>
      <p className="font-medium text-muted-foreground text-xs">{label}</p>
      {children}
    </div>
  );
}

function Row({
  k,
  v,
  mono
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className="shrink-0 text-muted-foreground">{k}</span>
      <span className={cn("truncate text-right font-medium", mono && "font-mono tabular-nums")}>{v}</span>
    </div>
  );
}

function useThemeRadius(scale) {
  const probe = useRef(null);
  const [radius, setRadius] = useState(scale * 10);
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    const read = () => setRadius(el.offsetWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const marker = (
    <span
      aria-hidden
      className="pointer-events-none invisible absolute h-0"
      ref={probe}
      style={{ width: `calc(var(--radius) * ${scale})` }}
    />
  );
  return [radius, marker];
}

// SIMDES: los textos de la pieza, en español por omisión del proyecto (se pueden cambiar con `textos`).
const TEXTOS = {
  raiz: "Resultados", buscar: "Buscar…", volver: "Volver", vacio: (q) => `Nada coincide con «${q}»`,
  vacioNota: "Prueba con otra palabra.", mover: "Moverse", abrir: "Abrir", atras: "Volver",
  contador: (n) => `${n} resultados`, insignia: null,
};

export function ConnectorSearch({
  connectors,
  defaultOpenId,
  onConnect,
  onDisconnect,
  onOpenSettings,
  className,
  // SIMDES: búsqueda en el servidor (`buscar(q)` → items), grupos propios, textos, el detalle de
  // cada resultado (`renderDetalle(item, { volver })`), lo de la derecha de cada fila
  // (`renderMeta(item)`), aviso al abrir (`alAbrir`), sin pie (`sinPie`) y foco del campo (`onFocusBuscar`).
  buscar,
  grupos,
  textos: textosPropios,
  renderDetalle,
  renderMeta,
  alAbrir,
  sinPie = false,
  onFocusBuscar,
  // SIMDES: dentro de un panel que ya anima su alto, el `layout` propio escalaba el contenido.
  sinLayout = false,
  // SIMDES: el texto CONTROLADO desde fuera (`consulta` + `onConsulta`): así otro campo (la barra de
  // arriba del mapa en el teléfono) y este escriben el mismo texto.
  consulta,
  onConsulta,
  // SIMDES: `popover`: la barra siempre a la vista y lo demás (lista, detalle, pie) cae debajo, como una hoja
  // flotante que se abre con `abierto` (solo opacidad y escala). `vacioNodo(q)`: qué mostrar en vez del aviso
  // de «nada» cuando no hay resultados (devuelve null para dejar el de siempre); con él no hay pie ni contador.
  popover = false,
  abierto = true,
  sinCampo = false, // SIMDES: sin su propio campo mientras no hay un detalle abierto (el campo es otro, el de la cabecera de la app)
  vacioNodo,
}) {
  const T = { ...TEXTOS, ...textosPropios };
  const [radius, radiusProbe] = useThemeRadius(1.6);
  const reduce = useReducedMotion();
  const listId = useId();
  const inputRef = useRef(null);
  const detailRef = useRef(null);
  const [items, setItems] = useState(connectors ?? []);
  const [queryLocal, setQueryLocal] = useState("");
  const query = consulta ?? queryLocal;
  const setQuery = (v) => { setQueryLocal(v); onConsulta?.(v); };
  // SIMDES: sin resultados de arranque, se abre CARGANDO (esqueletos), no con el aviso de «nada».
  const [buscando, setBuscando] = useState(Boolean(buscar) && !connectors?.length);
  // Con `buscar` y resultados de arranque (`connectors`), la primera búsqueda vacía ya está hecha.
  const sembrado = useRef(Boolean(buscar && connectors?.length));
  // SIMDES: con `buscar`, los resultados vienen del servidor (con 250 ms de calma al teclear; sin texto, ya).
  useEffect(() => { if (!buscar) setItems(connectors ?? []); }, [connectors, buscar]);
  useEffect(() => {
    if (!buscar) return undefined;
    if (sembrado.current && !query.trim()) { sembrado.current = false; return undefined; }
    sembrado.current = false;
    let vivo = true;
    const t = setTimeout(async () => {
      setBuscando(true);
      try { const r = await buscar(query.trim()); if (vivo) setItems(r ?? []); }
      finally { if (vivo) setBuscando(false); }
    }, query.trim() ? 250 : 0);
    return () => { vivo = false; clearTimeout(t); };
  }, [query, buscar]);
  const [active, setActive] = useState(0);
  const [openId, setOpenId] = useState(defaultOpenId);
  const [connecting, setConnecting] = useState(null);
  const timers = useRef(new Set());
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.current.delete(t);
      fn();
    }, ms);
    timers.current.add(t);
  };

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const t of pending) clearTimeout(t);
    };
  }, []);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hits = buscar ? items : items.filter((i) =>
      q ? `${i.name} ${i.category} ${i.description}`.toLowerCase().includes(q) : true,
    );
    if (grupos) return grupos(hits, q).filter((g) => g.items.length);
    return [
      { label: "Connected", items: hits.filter((i) => i.connection) },
      { label: "Available", items: hits.filter((i) => !i.connection) },
    ].filter((g) => g.items.length);
  }, [items, query]);
  const flat = groups.flatMap((g) => g.items);
  const activeIndex = Math.min(active, Math.max(flat.length - 1, 0));
  const open = items.find((i) => i.id === openId);
  const listRef = useRef(null);
  const [atEnd, setAtEnd] = useState(false);
  const measureEnd = () => {
    const el = listRef.current;
    if (el) setAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 2);
  };
  useEffect(measureEnd, [query, openId, items]);
  const activeId = flat[activeIndex]?.id;
  const invitacion = !open && groups.length === 0 && (!buscando || !query.trim()) ? vacioNodo?.(query) ?? null : null;
  const Envoltura = popover ? Desplegable : Directo;

  useEffect(() => {
    if (!activeId || openId) return;
    document.getElementById(`${listId}-${activeId}`)?.scrollIntoView({ block: "nearest" });
  }, [activeId, listId, openId]);

  const openItem = (id) => {
    setOpenId(id);
    alAbrir?.(items.find((i) => i.id === id));
    requestAnimationFrame(() => detailRef.current?.focus());
  };
  const back = () => {
    setOpenId(undefined);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const connect = (id) => {
    setConnecting(id);
    later(() => {
      setItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                connection: {
                  account: "northwind-ops",
                  connectedBy: "You",
                  connectedAt: "Just now",
                  scopes: (i.permissions ?? ["read"]).slice(0, 3),
                  lastSync: "Syncing…",
                  records: 0,
                  history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
                  health: "healthy",
                },
              }
            : i,
        ),
      );
      setConnecting(null);
      onConnect?.(id);
      requestAnimationFrame(() => detailRef.current?.focus());
      later(() => {
        setItems((prev) =>
          prev.map((i) =>
            i.id === id && i.connection
              ? {
                  ...i,
                  connection: {
                    ...i.connection,
                    lastSync: "Just now",
                    records: 214,
                    history: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 214],
                  },
                }
              : i,
          ),
        );
      }, 1600);
    }, 1100);
  };

  const [syncing, setSyncing] = useState(null);
  const syncNow = (id) => {
    setSyncing(id);
    later(() => {
      setItems((prev) =>
        prev.map((i) =>
          i.id === id && i.connection
            ? {
                ...i,
                connection: {
                  ...i.connection,
                  lastSync: "Just now",
                  health: "healthy",
                  records: i.connection.records + 37,
                  history: [...i.connection.history.slice(1), Math.max(...i.connection.history, 40)],
                },
              }
            : i,
        ),
      );
      setSyncing(null);
      requestAnimationFrame(() => detailRef.current?.focus());
    }, 1200);
  };

  const disconnect = (id) => {
    setItems((prev) =>
      prev.map((i) =>
        i.id === id ? { ...i, permissions: i.permissions ?? i.connection?.scopes, connection: undefined } : i,
      ),
    );
    requestAnimationFrame(() => detailRef.current?.focus());
    onDisconnect?.(id);
  };

  const onListKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (flat.length ? (Math.min(a, flat.length - 1) + 1) % flat.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (flat.length ? (Math.min(a, flat.length - 1) - 1 + flat.length) % flat.length : 0));
    } else if (e.key === "Enter" && flat[activeIndex]) {
      e.preventDefault();
      openItem(flat[activeIndex].id);
    } else if (e.key === "Escape" && query) {
      e.preventDefault();
      setQuery("");
    }
  };

  const onDetailKey = (e) => {
    if (e.key === "Escape" || (e.key === "Backspace" && e.target === e.currentTarget)) {
      e.preventDefault();
      back();
    }
  };

  const spring = reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 42 };
  const enter = reduce ? { duration: 0 } : { duration: 0.22, ease: [0.23, 1, 0.32, 1] };
  const leave = reduce ? { duration: 0 } : { duration: 0.1, ease: "easeOut" };
  const slide = reduce ? 0 : 12;

  return (
    <motion.div
      className={cn(
        popover ? "relative w-full" : "w-full max-w-[440px] overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-xs/5",
        className,
      )}
      layout={!sinLayout}
      style={popover ? undefined : { borderRadius: radius }}
      transition={spring}
    >
      {radiusProbe}
      <motion.div
        className={cn("flex h-12 items-center gap-2 px-3", popover ? "rounded-2xl border bg-popover text-popover-foreground shadow-lg/10" : "border-b", sinCampo && !open && "hidden")}
        layout="position"
        onClick={popover ? (e) => { if (e.target === e.currentTarget || !e.target.closest("button, input")) inputRef.current?.focus(); } : undefined}
        style={popover ? { borderRadius: radius } : undefined}
        transition={spring}>
        {open ? (
          <>
            <Button aria-label={T.volver} onClick={back} size="icon-sm" variant="ghost">
              <ArrowLeftIcon />
            </Button>
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm">
              <button
                className="-mx-1 shrink-0 cursor-pointer rounded-md px-1 py-1.5 text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                onClick={back}
                type="button"
              >
                {T.raiz}
              </button>
              <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/60" />
              <span className="truncate font-medium">{open.name}</span>
            </nav>
          </>
        ) : (
          <>
            <SearchIcon className="size-4 shrink-0 text-muted-foreground" />
            <input
              aria-activedescendant={flat[activeIndex] ? `${listId}-${flat[activeIndex].id}` : undefined}
              aria-controls={listId}
              aria-expanded
              aria-label={T.buscar}
              autoComplete="off"
              onFocus={onFocusBuscar}
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/72"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onListKey}
              placeholder={T.buscar}
              ref={inputRef}
              role="combobox"
              value={query}
            />
            {/* SIMDES: el «Buscando…» va en la lista (aquí era un punto suelto) */}
            {T.insignia && !query ? <Badge className="shrink-0" size="sm" variant="outline">{T.insignia(items)}</Badge> : null}
            {/* SIMDES: borrar lo escrito de un toque */}
            <AnimatePresence initial={false}>
              {query && (
                <motion.button
                  animate={{ opacity: 1, scale: 1 }}
                  aria-label="Borrar la búsqueda"
                  className="-me-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring active:scale-95"
                  exit={{ opacity: 0, scale: 0.6 }}
                  initial={{ opacity: 0, scale: 0.6 }}
                  key="borrar"
                  onClick={() => { setQuery(""); setActive(0); inputRef.current?.focus(); }}
                  transition={enter}
                  type="button"
                >
                  <XIcon className="size-4" />
                </motion.button>
              )}
            </AnimatePresence>
          </>
        )}
      </motion.div>

      <Envoltura abierto={abierto} radius={radius}>
      <AnimatePresence initial={false} mode="wait">
        {open ? (
          <motion.div
            animate={{ opacity: 1, x: 0, transition: enter }}
            aria-label={`${open.name} details`}
            className="flex flex-col gap-4 p-4 outline-none"
            exit={{ opacity: 0, transition: leave }}
            initial={{ opacity: 0, x: slide }}
            key={`detail-${open.id}`}
            onKeyDown={onDetailKey}
            ref={detailRef}
            role="region"
            tabIndex={-1}
          >
            {renderDetalle ? renderDetalle(open, { volver: back }) : (<>
            <div className="flex items-center gap-3">
              <ServiceIcon item={open} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="truncate font-medium text-sm">{open.name}</h3>
                  <AnimatePresence initial={false} mode="popLayout">
                    {open.connection ? (
                      <motion.span
                        animate={{ opacity: 1, scale: 1 }}
                        initial={{ opacity: 0, scale: 0.95 }}
                        key="on"
                        transition={enter}
                      >
                        <Badge size="sm" variant={open.connection.health === "healthy" ? "success" : "warning"}>
                          {open.connection.health === "healthy" ? "Connected" : "Needs attention"}
                        </Badge>
                      </motion.span>
                    ) : (
                      <motion.span animate={{ opacity: 1 }} initial={{ opacity: 0 }} key="off" transition={enter}>
                        <Badge size="sm" variant="secondary">
                          Not connected
                        </Badge>
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
                <p className="truncate text-muted-foreground text-xs">{open.description}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
              {open.connection ? (
                <>
                  <Tile label="Connection">
                    <div className="flex flex-col gap-1.5">
                      <Row k="Account" mono v={open.connection.account} />
                      <Row k="By" v={open.connection.connectedBy} />
                      <Row k="Since" v={open.connection.connectedAt} />
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {open.connection.scopes.map((s) => (
                        <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground" key={s}>
                          {s}
                        </span>
                      ))}
                    </div>
                  </Tile>
                  <Tile label="Sync">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-lg tabular-nums leading-none">
                        {open.connection.records.toLocaleString("en-US")}
                      </span>
                      <span className="text-muted-foreground text-xs">records / 24h</span>
                    </div>
                    <SyncBars reduce={reduce} values={open.connection.history} />
                    <div className="flex items-center gap-1.5 text-xs">
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          open.connection.health === "healthy" ? "bg-success" : "bg-warning",
                        )}
                      />
                      <span className="text-muted-foreground">Last sync</span>
                      <span className="ms-auto font-medium tabular-nums">{open.connection.lastSync}</span>
                    </div>
                  </Tile>
                </>
              ) : (
                <>
                  <Tile label="About">
                    <div className="flex flex-col gap-1.5">
                      <Row k="Category" v={open.category} />
                      <Row k="Sign-in" v={open.auth ?? "OAuth"} />
                      <Row k="Sync" v={open.direction ?? "One-way"} />
                    </div>
                    <p className="mt-auto text-muted-foreground text-xs">Takes about a minute. You can disconnect any time.</p>
                  </Tile>
                  <Tile label="It will ask for">
                    <ul className="flex flex-col gap-1.5">
                      {(open.permissions ?? []).map((p) => (
                        <li className="flex items-center gap-1.5 text-xs" key={p}>
                          <CheckIcon className="size-3 shrink-0 text-success" strokeWidth={3} />
                          <span className="truncate font-mono text-[11px]">{p}</span>
                        </li>
                      ))}
                    </ul>
                  </Tile>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              {open.connection ? (
                <>
                  <Button className={cn("flex-1", press)} onClick={() => onOpenSettings?.(open.id)} variant="outline">
                    <Settings2Icon />
                    Settings
                  </Button>
                  <Button
                    className={cn("flex-1", press)}
                    loading={syncing === open.id}
                    onClick={() => syncNow(open.id)}
                    variant="outline"
                  >
                    <RefreshCwIcon />
                    Sync now
                  </Button>
                  <Button
                    aria-label={`Disconnect ${open.name}`}
                    className={press}
                    onClick={() => disconnect(open.id)}
                    size="icon"
                    variant="destructive-outline"
                  >
                    <UnplugIcon />
                  </Button>
                </>
              ) : (
                <Button
                  className={cn("flex-1", press)}
                  loading={connecting === open.id}
                  onClick={() => connect(open.id)}
                >
                  <PlugIcon />
                  Connect {open.name}
                </Button>
              )}
            </div>
            </>)}
          </motion.div>
        ) : (
          <motion.div
            animate={{ opacity: 1, x: 0, transition: enter }}
            exit={{ opacity: 0, transition: leave }}
            initial={{ opacity: 0, x: -slide }}
            key="list"
          >
            {/* SIMDES: la invitación (sin resultados) va fuera de la lista: no se recorta a su alto máximo. */}
            {invitacion}
            <div
              aria-label="Connectors"
              className={cn(
                "max-h-[292px] scroll-py-1.5 overflow-y-auto p-1.5 transition-[mask-size]",
                !atEnd && "mask-b-from-[calc(100%-2.5rem)]",
                invitacion && "hidden",
              )}
              id={listId}
              onScroll={measureEnd}
              ref={listRef}
              role="listbox"
            >
              {/* SIMDES: mientras busca, lo dice (los resultados de antes se quedan debajo, tenues). */}
              <AnimatePresence initial={false}>
                {buscando && query.trim() && (
                  <motion.div
                    animate={{ height: "auto", opacity: 1 }}
                    className="overflow-hidden"
                    exit={{ height: 0, opacity: 0 }}
                    initial={{ height: 0, opacity: 0 }}
                    key="buscando"
                    role="status"
                    transition={enter}
                  >
                    <div className="flex items-center gap-2.5 px-2 py-2 text-muted-foreground text-sm">
                      <DripLoader variant="split" size={18} siempre className="shrink-0 text-primary" />
                      <span className="truncate">Buscando «{query.trim()}»…</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              {groups.length === 0 && buscando && !invitacion && (
                <div aria-hidden className="grid gap-1 p-0.5">
                  <span className="mx-1.5 mt-1.5 mb-1 h-3 w-20 animate-pulse rounded bg-muted" />
                  {[0, 1, 2, 3].map((i) => (
                    <span className="flex items-center gap-3 rounded-lg px-1.5 py-1.5" key={i} style={{ animationDelay: `${i * 90}ms` }}>
                      <span className="size-8 shrink-0 animate-pulse rounded-lg bg-muted" />
                      <span className="grid flex-1 gap-1.5">
                        <span className="h-3 animate-pulse rounded bg-muted" style={{ width: `${70 - i * 9}%` }} />
                        <span className="h-2.5 animate-pulse rounded bg-muted/70" style={{ width: `${52 - i * 6}%` }} />
                      </span>
                    </span>
                  ))}
                </div>
              )}
              {groups.length === 0 && !buscando && !invitacion && (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <SearchXIcon className="size-5 text-muted-foreground" />
                  <p className="text-sm">{query ? T.vacio(query) : T.vacioNota}</p>
                  {query && <p className="text-muted-foreground text-xs">{T.vacioNota}</p>}
                </div>
              )}
              <AnimatePresence initial={false} mode="popLayout">
              {groups.map((g) => (
                <motion.div
                  animate={{ opacity: buscando && query.trim() ? 0.55 : 1 }}
                  aria-label={g.label}
                  className="not-first:mt-1.5"
                  exit={{ opacity: 0, transition: leave }}
                  initial={{ opacity: 0 }}
                  key={g.label}
                  layout={reduce ? false : "position"}
                  role="group"
                  transition={spring}
                >
                  <p className="px-2 pt-1.5 pb-1 font-medium text-muted-foreground text-xs">{g.label}</p>
                  {g.items.map((item) => {
                    const idx = flat.indexOf(item);
                    const isActive = idx === activeIndex;
                    return (
                      <motion.div
                        animate={{ opacity: 1, y: 0, scale: 1, transition: { ...spring, delay: reduce ? 0 : Math.min(idx, 8) * 0.03 } }}
                        exit={{ opacity: 0, scale: 0.97, transition: leave }}
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        layout={reduce ? false : "position"}
                        aria-selected={isActive}
                        className={cn(
                          "relative flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5",
                          isActive && "bg-accent",
                        )}
                        id={`${listId}-${item.id}`}
                        key={item.id}
                        onClick={() => openItem(item.id)}
                        onMouseMove={() => idx !== activeIndex && setActive(idx)}
                        role="option"
                      >
                        <ServiceIcon item={item} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium text-sm">{item.name}</span>
                          <span className="block truncate text-muted-foreground text-xs">{item.category}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          {renderMeta ? renderMeta(item) : item.connection ? (
                            <span className="flex items-center gap-1.5 text-muted-foreground text-xs tabular-nums">
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  item.connection.health === "healthy" ? "bg-success" : "bg-warning",
                                )}
                              />
                              {item.connection.lastSync}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-xs">Connect</span>
                          )}
                          <Kbd className={cn(isActive ? "opacity-100" : "opacity-0")}>
                            <CornerDownLeftIcon />
                          </Kbd>
                        </span>
                      </motion.div>
                    );
                  })}
                </motion.div>
              ))}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {!sinPie && !invitacion && <motion.div
        className="flex h-10 items-center gap-3 border-t bg-muted/40 px-3 text-muted-foreground text-xs"
        layout="position"
        transition={spring}
      >
        {open ? (
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd> {T.atras}
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1.5">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> {T.mover}
            </span>
            <span className="flex items-center gap-1.5">
              <Kbd>
                <CornerDownLeftIcon />
              </Kbd>
              {T.abrir}
            </span>
          </>
        )}
        <span className="ms-auto tabular-nums">{T.contador(flat.length)}</span>
      </motion.div>}
      </Envoltura>
    </motion.div>
  );
}

const Directo = ({ children }) => children;

// SIMDES: la hoja que cae bajo la barra (modo `popover`): opacidad y escala desde arriba, nada de alto animado.
function Desplegable({ abierto, radius, children }) {
  return (
    <AnimatePresence initial={false}>
      {abierto && (
        <motion.div
          animate={{ opacity: 1, scaleY: 1, transition: { type: "spring", stiffness: 520, damping: 38 } }}
          className="absolute inset-x-0 top-full z-10 mt-2 max-h-[var(--alto-hoja,calc(100dvh-8rem))] overflow-y-auto overscroll-contain rounded-2xl border bg-popover text-popover-foreground shadow-lg/10"
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          initial={{ opacity: 0, scaleY: 0.94 }}
          key="hoja"
          style={{ transformOrigin: "top", borderRadius: radius }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
