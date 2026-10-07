/**
 * El valor de la capa de datos en un punto: una anotación (pedido con un
 * dibujo), con ratón y con el dedo:
 *
 *                      ┌────────────────┐
 *                      │ ● 135.5 mm/mes │
 *                     /└────────────────┘
 *                    /
 *                  ●  ← el cursor, o donde se tocó/hizo clic
 *
 * Una línea sale del punto en diagonal hasta la tarjeta (arriba a la
 * derecha; a la izquierda o abajo si ahí no cabe). Dos modos (`fija`):
 *
 *   · FLOTANTE (ratón, al pasar): sigue al cursor; sin ×. Se cierra al
 *     salir del mapa o quedarse sin dato (`GRACIA_MS`, para no cerrarse en
 *     cada celda vacía que cruza).
 *   · FIJA, una "banderita" (clic, o tocar con el dedo; puede haber varias):
 *     ANCLADA a su punto. Se mueva el mapa como se mueva, lo sigue y no
 *     desaparece: si el punto sale de la vista, en el borde queda una
 *     flechita que apunta hacia él (tocarla lleva ahí). Se quita con su ×.
 *
 * Los controles del mapa (el "hub" de cada lado) EMPUJAN la tarjeta hacia el
 * lado libre, con un resorte, en vez de quedar encima de ellos; la línea
 * sigue unida al punto, que no se mueve.
 *
 * Va encima de todo lo del mapa (pero debajo de las ventanas y avisos) y
 * nunca se sale de él; se abre y se cierra con animación (la línea se dibuja
 * desde el punto y luego crece la tarjeta); el número rueda (Counter).
 *
 * La POSICIÓN se escribe directo en el DOM (`transform`) en cada movimiento,
 * sin leer cajas por cuadro (forzaba a recalcular la página: en el iPhone se
 * veía a saltos). API por `ref`: `mover(punto, dato, contenedor)`,
 * `seguir(punto, contenedor, fuera)`, `sinDato()`, `ocultar()`, `abierta()`.
 * La fija también se abre sola con `inicio` y avisa al cerrarse (`onCerrar`).
 *
 * En el mapa grande cada toque deja una banderita (una "chincheta"), con
 * capa o sin ella: sin capa dice solo "Punto N". TOCARLA la elige
 * (`onElegir`): la tarjeta de coordenadas pasa a enseñar ese punto, y la
 * elegida se distingue (`elegida`). Pedido: "si tengo 3 chinchetas y
 * selecciono la primera, los datos cambian a ese valor".
 * `cambiarDato(dato)`: otra capa elegida, el mismo punto.
 */
import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { IonIcon } from '@ionic/react';
import { closeOutline, pinOutline } from 'ionicons/icons';
import Counter from './bits/Counter';
import { animacionesActivas } from '../utils/movimiento';
import './ValorCapaCursor.css';

// El largo (en cada eje) de la línea diagonal del punto a la tarjeta.
const GUIA = 30;
const MARGEN = 8;
const GRACIA_MS = 220;
// La flechita de "está por allá", a esta distancia del borde del mapa.
const MARGEN_FLECHA = 22;
// Las columnas de controles de cada lado: empujan la tarjeta.
const HUB = '.maplibregl-ctrl-top-right > *, .maplibregl-ctrl-bottom-right > *, .maplibregl-ctrl-top-left > *, .maplibregl-ctrl-bottom-left > *';
// El resorte del empuje (por cuadro, a mano: el destino cambia cada cuadro).
const RIGIDEZ = 260;
const AMORTIGUA = 24;

// Los controles, relativos al mapa. Se re-miden cada medio segundo como mucho
// (y nunca justo después de escribir una posición en el mismo cuadro).
function hub(cont, v) {
    const ahora = performance.now();
    if (v.hub && ahora - v.hubEn < 500) return v.hub;
    const c = cont.getBoundingClientRect();
    v.hub = [...cont.querySelectorAll(HUB)]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height }));
    v.hubEn = ahora;
    return v.hub;
}

// Escribe en el DOM dónde va todo, con el empuje ACTUAL (`v.emp`).
function aplicar(v, el) {
    const { pos, sitio, guia } = el;
    const { p, x, y, w, h } = v.caja;
    const dx = x + v.emp;
    pos.style.transform = `translate3d(${Math.round(v.c.left - v.base.left + p.x)}px, ${Math.round(v.c.top - v.base.top + p.y)}px, 0)`;
    sitio.style.transform = `translate3d(${Math.round(dx)}px, ${Math.round(y)}px, 0)`;
    // La línea: del punto a la esquina de la tarjeta que mira hacia él.
    if (guia) {
        guia.setAttribute('x2', String(Math.round(v.der ? dx : dx + w)));
        guia.setAttribute('y2', String(Math.round(v.abajo ? y : y + h)));
    }
}

