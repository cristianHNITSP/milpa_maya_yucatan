import { useCallback, useRef, useState, useEffect, useLayoutEffect } from 'react';
import { IonIcon } from '@ionic/react';
import { navigateOutline, locationOutline, earthOutline, leafOutline, pinOutline, copyOutline, shareOutline, layersOutline, closeOutline } from 'ionicons/icons';
import { PiezaFranja } from './FranjaMapa';
import PistaFlotante from './PistaFlotante';
import { motion } from 'motion/react';
import { AltoSuave } from './HojaPaso';
import { altoControlMapa, useGestoTarjeta } from '../hooks/useGestoTarjeta';
import { abrirTarjetaHud } from '../utils/tarjetasHud';
import './CoordinateChips.css';

// Sin dato se dice con palabras, no con un guion (§3 del sistema de diseño).
const fmt = (v, digits) =>
    v === null || v === undefined || Number.isNaN(v) ? null : v.toFixed(digits);

const menosMovimiento = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// ── Números que RUEDAN hasta su valor ─────────────────────────────────────
// Pedido: "que al presionar salga la info de la zona, de manera más dinámica
// y divertida". Cada toque hace rodar la elevación y las coordenadas desde
// las del toque anterior (como un contador), en ~0.45 s. Todo el cambio de
// estado va dentro del cuadro de animación, nunca síncrono en el efecto.
function useRodante(valor, ms = 450) {
    const [visto, setVisto] = useState(valor);
    const previo = useRef(valor);
    useEffect(() => {
        const desde = Number.isFinite(previo.current) ? previo.current : null;
        previo.current = valor;
        if (!Number.isFinite(valor)) return undefined;
        const origen = desde ?? valor * 0.9;
        let raf = 0;
        const t0 = performance.now();
        const paso = (t) => {
            const q = menosMovimiento() ? 1 : Math.min(1, (t - t0) / ms);
            setVisto(origen + (valor - origen) * (1 - (1 - q) ** 3));
            if (q < 1) raf = requestAnimationFrame(paso);
        };
        raf = requestAnimationFrame(paso);
        return () => cancelAnimationFrame(raf);
    }, [valor, ms]);
    return Number.isFinite(valor) ? visto : valor;
}

// Va DENTRO de la franja de arriba del mapa (`.map-hud-arriba`, MapPage):
// crece para llenar la fila y nunca se encoge por debajo de lo que mide
// (así "Marcar parcela" baja de fila solo cuando la lectura no cabe entera).
// Chip de lectura: icono con el color semántico + valor mono + unidad muted.
const ChipLectura = ({ icono, tono, numero, digitos, unidad, clase = '' }) => {
    const rodando = useRodante(numero);
    const valor = fmt(rodando, digitos);
    return (
    <span className={`hud-dato ${clase}`}>
        <IonIcon
            icon={icono}
            className={`hud-dato__ic hud-dato__ic--${tono}`}
            aria-hidden="true"
        />
        {valor === null ? (
                <span className="hud-dato__unit">Sin dato</span>
            ) : (
                <>
                    <span className="hud-dato__val">{valor}</span>
                    <span className="hud-dato__unit">{unidad}</span>
                </>
            )}
    </span>
    );
};

// Altura de dosel: undefined = todavía consultando (ver utils/dosel.js, es
// async, aparte del resto del readout que ya está listo); 0 = sin copa de
// árbol en ese punto (milpa, potrero, urbano) — un dato real, no "sin dato";
// false = la capa de vegetación está APAGADA (el usuario la quitó, o cayó),
// así que ni se consultó — no es lo mismo que "se consultó y no hay dato"
// (`null`), y decirlo así confundía: se leía como que el punto no tenía
// vegetación cuando en realidad no se había mirado. Reportado tal cual.
const ChipDosel = ({ altura }) => {
    if (altura === undefined) {
        return (
            <span className="hud-dato">
                <IonIcon icon={leafOutline} className="hud-dato__ic hud-dato__ic--medium" aria-hidden="true" />
                <span className="hud-dato__unit">Vegetación…</span>
            </span>
        );
    }
    if (altura === false) {
        return (
            <span className="hud-dato">
                <IonIcon icon={leafOutline} className="hud-dato__ic hud-dato__ic--medium" aria-hidden="true" />
                <span className="hud-dato__unit">Capa no activada</span>
            </span>
        );
    }
    return (
        <span className="hud-dato">
            <IonIcon
                icon={leafOutline}
                className={`hud-dato__ic hud-dato__ic--${altura > 0 ? 'success' : 'medium'}`}
                aria-hidden="true"
            />
            {altura === null ? (
                    <span className="hud-dato__unit">Sin dato</span>
                ) : altura > 0 ? (
                    <>
                        <span className="hud-dato__val">{altura.toFixed(1)}</span>
                        <span className="hud-dato__unit">m dosel</span>
                    </>
                ) : (
                    <span className="hud-dato__unit">Sin vegetación</span>
                )}
        </span>
    );
};

