"use client";;
import { pasaElUmbral } from "@/lib/gestoCerrar";
import { Popover } from "@base-ui/react/popover";
import {
  ArchiveIcon,
  AtSignIcon,
  BellIcon,
  BellOffIcon,
  BellRingIcon,
  CheckCheckIcon,
  CheckIcon,
  CircleIcon,
  KeyRoundIcon,
  MessageSquareIcon,
  RocketIcon,
  UserRoundPlusIcon,
  XIcon,
  SproutIcon,
  StoreIcon,
  CloudSunIcon,
  ArrowRightIcon,
  FileTextIcon,
  ChevronDownIcon,
} from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/coss/button";
import { Popover as PopoverMas, PopoverPopup as PopoverMasPopup, PopoverTrigger as PopoverMasTrigger } from "@/components/coss/popover";
import { Tabs, TabsList, TabsTab } from "@/components/coss/tabs";
import { cn } from "@/lib/utils";
import { DripBadge } from "@/components/devl/drip-badge";
import { EMERGE, resortes } from "@/lib/resortes";

const TONES = {
  violet: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  sky: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  emerald: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  amber: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  rose: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  teal: "bg-teal-500/15 text-teal-700 dark:text-teal-300",
  hoja: "bg-success/14 text-success-foreground",
};

const PESTANAS_DEFECTO = [
  { value: "all", label: "Todos", siempre: true },
  { value: "mentions", label: "Del equipo", filtro: (n) => ["mention", "assign", "access"].includes(n.kind) },
  { value: "unread", label: "Sin leer", siempre: true, filtro: (n) => !n.read },
];

const KIND_ICON = {
  mention: <AtSignIcon />,
  comment: <MessageSquareIcon />,
  assign: <UserRoundPlusIcon />,
  access: <KeyRoundIcon />,
  deploy: <RocketIcon />,
  propuesta: <SproutIcon />,
  catalogo: <StoreIcon />,
  clima: <CloudSunIcon />,
  documento: <FileTextIcon />,
};

const initials = (name) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

const GAP_PESTANAS = 4; // gap-1
const RELLENO_PESTANAS = 20; // px-2.5 a cada lado

/**
 * Las pestañas que CABEN en el ancho de la barra; las demás van a un botón «Más» con su cuenta (un Popover). Si la
 * pestaña elegida queda en el menú, el botón lleva su nombre. Sin flechas ni desplazamiento oculto: antes la tira
 * se desplazaba sola y las últimas quedaban cortadas. Se miden los anchos reales de cada pestaña (una vez, con todas
 * a la vista, antes de pintar) y se recalcula cuando cambia el ancho de la barra o el texto/cuenta de alguna.
 */