// Coloca la tarjeta respecto al punto `p` (relativo al mapa), dentro del
// mapa: cambia de lado solo si se sale; si ni así cabe, se mete en el borde.
// `medir`: volver a leer la caja del mapa y el tamaño de la tarjeta (al
// abrirse o cambiar el número; siguiendo al mapa, no). `fijarLado`: siguiendo
// al mapa conserva su lado (en el borde se desliza en vez de brincar).
function colocar(p, cont, el, v, setEsquina, { medir = true, fijarLado = false } = {}) {
    const { pos, sitio, tarjeta } = el;
    if (!pos || !sitio || !tarjeta || !cont) return;
    if (medir || !v.c) {
        v.c = cont.getBoundingClientRect();
        // Su marco: la página del mapa (ver ValorCapaCursor.css).
        v.base = pos.offsetParent?.getBoundingClientRect() ?? { left: 0, top: 0 };
        v.w = tarjeta.offsetWidth;
        v.h = tarjeta.offsetHeight;
    }
    const { c, w, h } = v;
    if (!fijarLado || v.der == null) {
        const cabeIzq = p.x - GUIA - w >= MARGEN;
        v.der = p.x + GUIA + w <= c.width - MARGEN || !cabeIzq;
        v.abajo = p.y - GUIA - h < MARGEN && p.y + GUIA + h <= c.height - MARGEN;
    }
    const xa = Math.min(Math.max(v.der ? p.x + GUIA : p.x - GUIA - w, MARGEN), c.width - MARGEN - w);
    const ya = Math.min(Math.max(v.abajo ? p.y + GUIA : p.y - GUIA - h, MARGEN), c.height - MARGEN - h);
    // El empuje de los controles: los de la derecha la corren a la izquierda
    // y los de la izquierda a la derecha, lo justo para no tocarlos.
    let objetivo = 0;
    for (const o of hub(cont, v)) {
        if (ya + h <= o.y - 4 || ya >= o.y + o.h + 4) continue;
        if (o.x > c.width / 2) objetivo = Math.min(objetivo, o.x - MARGEN - w - xa);
        else objetivo = Math.max(objetivo, o.x + o.w + MARGEN - xa);
    }
    objetivo = Math.min(Math.max(objetivo, MARGEN - xa), c.width - MARGEN - w - xa);
    v.caja = { p, x: xa - p.x, y: ya - p.y, w, h };
    // Recién abierta, ya en su sitio; después, el empuje va con resorte.
    if (!fijarLado || !animacionesActivas()) { v.emp = objetivo; v.vel = 0; }
    v.empObj = objetivo;
    aplicar(v, el);
    if (v.emp !== v.empObj && !v.raf) {
        let t0 = performance.now();
        const paso = (t) => {
            const dt = Math.min(0.05, (t - t0) / 1000);
            t0 = t;
            const a = RIGIDEZ * (v.empObj - v.emp) - AMORTIGUA * v.vel;
            v.vel += a * dt;
            v.emp += v.vel * dt;
            if (Math.abs(v.empObj - v.emp) < 0.3 && Math.abs(v.vel) < 3) { v.emp = v.empObj; v.vel = 0; }
            if (v.caja) aplicar(v, el);
            v.raf = v.emp !== v.empObj ? requestAnimationFrame(paso) : 0;
        };
        v.raf = requestAnimationFrame(paso);
    }
    const esquina = `${v.abajo ? 'abajo' : 'arriba'}-${v.der ? 'der' : 'izq'}`;
    if (esquina !== v.esquina) { v.esquina = esquina; setEsquina(esquina); }
}