// Capa de datos GIS activa (aptitud/irradiación/precipitación/ET0/
// evaporación/nivel freático) — CONTEXTUAL: solo existe este chip mientras
// el usuario tiene una capa seleccionada, a diferencia de ChipDosel (que
// siempre está y avisa "capa no activada"). Aquí el chip entero no se monta
// cuando no hay capa activa (ver `readout.raster !== false` en el render de
// abajo), porque a diferencia del dosel esto no es un ajuste que casi
// siempre está prendido — es una consulta que el usuario pide a propósito.
//
// `raster` es `{ valor, dim }` o `undefined` mientras se consulta (mismo
// criterio que ChipLugar/ChipDosel): la grilla ya está cacheada en memoria
// para pintar el tinte de color, así que esta espera es casi instantánea.
const ChipRaster = ({ raster }) => {
    if (!raster) {
        return (
            <span className="hud-dato">
                <IonIcon icon={layersOutline} className="hud-dato__ic hud-dato__ic--medium" aria-hidden="true" />
                <span className="hud-dato__unit">Consultando…</span>
            </span>
        );
    }
    const { valor, dim } = raster;
    return (
        <span className="hud-dato hud-dato--ancho">
            <IonIcon icon={layersOutline} className="hud-dato__ic hud-dato__ic--medium" aria-hidden="true" />
            {valor === null ? (
                    <span className="hud-dato__unit">Sin dato</span>
                ) : (
                    <>
                        <span className="hud-dato__val">{fmt(valor, 1)}</span>
                        <span className="hud-dato__unit">{`${dim.unidad} · ${dim.label}`}</span>
                    </>
                )}
        </span>
    );
};

// Poblado más cercano (utils/lugarCercano.js): undefined = todavía
// consultando; null = el servicio no devolvió nada (sin red, o el punto cae
// en un vacío del mapa sin nombre cerca) — dos casos distintos, mismo
// criterio que ChipDosel de arriba.
const ChipLugar = ({ lugar }) => {
    if (lugar === undefined) {
        return (
            <span className="hud-dato">
                <IonIcon icon={pinOutline} className="hud-dato__ic hud-dato__ic--medium" aria-hidden="true" />
                <span className="hud-dato__unit">Buscando…</span>
            </span>
        );
    }
    return (
        <span className="hud-dato">
            <IonIcon icon={pinOutline} className="hud-dato__ic hud-dato__ic--primary" aria-hidden="true" />
            {lugar === null ? (
                    <span className="hud-dato__unit">Sin referencia cercana</span>
                ) : (
                    <span className="hud-dato__val">{lugar}</span>
                )}
        </span>
    );
};

// Único chip que ES un botón, no una lectura — separado visualmente con
// tono de acento para que no se confunda con un dato más. Vive al final de
// la fila a propósito: los de lectura primero (lo que el usuario vino a
// ver), la acción al final (lo que puede hacer con eso).
const ChipCopiar = ({ onCopiar }) => (
    <button type="button" className="hud-dato hud-dato--accion" onClick={onCopiar}>
        <IonIcon icon={copyOutline} className="hud-dato__ic hud-dato__ic--primary" aria-hidden="true" />
        Copiar
    </button>
);

