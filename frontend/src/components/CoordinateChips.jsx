import { useRef, useState, useEffect } from 'react';
import { IonIcon } from '@ionic/react';
import { locationOutline, earthOutline, leafOutline, pinOutline, copyOutline, shareOutline, layersOutline, closeOutline } from 'ionicons/icons';
import { PiezaFranja } from './FranjaMapa';
import PistaFlotante from './PistaFlotante';
import { AltoSuave } from './HojaPaso';
import './CoordinateChips.css';

// Sin dato se dice con palabras, no con un guion (§3 del sistema de diseño).
const fmt = (v, digits) =>
    v === null || v === undefined || Number.isNaN(v) ? null : v.toFixed(digits);

// Escritorio/tableta: la lectura es un renglón (CoordinateChips.css) y su
// ANCHO también se anima; en el teléfono es una tarjeta a todo el ancho.
const esRenglon = () => window.matchMedia?.('(min-width: 768px)').matches ?? false;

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
const ChipLectura = ({ icono, tono, numero, digitos, unidad }) => {
    const rodando = useRodante(numero);
    const valor = fmt(rodando, digitos);
    return (
    <span className="hud-dato">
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

// Latitud y longitud en UN dato: son un par (así se pegan en cualquier mapa),
// y por separado partían la tarjeta en cuatro casillas de números largos que
// no cabían en un teléfono angosto (reportado con captura).
const ChipCoordenadas = ({ lat, lng }) => {
    const y = fmt(useRodante(lat), 6);
    const x = fmt(useRodante(lng), 6);
    return (
        <span className="hud-dato hud-dato--ancho">
            <IonIcon icon={locationOutline} className="hud-dato__ic hud-dato__ic--primary" aria-hidden="true" />
            <span className="hud-dato__val hud-dato__val--par">
                <span>{y},</span> <span>{x}</span>
            </span>
            <span className="hud-dato__unit">latitud, longitud</span>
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

const CoordinateChips = ({ readout, onCopiar, onCompartir, onCerrar }) => {
    const filaRef = useRef(null);
    // Sin detección de scroll: se quitó el degradado de "hay más a la derecha"
    // (ver CoordinateChips.css), así que ya no hay nada que encender y sobra
    // todo el aparato de medir el scroll — un listener, un ResizeObserver y un
    // estado que re-renderizaba la fila en cada desplazamiento.


    return (
        <PiezaFranja className="hud-cima">
            {readout ? (
                // UNA barra de lectura (el HUD), no ocho chips sueltos: los
                // datos son segmentos con un filete entre ellos y las
                // acciones van al final, en la misma pieza.
                <div className="hud-lectura chip-scroll-wrap">
                    {/* El alto va con un resorte: al llegar el lugar o el
                        dosel la tarjeta cambiaba de tamaño de golpe. */}
                    <AltoSuave className="hud-lectura__alto" ancho={esRenglon()}>
                    {/* `key` por punto: cada toque nuevo vuelve a hacer
                        entrar los datos, uno tras otro (CoordinateChips.css). */}
                    <div className="hud-lectura__fila hud-lectura__fila--entra" ref={filaRef} key={`${readout.x},${readout.y}`}>
                        <ChipLugar lugar={readout.lugar} />
                        <ChipCoordenadas lat={readout.y} lng={readout.x} />
                        <ChipLectura
                            icono={earthOutline}
                            tono="tertiary"
                            numero={readout.elev}
                            digitos={2}
                            unidad="m s.n.m."
                        />
                        <ChipDosel altura={readout.dosel} />
                        {readout.raster !== false && <ChipRaster raster={readout.raster} />}
                        <ChipCopiar onCopiar={onCopiar} />
                        {onCompartir && <ChipCompartir onCompartir={onCompartir} />}
                        {onCerrar && <ChipCerrar onCerrar={onCerrar} />}
                    </div>
                    </AltoSuave>
                </div>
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