// La flechita: en el borde del mapa, en la recta del centro hacia el punto;
// los controles la empujan hacia dentro, como a las tarjetas.
function ponerFlecha(flecha, p, v, cont) {
    if (!flecha || !v.c) return;
    const W = v.c.width;
    const H = v.c.height;
    const cx = W / 2;
    const cy = H / 2;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const k = Math.min(
        dx ? (dx > 0 ? W - MARGEN_FLECHA - cx : MARGEN_FLECHA - cx) / dx : Infinity,
        dy ? (dy > 0 ? H - MARGEN_FLECHA - cy : MARGEN_FLECHA - cy) / dy : Infinity,
    );
    let x = cx + dx * k;
    const y = cy + dy * k;
    const radio = 20;
    for (const o of cont ? hub(cont, v) : []) {
        if (y + radio <= o.y || y - radio >= o.y + o.h) continue;
        if (o.x > W / 2) x = Math.min(x, o.x - radio - 4);
        else x = Math.max(x, o.x + o.w + radio + 4);
    }
    const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
    flecha.style.transform = `translate3d(${Math.round(v.c.left - v.base.left + x)}px, ${Math.round(v.c.top - v.base.top + y)}px, 0)`;
    flecha.querySelector('.valor-capa__flecha-punta')?.setAttribute('transform', `rotate(${ang.toFixed(1)} 16 16)`);
}