// Complemento de "Copiar": manda el punto con su enlace a WhatsApp/Maps/lo
// que se elija en la hoja nativa del sistema. Sale SIEMPRE: antes solo donde
// hay Web Share y en escritorio desaparecía (reportado); ahí copia el texto
// con el enlace (MapPage::handleCompartir).
const ChipCompartir = ({ onCompartir }) => (
    <button type="button" className="hud-dato hud-dato--accion" onClick={onCompartir}>
        <IonIcon icon={shareOutline} className="hud-dato__ic hud-dato__ic--primary" aria-hidden="true" />
        Compartir
    </button>
);

// Quitar la lectura y la cruceta del mapa. Antes no había forma: se quedaban
// hasta tocar otro punto, aunque ya no sirvieran.
const ChipCerrar = ({ onCerrar }) => (
    <button type="button" className="hud-dato hud-dato--accion" onClick={onCerrar} aria-label="Quitar el punto">
        <IonIcon icon={closeOutline} className="hud-dato__ic hud-dato__ic--medium" aria-hidden="true" />
    </button>
);

// La pastilla minimizada: lo que mide, para que la tarjeta se apachurre
// justo hasta ella (CoordinateChips.css: 10 + 14 de relleno, icono de 16,
// hueco de 6 y el filo). Texto a 0.8125rem/600 como en el CSS.
const TEXTO_PASTILLA = 'Datos del punto';
let lienzoMedir = null;
function anchoPastilla(el, texto) {
    lienzoMedir ??= document.createElement('canvas').getContext('2d');
    const cs = getComputedStyle(el);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    lienzoMedir.font = `600 ${0.8125 * rem}px ${cs.fontFamily}`;
    const tope = el.parentElement?.clientWidth ?? el.offsetWidth;
    return Math.min(tope, Math.ceil(lienzoMedir.measureText(texto).width) + 10 + 14 + 16 + 6 + 2);
}