function BarraPestanas({ pestanas, contar, elegida, elegir }) {
  const [caja, setCaja] = useState(null);
  const [medidas, setMedidas] = useState(null); // { firma, w: [ancho de cada pestaña] }
  const [ancho, setAncho] = useState(0);
  const [abierto, setAbierto] = useState(false);
  const firma = pestanas.map((p) => p.value + ":" + p.label + ":" + contar[p.value]).join("|");
  const midiendo = medidas?.firma !== firma;
  useLayoutEffect(() => {
    if (!caja || !midiendo) return;
    setMedidas({ firma, w: [...caja.querySelectorAll('[data-slot="tabs-tab"]')].map((e) => e.offsetWidth) });
  }, [caja, midiendo, firma]);
  useLayoutEffect(() => {
    if (!caja) return undefined;
    setAncho(caja.clientWidth);
    const ro = new ResizeObserver(() => setAncho(caja.clientWidth));
    ro.observe(caja);
    return () => ro.disconnect();
  }, [caja]);

  let caben = pestanas.length;
  if (!midiendo && ancho > 0) {
    const suma = (k) => medidas.w.slice(0, k).reduce((a, b) => a + b, 0) + GAP_PESTANAS * Math.max(0, k - 1);
    const hueco = ancho - RELLENO_PESTANAS;
    if (suma(caben) > hueco) {
      // Lo que ocupa «Más»: lo que mide la pestaña elegida (si queda en el menú lleva su nombre, más la flecha) o un mínimo.
      const reserva = GAP_PESTANAS + Math.max(64, (medidas.w[pestanas.findIndex((p) => p.value === elegida)] ?? 0) + 20);
      while (caben > 1 && suma(caben) > hueco - reserva) caben--;
    }
  }
  const aMano = midiendo ? pestanas : pestanas.slice(0, caben);
  const resto = midiendo ? [] : pestanas.slice(caben);
  const activaEnMenu = resto.find((p) => p.value === elegida);
  const pestana = (p) => (
    <TabsTab className="h-9 gap-1.5 px-2 text-[13px] sm:h-9 sm:text-[13px]" key={p.value} value={p.value}>
      {p.label}
      <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[10px] text-muted-foreground tabular-nums">{contar[p.value]}</span>
    </TabsTab>
  );
  return (
    <TabsList className={cn("w-full justify-start gap-1 overflow-hidden border-b px-2.5 py-0! *:data-[slot=tabs-tab]:shrink-0 *:data-[slot=tabs-tab]:grow-0", midiendo && "invisible")} ref={setCaja} variant="underline">
      {aMano.map(pestana)}
      {resto.length > 0 && (
        <PopoverMas onOpenChange={setAbierto} open={abierto}>
          <PopoverMasTrigger
            className={cn("relative inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap px-2 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", activaEnMenu && "font-medium text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground")}
            data-testid="pestanas-mas"
          >
            {activaEnMenu ? activaEnMenu.label : "Más"}
            {activaEnMenu && <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[10px] text-muted-foreground tabular-nums">{contar[activaEnMenu.value]}</span>}
            <ChevronDownIcon className="size-3.5" />
          </PopoverMasTrigger>
          <PopoverMasPopup align="end" className="min-w-44" sideOffset={4}>
            <div className="grid w-full gap-0.5 p-1" role="group" aria-label="Más pestañas">
              {resto.map((p) => (
                // Un botón y no TabsTab: el menú vive en un portal, fuera de la lista de pestañas.
                <button aria-pressed={elegida === p.value} className={cn("flex h-8 w-full cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-[13px] outline-none hover:bg-accent focus-visible:bg-accent", elegida === p.value && "bg-accent font-medium")} key={p.value} onClick={() => { elegir(p.value); setAbierto(false); }} type="button">
                  {p.label}
                  <span className="rounded-full bg-muted px-1.5 py-px font-medium text-[10px] text-muted-foreground tabular-nums">{contar[p.value]}</span>
                </button>
              ))}
            </div>
          </PopoverMasPopup>
        </PopoverMas>
      )}
    </TabsList>
  );
}

export function NotificationCentre({
  notifications,
  defaultOpen = false,
  onRequest,
  onVerMas,
  // SIMDES: en lugar del engrane (abría Preferencias, que ya está a un toque), silenciar
  // o volver a recibir los avisos aquí mismo: { apagados, alternar }.
  silencio,
  // SIMDES: lo que está trabajando ahora (el bot de tiendas): va arriba de la lista y
  // `ocupado` pone un punto vivo en la campana.
  arriba,
  ocupado = false,
  // SIMDES: avisos que no están en la lista de abajo (lo que terminó el bot) pero sí cuentan en la campana.
  extraSinLeer = 0,
  hojita,
  // SIMDES: datos reales. Abierto controlado (los avisos de la app lo abren),
  // qué hacer al tocar un aviso, al marcar todo y qué decir sin avisos.
  abierto,
  onAbiertoChange,
  onAbrirAviso,
  onMarcarTodo,
  vacio,
  // SIMDES: las pestañas, cada una con su filtro: [{ value, label, filtro(n) }].
  pestanas = PESTANAS_DEFECTO,
  className
}) {
  const reduce = useReducedMotion();
  const [items, setItems] = useState(notifications);
  // SIMDES: los avisos llegan del API y cambian; la lista los sigue.
  useEffect(() => { setItems(notifications); }, [notifications]);
  const [tab, setTab] = useState("all");
  const [answered, setAnswered] = useState({});
  const [archived, setArchived] = useState(null);
  const undoTimer = useRef(undefined);
  const popupRef = useRef(null);
  useEffect(() => () => clearTimeout(undoTimer.current), []);

  const unreadLista = items.filter((n) => !n.read).length;
  const unread = unreadLista + extraSinLeer;
  // SIMDES: `cuenta` fija la cifra de una pestaña cuyo contenido no viene de la lista (la del asistente);
  // `extra` suma lo que cuenta aparte (búsquedas del bot sin ver en «Sin leer»).
  const counts = Object.fromEntries(pestanas.map((p) => [p.value, p.cuenta ?? ((p.filtro ? items.filter(p.filtro).length : items.length) + (p.extra ?? 0))]));
  // Una pestaña de tipo sin avisos no se enseña (Todos y Sin leer, siempre).
  const pestanasVisibles = pestanas.filter((p) => p.siempre || counts[p.value] > 0 || p.value === tab);
  const arribaVisible = typeof arriba === "function" ? arriba(tab) : arriba;

  const visible = useMemo(() => {
    const pestana = pestanas.find((p) => p.value === tab);
    // Una pestaña que solo enseña lo de arriba (`soloArriba`: el asistente) no lleva avisos de la lista.
    const list = pestana?.soloArriba ? [] : pestana?.filtro ? items.filter(pestana.filtro) : items;
    const groups = [];
    for (const n of list) {
      const g = groups.find((x) => x.title === n.group);
      if (g) g.items.push(n);
      else groups.push({ title: n.group, items: [n] });
    }
    return groups;
  }, [items, tab, pestanas]);

  const setRead = (id, read) => setItems((list) => list.map((n) => (n.id === id ? { ...n, read } : n)));
  const markAll = () => { setItems((list) => list.map((n) => ({ ...n, read: true }))); onMarcarTodo?.(); };
  const archive = (id) => {
    const index = items.findIndex((n) => n.id === id);
    if (index < 0) return;
    setArchived({ item: items[index], index });
    setItems((list) => list.filter((n) => n.id !== id));
    clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setArchived(null), 5000);
  };
  const undo = () => {
    if (!archived) return;
    setItems((list) => {
      const next = [...list];
      next.splice(Math.min(archived.index, next.length), 0, archived.item);
      return next;
    });
    setArchived(null);
    clearTimeout(undoTimer.current);
  };
  const answer = (item, approved) => {
    setAnswered((a) => ({ ...a, [item.id]: approved }));
    setRead(item.id, true);
    onRequest?.(item, approved);
  };

  const ease = [0.23, 1, 0.32, 1];

  return (
    <Popover.Root {...(abierto === undefined ? { defaultOpen } : { open: abierto, onOpenChange: onAbiertoChange })}>
      <Popover.Trigger
        aria-label={`${unread ? `Avisos, ${unread} sin leer` : "Avisos"}${ocupado ? ", hay algo trabajando" : ""}`}
        className={cn(
          "relative inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border bg-popover text-foreground shadow-xs/5 outline-none transition-[background-color,scale] duration-150 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background active:scale-[0.97] data-popup-open:bg-accent sm:size-8 dark:bg-input/32",
          className,
        )}
      >
        <BellIcon className="size-4" />
        <AnimatePresence initial={false}>
          {ocupado && (
            <motion.span
              animate={{ opacity: 1, scale: 1 }}
              aria-hidden
              className="absolute right-0.5 bottom-0.5 flex size-2"
              exit={{ opacity: 0, scale: 0.4 }}
              initial={{ opacity: 0, scale: 0.4 }}
              transition={{ duration: 0.18, ease }}
            >
              <span className="absolute inset-0 animate-ping rounded-full bg-info/60 motion-reduce:hidden" />
              <span className="relative size-2 rounded-full bg-info ring-2 ring-background" />
            </motion.span>
          )}
        </AnimatePresence>
        {/* SIMDES: la cuenta es la gota de devl (drip-badge): al subir cae una gotita, al bajar se parte. */}
        <DripBadge className="absolute top-0 right-0" count={unread} max={9} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner align="end" className="z-50" collisionPadding={16} sideOffset={8}>
          <Popover.Popup
            className={cn("@container flex max-h-[calc(100dvh-var(--alto-dock,0px)-5.5rem)] w-[min(440px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-lg/5 outline-none", EMERGE)}
            initialFocus={(type) => (type === "keyboard" ? true : type === "" ? false : popupRef.current)}
            ref={popupRef}
          >
            {/* La cabecera se parte si no cabe (letra grande, pantalla angosta): en contenedores angostos el botón queda
                solo con su ícono, y al reacomodarse rebota (layout) en vez de saltar. */}
            <motion.div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-4 pt-3.5 pb-2" layout transition={reduce ? { duration: 0 } : resortes.gota}>
              <Popover.Title className="font-semibold text-sm">Avisos</Popover.Title>
              <motion.div className="ms-auto flex items-center gap-0.5" layout transition={reduce ? { duration: 0 } : resortes.gota}>
                <Button aria-label="Marcar todo como leído" className="text-muted-foreground" disabled={!unreadLista} onClick={markAll} size="xs" variant="ghost">
                  <CheckCheckIcon />
                  <span className="@max-[20rem]:sr-only">Marcar todo como leído</span>
                </Button>
                {silencio && (
                  <Button aria-label={silencio.apagados ? "Volver a recibir avisos" : "Silenciar avisos"} aria-pressed={silencio.apagados} className="relative overflow-hidden text-muted-foreground" onClick={silencio.alternar} size="icon-xs" title={silencio.apagados ? "Volver a recibir avisos" : "Silenciar avisos"} variant="ghost">
                    <AnimatePresence initial={false} mode="popLayout">
                      <motion.span
                        animate={{ rotate: 0, scale: 1, opacity: 1 }}
                        className="grid place-items-center"
                        exit={{ rotate: 25, scale: 0.5, opacity: 0 }}
                        initial={reduce ? false : { rotate: -25, scale: 0.5, opacity: 0 }}
                        key={silencio.apagados ? "off" : "on"}
                        transition={{ type: "spring", stiffness: 520, damping: 26 }}
                      >
                        {silencio.apagados ? <BellOffIcon /> : <BellRingIcon />}
                      </motion.span>
                    </AnimatePresence>
                  </Button>
                )}
              </motion.div>
            </motion.div>
            <Tabs onValueChange={(v) => setTab(v)} value={tab}>
              <BarraPestanas contar={counts} elegida={tab} elegir={setTab} pestanas={pestanasVisibles} />
            </Tabs>
            {/* Sin indicador propio: en el iPhone se veían dos barras de desplazamiento a la derecha (reportado). */}
            <div className="relative h-[min(26.25rem,60vh)] min-h-16 overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tabpanel">
              {/* SIMDES: lo de arriba depende de la pestaña (función): antes salía en TODAS y, largo, empujaba los
                  avisos filtrados fuera de la vista: cambiar de pestaña parecía no hacer nada (reportado). */}
              {arribaVisible}
              {visible.length === 0 && arribaVisible && pestanas.find((p) => p.value === tab)?.soloArriba ? null : visible.length === 0 ? (
                <div className={cn("flex flex-col items-center justify-center gap-1 px-8 text-center", arriba ? "py-10" : "h-full")}>
                  <span className="mb-2">{hojita ? hojita("feliz", 56) : <BellOffIcon className="size-4.5" />}</span>
                  <p className="font-medium text-sm">{vacio?.titulo ?? "Estás al día"}</p>
                  <p className="text-pretty text-muted-foreground text-xs">
                    {vacio?.texto ?? (tab === "mentions" ? "Cuando alguien del equipo te pida algo, aparece aquí." : "Las propuestas, el catálogo y el clima te avisan aquí.")}
                  </p>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  {visible.map((group) => (
                    <motion.section
                      exit={{ opacity: 0 }}
                      key={group.title}
                      layout={reduce ? false : "position"}
                      transition={{ duration: 0.2, ease }}
                    >
                      <h3 className="sticky top-0 z-20 bg-popover px-4 pt-2.5 pb-1 font-medium text-xs text-muted-foreground">
                        {group.title}
                      </h3>
                      <AnimatePresence initial={false}>
                        {group.items.map((n) => (
                          <Row
                            answered={answered[n.id]}
                            item={n}
                            key={n.id}
                            onAnswer={(approved) => answer(n, approved)}
                            onArchive={() => archive(n.id)}
                            onOpen={() => { setRead(n.id, true); onAbrirAviso?.(n); }}
                            onToggleRead={() => setRead(n.id, !n.read)}
                            reduce={!!reduce}
                            hojita={hojita}
                          />
                        ))}
                      </AnimatePresence>
                    </motion.section>
                  ))}
                </AnimatePresence>
              )}
            </div>
            <div className="relative flex min-h-10 items-center border-t px-4 py-1.5 text-xs">
              <AnimatePresence initial={false} mode="popLayout">
                {archived ? (
                  <motion.div
                    animate={{ opacity: 1, y: 0 }}
                    className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1"
                    exit={{ opacity: 0, y: -6 }}
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    key="undo"
                    transition={{ duration: 0.18, ease }}
                  >
                    <span className="truncate text-muted-foreground">
                      Archivaste el aviso de <span className="text-foreground">{archived.item.actor.name}</span>
                    </span>
                    <Button className="-me-2" onClick={undo} size="xs" variant="ghost">
                      Deshacer
                    </Button>
                  </motion.div>
                ) : (
                  <motion.div
                    animate={{ opacity: 1, y: 0 }}
                    className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 text-muted-foreground"
                    exit={{ opacity: 0, y: -6 }}
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    key="hint"
                    transition={{ duration: 0.18, ease }}
                  >
                    <span className="whitespace-nowrap">{unread ? `${unread} sin leer` : "Todo leído"}</span>
                    {onVerMas && <Popover.Close render={<Button className="-me-2" size="xs" variant="ghost" />} onClick={onVerMas}>Ver más notificaciones <ArrowRightIcon /></Popover.Close>}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function Row({
  item,
  answered,
  reduce,
  hojita,
  onOpen,
  onToggleRead,
  onArchive,
  onAnswer
}) {
  const ease = [0.23, 1, 0.32, 1];
  const tone = TONES[item.actor.tone ?? "sky"];
  return (
    <motion.div
      className="overflow-hidden"
      exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
      layout={reduce ? false : "position"}
      transition={{ duration: 0.2, ease }}
      // SIMDES: en táctil, deslizar de lado archiva (los botones no caben): el mismo gesto de todos los avisos (lib/gestoCerrar.js).
      drag={typeof window !== "undefined" && matchMedia("(hover: none)").matches ? "x" : false}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.6}
      dragDirectionLock
      onDragEnd={(_, i) => { if (pasaElUmbral(i)) onArchive() }}
    >
      <div className="group/row relative flex gap-3 px-4 py-2.5 transition-colors duration-150 has-[[data-open]:focus-visible]:bg-accent [@media(hover:hover)]:hover:bg-accent/60">
        <button
          aria-label={`${item.actor.name} ${item.action} ${item.target ?? ""}`.trim()}
          className="absolute inset-0 z-0 cursor-pointer outline-none"
          data-open=""
          onClick={onOpen}
          type="button"
        />
        <span className="pointer-events-none relative mt-0.5 size-8 shrink-0">
          {item.actor.hojita && hojita ? <span className="flex size-8 items-center justify-center">{hojita(item.actor.animo ?? "contento", 32)}</span>
            : <span className={cn("flex size-8 items-center justify-center rounded-full font-semibold text-[11px] [&_svg]:size-4", tone)}>{item.actor.icono ?? initials(item.actor.name)}</span>}
          <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-popover text-muted-foreground ring-2 ring-popover [&_svg]:size-2.5">
            {KIND_ICON[item.kind]}
          </span>
        </span>
        <div className="pointer-events-none relative min-w-0 flex-1 pe-4">
          <p className={cn("text-pretty text-[13px] leading-snug transition-colors duration-200", item.read ? "text-muted-foreground" : "text-foreground")}>
            <span className="font-medium text-foreground">{item.actor.name}</span> {item.action}
            {item.target && (
              <>
                {" "}
                <span className="font-medium text-foreground">{item.target}</span>
              </>
            )}
          </p>
          {item.snippet && (
            <p className="mt-1 line-clamp-2 border-s-2 ps-2 text-muted-foreground text-xs leading-relaxed">{item.snippet}</p>
          )}
          {item.request && (
            <div className="pointer-events-auto relative z-10 mt-2 flex h-7 items-center gap-1.5 sm:h-6">
              <AnimatePresence initial={false} mode="popLayout">
                {answered === undefined ? (
                  <motion.div className="flex gap-1.5" exit={{ opacity: 0, scale: 0.96 }} key="ask" transition={{ duration: 0.15 }}>
                    <Button onClick={() => onAnswer(true)} size="xs">
                      {item.request.si ?? "Aprobar"}
                    </Button>
                    <Button onClick={() => onAnswer(false)} size="xs" variant="outline">
                      {item.request.no ?? "Rechazar"}
                    </Button>
                  </motion.div>
                ) : (
                  <motion.span
                    animate={{ opacity: 1, x: 0 }}
                    className="flex items-center gap-1 font-medium text-muted-foreground text-xs"
                    initial={reduce ? false : { opacity: 0, x: -4 }}
                    key="done"
                    transition={{ duration: 0.2, ease }}
                  >
                    {answered ? <CheckIcon className="size-3.5 text-success" /> : <XIcon className="size-3.5" />}
                    {answered ? (item.request.hecho ?? "Aprobado") : "Rechazado"}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          )}
          <p className="mt-1 text-muted-foreground text-xs tabular-nums">
            {item.time}
            {item.place && <> · {item.place}</>}
          </p>
        </div>
        <motion.span
          animate={{ opacity: item.read ? 0 : 1, scale: item.read ? 0.4 : 1 }}
          aria-hidden
          className="pointer-events-none absolute top-4 right-4 size-2 rounded-full bg-info"
          initial={false}
          transition={{ duration: 0.18, ease }}
        />
        <div className="absolute top-1.5 right-2 z-10 flex items-center gap-0.5 rounded-lg border bg-popover p-0.5 opacity-100 shadow-xs/5 [@media(hover:none)]:hidden transition-opacity duration-150 group-focus-within/row:opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/row:opacity-100">
          <Button aria-label={item.read ? "Marcar como no leído" : "Marcar como leído"} onClick={onToggleRead} size="icon-xs" title={item.read ? "Marcar como no leído" : "Marcar como leído"} variant="ghost">
            {item.read ? <CircleIcon /> : <CheckIcon />}
          </Button>
          <Button aria-label="Archivar" onClick={onArchive} size="icon-xs" title="Archivar" variant="ghost">
            <ArchiveIcon />
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