export default function ValorCapaCursor({ ref, fija = false, inicio = null, numero = null, elegida = false, onCerrar, onIr, onElegir }) {
    // { valores: [{ id, etiqueta, valor, unidad, color }] }: uno por capa
    // elegida (con varias capas, la banderita enseña todas).
    const [dato, setDato] = useState(inicio?.dato ?? null);
    const [abierta, setAbierta] = useState(false);
    const [fuera, setFuera] = useState(false);
    const [esquina, setEsquina] = useState('arriba-der');
    const posRef = useRef(null);
    const sitioRef = useRef(null);
    const tarjetaRef = useRef(null);
    const guiaRef = useRef(null);
    const flechaRef = useRef(null);
    const vivo = useRef({ esquina: 'arriba-der', abierta: false, gracia: 0, ultimo: null, emp: 0, vel: 0, empObj: 0, raf: 0 });
    const elementos = () => ({ pos: posRef.current, sitio: sitioRef.current, tarjeta: tarjetaRef.current, guia: guiaRef.current });

    const cerrar = () => {
        const v = vivo.current;
        clearTimeout(v.gracia);
        v.abierta = false;
        v.ultimo = null;
        setAbierta(false);
        setFuera(false);
        // La banderita se va de la lista cuando terminó de cerrarse.
        if (fija && onCerrar) setTimeout(onCerrar, 280);
    };

    const abrir = (p, nuevo, cont) => {
        const v = vivo.current;
        clearTimeout(v.gracia);
        v.ultimo = { p, cont };
        v.abierta = true;
        posRef.current?.removeAttribute('data-fuera');
        setFuera(false);
        colocar(p, cont, elementos(), v, setEsquina);
        setDato((d) => (d && JSON.stringify(d) === JSON.stringify(nuevo) ? d : nuevo));
        setAbierta(true);
    };

    useImperativeHandle(ref, () => ({
        mover: abrir,
        // El mapa se movió: la misma tarjeta, sobre el mismo punto. `fuera`:
        // el punto salió de la vista; la fija se esconde y deja su flechita;
        // la flotante se cierra.
        seguir(p, cont, estaFuera) {
            const v = vivo.current;
            if (!v.abierta) return;
            if (estaFuera && !fija) { cerrar(); return; }
            posRef.current?.toggleAttribute('data-fuera', Boolean(estaFuera));
            if (Boolean(estaFuera) !== v.fuera) { v.fuera = Boolean(estaFuera); setFuera(v.fuera); }
            v.ultimo = { p, cont };
            if (estaFuera) ponerFlecha(flechaRef.current, p, v, cont);
            else colocar(p, cont, elementos(), v, setEsquina, { medir: false, fijarLado: true });
        },
        // Sin dato: la flotante se cierra tras un respiro; la fija no se
        // quita (solo con su ×).
        sinDato() {
            if (fija) return;
            const v = vivo.current;
            clearTimeout(v.gracia);
            v.gracia = setTimeout(cerrar, GRACIA_MS);
        },
        ocultar: cerrar,
        cambiarDato(nuevo) {
            setDato((d) => (d && JSON.stringify(d) === JSON.stringify(nuevo) ? d : nuevo));
        },
        abierta: () => vivo.current.abierta,
    }));

    // La banderita se abre sola en su punto al montarse (en el cuadro
    // siguiente: así su transición de entrada arranca desde cerrada).
    useLayoutEffect(() => {
        if (!inicio) return undefined;
        const id = requestAnimationFrame(() => abrir(inicio.p, inicio.dato, inicio.cont));
        return () => cancelAnimationFrame(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al montarse
    }, []);

    // Al cambiar el número la tarjeta cambia de tamaño: se vuelve a colocar.
    useLayoutEffect(() => {
        const v = vivo.current;
        if (v.ultimo && !v.fuera) colocar(v.ultimo.p, v.ultimo.cont, elementos(), v, setEsquina, { fijarLado: true });
    }, [dato]);

    // Si quedó la flechita puesta al reaparecer, se recoloca ya con la medida.
    useLayoutEffect(() => {
        const v = vivo.current;
        if (fuera && v.ultimo) ponerFlecha(flechaRef.current, v.ultimo.p, v, v.ultimo.cont);
    }, [fuera]);

    useLayoutEffect(() => () => {
        clearTimeout(vivo.current.gracia);
        cancelAnimationFrame(vivo.current.raf);
    }, []);

    const visible = abierta && dato;
    const varias = (dato?.valores?.length ?? 0) > 1;
    const sinCapa = !dato?.valores?.length;
    const nombre = `Punto ${numero ?? ''}`.trim();
    const contenido = sinCapa ? (
        <span className="valor-capa__renglon">
            <IonIcon icon={pinOutline} className="valor-capa__pin" aria-hidden="true" />
            <span className="valor-capa__texto">{nombre}</span>
        </span>
    ) : dato.valores.map((v) => (
        <span key={v.id} className="valor-capa__renglon">
            <span className="valor-capa__muestra" style={{ background: v.color }} />
            <span className="valor-capa__texto">
                {varias && <span className="valor-capa__etiqueta">{v.etiqueta}</span>}
                <Counter value={v.valor} decimales={1} className="valor-capa__cifra" />
                {' '}{v.unidad}
            </span>
        </span>
    ));
    return (
        <>
            <div ref={posRef} className={`valor-capa${visible ? ' valor-capa--abierta' : ''}${fija ? ' valor-capa--fija' : ''}${elegida ? ' valor-capa--elegida' : ''}`}
                 data-esquina={esquina} aria-hidden={!visible}>
                <svg className="valor-capa__guia" width="1" height="1" aria-hidden="true">
                    <line ref={guiaRef} x1="0" y1="0" x2="0" y2="0" pathLength="1" />
                    <circle cx="0" cy="0" r="4" style={{ fill: dato?.valores?.[0]?.color }} />
                </svg>
                <div ref={sitioRef} className="valor-capa__sitio">
                    <div ref={tarjetaRef} className={`valor-capa__tarjeta${varias ? ' valor-capa__tarjeta--varias' : ''}`}>
                        {fija && onElegir ? (
                            // Tocarla (clic o dedo) la elige: la tarjeta de
                            // coordenadas enseña ESTE punto.
                            <button type="button" className="valor-capa__valores valor-capa__elegir"
                                    aria-pressed={elegida} aria-label={`Ver los datos del ${nombre.toLowerCase()}`}
                                    onClick={onElegir}>
                                {contenido}
                            </button>
                        ) : (
                            <span className="valor-capa__valores">{contenido}</span>
                        )}
                        {fija && (
                            <button type="button" className="valor-capa__cerrar" aria-label="Quitar el valor" onClick={cerrar}>
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </button>
                        )}
                    </div>
                </div>
            </div>
            {fija && visible && fuera && (
                <button
                    ref={flechaRef}
                    type="button"
                    className="valor-capa__flecha"
                    style={{ '--color': dato?.valores?.[0]?.color }}
                    aria-label={sinCapa ? `Ir al ${nombre.toLowerCase()}` : `Ir a la banderita: ${dato.valores.map((v) => `${v.etiqueta} ${v.valor} ${v.unidad}`).join(', ')}`}
                    onClick={() => onIr?.()}
                >
                    {/* Un dibujo SVG y no un botón redondeado con fondo, sombra
                        y animación de escala: con eso WebKit en iOS pintaba un
                        recuadro claro detrás de la flechita (reportado, de la
                        segunda en adelante, y siguió tras moverlo a un hijo).
                        Un círculo SVG no tiene fondo cuadrado que recortar. */}
                    <svg className="valor-capa__flecha-svg" viewBox="0 0 32 32" aria-hidden="true">
                        <circle className="valor-capa__flecha-sombra" cx="16" cy="16" r="15.25" />
                        <circle className="valor-capa__flecha-fondo" cx="16" cy="16" r="14" />
                        <g className="valor-capa__flecha-punta">
                            <path d="M10 16h12M17 11l5 5-5 5" />
                        </g>
                    </svg>
                </button>
            )}
        </>
    );
}