const CoordinateChips = ({ readout, onCopiar, onCompartir, onCerrar }) => {
    const filaRef = useRef(null);
    // Minimizada (jalándola hacia arriba o con su gesto, useGestoTarjeta)
    // queda como una pastilla con el lugar que la vuelve a abrir. SIGUE
    // minimizada aunque se toquen otros puntos (antes cada toque la volvía a
    // abrir; reportado): la pastilla dice el último lugar y al abrirla
    // enseña el último punto.
    const [minimizada, setMinimizada] = useState(false);
    // Se apachurra hacia su esquina de arriba a la izquierda: ahí queda la
    // pastilla minimizada.
    const { montar: montarTarjeta, minimizar: minimizarTarjeta, ...gesto } = useGestoTarjeta({
        borde: 'arriba',
        origen: 'top left',
        tamMini: (el) => ({ w: anchoPastilla(el, readout?.lugar || TEXTO_PASTILLA), h: altoControlMapa(), r: altoControlMapa() / 2 }),
        onMinimizar: () => setMinimizada(true),
    });
    // Si pisa la de consejos (en el teléfono), gana la más reciente: al
    // abrirse esta, aquella se cierra; al abrirse aquella, esta se minimiza
    // (utils/tarjetasHud).
    const tarjetaRef = useRef(null);
    // Estable: una ref nueva en cada render volvía a enganchar el gesto.
    const refTarjeta = useCallback((el) => { montarTarjeta(el); tarjetaRef.current = el; }, [montarTarjeta]);
    const abierta = Boolean(readout) && !minimizada;
    useLayoutEffect(() => {
        if (abierta && tarjetaRef.current) abrirTarjetaHud(tarjetaRef.current);
    }, [abierta]);
    useEffect(() => {
        const el = tarjetaRef.current;
        if (!abierta || !el) return undefined;
        el.addEventListener('ceder', minimizarTarjeta);
        return () => el.removeEventListener('ceder', minimizarTarjeta);
    }, [abierta, minimizarTarjeta]);
    // Sin detección de scroll: se quitó el degradado de "hay más a la derecha"
    // (ver CoordinateChips.css), así que ya no hay nada que encender y sobra
    // todo el aparato de medir el scroll — un listener, un ResizeObserver y un
    // estado que re-renderizaba la fila en cada desplazamiento.


    return (
        <PiezaFranja className="hud-cima">
            {readout && minimizada ? (
                <button type="button" className="hud-lectura-mini" onClick={() => { gesto.abrir(); setMinimizada(false); }} aria-label="Ver los datos del punto">
                    <IonIcon icon={pinOutline} aria-hidden="true" />
                    <span>{readout.lugar || TEXTO_PASTILLA}</span>
                </button>
            ) : readout ? (
                // UNA barra de lectura (el HUD), no ocho chips sueltos: los
                // datos son segmentos con un filete entre ellos y las
                // acciones van al final, en la misma pieza.
                <motion.div ref={refTarjeta} data-tarjeta-hud className="hud-lectura chip-scroll-wrap" style={gesto.style} onPanStart={gesto.onPanStart} onPan={gesto.onPan} onPanEnd={gesto.onPanEnd}>
                    {/* Lo que dirá la pastilla, en su mismo sitio: aparece
                        mientras la tarjeta se recoge hacia ella (y se va al
                        desplegarse). Sin esto, al final del recorte se veía
                        el título partido en dos renglones y luego saltaba a
                        la pastilla (reportado en el iPhone). */}
                    <span className="hud-lectura-mini hud-lectura__fantasma" aria-hidden="true">
                        <IonIcon icon={pinOutline} />
                        <span>{readout.lugar || TEXTO_PASTILLA}</span>
                    </span>
                    {/* El alto va con un resorte: al llegar el lugar o el
                        dosel la tarjeta cambiaba de tamaño de golpe. */}
                    <AltoSuave className="hud-lectura__alto" ancho>
                    {/* `key` por punto: cada toque nuevo vuelve a hacer
                        entrar los datos, uno tras otro (CoordinateChips.css). */}
                    <div className="hud-lectura__fila hud-lectura__fila--entra" ref={filaRef} key={`${readout.x},${readout.y}`}>
                        <ChipLugar lugar={readout.lugar} />
                        {/* Latitud y longitud cada una en su renglón, con la
                            unidad al lado: juntas en un par partido en dos
                            renglones se leían incómodas (reportado). */}
                        <ChipLectura icono={locationOutline} tono="primary" numero={readout.y} digitos={6}
                                     unidad="° latitud" clase="hud-dato--ancho hud-dato--linea" />
                        <ChipLectura icono={navigateOutline} tono="primary" numero={readout.x} digitos={6}
                                     unidad="° longitud" clase="hud-dato--ancho hud-dato--linea" />
                        <ChipLectura
                            icono={earthOutline}
                            tono="tertiary"
                            numero={readout.elev}
                            digitos={2}
                            unidad="m s.n.m."
                        />
                        <ChipDosel altura={readout.dosel} />
                        {/* Un dato por capa elegida (pueden ser varias). */}
                        {readout.raster === undefined && <ChipRaster raster={undefined} />}
                        {Array.isArray(readout.raster) && readout.raster.map((ra) => <ChipRaster key={ra.dim.id} raster={ra} />)}
                        <ChipCopiar onCopiar={onCopiar} />
                        {onCompartir && <ChipCompartir onCompartir={onCompartir} />}
                        {/* La ×: encoge y se desvanece antes de irse. */}
                        {onCerrar && <ChipCerrar onCerrar={() => gesto.salir(onCerrar)} />}
                    </div>
                    </AltoSuave>
                </motion.div>
            ) : (
                // `chip-scroll-wrap` también aquí: es el MISMO elemento en
                // otro estado —la guía cuando aún no has tocado el mapa— y
                // tiene que entrar igual que la fila de datos, o el cambio
                // entre los dos estados se ve como un corte.
                // Una PISTA como las del asistente (PistaFlotante): sale un
                // rato y se minimiza a su icono, que la vuelve a abrir. Así
                // deja sitio arriba y "Marcar parcela" sube a la misma fila
                // (pedido: "pasa a una etiqueta de recomendación, misma
                // lógica").
                <PistaFlotante texto="Toca el mapa para ver coordenadas" icono={locationOutline} />
            )}
        </PiezaFranja>
    );
};

export default CoordinateChips;
