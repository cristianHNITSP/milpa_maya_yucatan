import { useRef, useEffect } from 'react';
import { IonChip, IonIcon, IonLabel } from '@ionic/react';
import { navigateOutline, locationOutline, earthOutline, leafOutline, pinOutline, copyOutline, shareOutline, layersOutline } from 'ionicons/icons';
import './CoordinateChips.css';

// Sin dato se dice con palabras, no con un guion (§3 del sistema de diseño).
const fmt = (v, digits) =>
    v === null || v === undefined || Number.isNaN(v) ? null : v.toFixed(digits);

// Capa flotante sobre el mapa. pointerEvents: none deja pasar los toques al
// mapa; solo los hijos interactivos (la fila scrollable) lo reactivan.
const overlay = {
    position: 'absolute',
    // Safe area: en móvil la fila queda bajo el notch/barra de estado si no.
    top: 'calc(var(--ion-safe-area-top, 0px) + 8px)',
    left: 0,
    right: 0,
    zIndex: 1000,
    padding: '0 8px',
    pointerEvents: 'none',
};

// Fila con scroll horizontal: los chips nunca saltan a otra línea ni se encogen.
const scrollRow = {
    display: 'flex',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 8,
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollbarWidth: 'none', // Firefox
    WebkitOverflowScrolling: 'touch',
    pointerEvents: 'auto',
};

// Chip de lectura: icono con el color semántico + valor mono + unidad muted.
const ChipLectura = ({ icono, tono, valor, unidad }) => (
    <IonChip className="map-chip">
        <IonIcon
            icon={icono}
            className={`map-chip__ic map-chip__ic--${tono}`}
            aria-hidden="true"
        />
        <IonLabel>
            {valor === null ? (
                <span className="map-chip__unit">Sin dato</span>
            ) : (
                <>
                    <span className="map-chip__val">{valor}</span>
                    <span className="map-chip__unit">{unidad}</span>
                </>
            )}
        </IonLabel>
    </IonChip>
);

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
            <IonChip className="map-chip">
                <IonIcon icon={leafOutline} className="map-chip__ic map-chip__ic--medium" aria-hidden="true" />
                <IonLabel><span className="map-chip__unit">Vegetación…</span></IonLabel>
            </IonChip>
        );
    }
    if (altura === false) {
        return (
            <IonChip className="map-chip">
                <IonIcon icon={leafOutline} className="map-chip__ic map-chip__ic--medium" aria-hidden="true" />
                <IonLabel><span className="map-chip__unit">Capa no activada</span></IonLabel>
            </IonChip>
        );
    }
    return (
        <IonChip className="map-chip">
            <IonIcon
                icon={leafOutline}
                className={`map-chip__ic map-chip__ic--${altura > 0 ? 'success' : 'medium'}`}
                aria-hidden="true"
            />
            <IonLabel>
                {altura === null ? (
                    <span className="map-chip__unit">Sin dato</span>
                ) : altura > 0 ? (
                    <>
                        <span className="map-chip__val">{altura.toFixed(1)}</span>
                        <span className="map-chip__unit">m dosel</span>
                    </>
                ) : (
                    <span className="map-chip__unit">Sin vegetación</span>
                )}
            </IonLabel>
        </IonChip>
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
            <IonChip className="map-chip">
                <IonIcon icon={layersOutline} className="map-chip__ic map-chip__ic--medium" aria-hidden="true" />
                <IonLabel><span className="map-chip__unit">Consultando…</span></IonLabel>
            </IonChip>
        );
    }
    const { valor, dim } = raster;
    return (
        <IonChip className="map-chip">
            <IonIcon icon={layersOutline} className="map-chip__ic map-chip__ic--medium" aria-hidden="true" />
            <IonLabel>
                {valor === null ? (
                    <span className="map-chip__unit">Sin dato</span>
                ) : (
                    <>
                        <span className="map-chip__val">{fmt(valor, 1)}</span>
                        <span className="map-chip__unit">{dim.unidad}</span>
                    </>
                )}
            </IonLabel>
        </IonChip>
    );
};

// Poblado más cercano (utils/lugarCercano.js): undefined = todavía
// consultando; null = el servicio no devolvió nada (sin red, o el punto cae
// en un vacío del mapa sin nombre cerca) — dos casos distintos, mismo
// criterio que ChipDosel de arriba.
const ChipLugar = ({ lugar }) => {
    if (lugar === undefined) {
        return (
            <IonChip className="map-chip">
                <IonIcon icon={pinOutline} className="map-chip__ic map-chip__ic--medium" aria-hidden="true" />
                <IonLabel><span className="map-chip__unit">Buscando…</span></IonLabel>
            </IonChip>
        );
    }
    return (
        <IonChip className="map-chip">
            <IonIcon icon={pinOutline} className="map-chip__ic map-chip__ic--primary" aria-hidden="true" />
            <IonLabel>
                {lugar === null ? (
                    <span className="map-chip__unit">Sin referencia cercana</span>
                ) : (
                    <span className="map-chip__val">{lugar}</span>
                )}
            </IonLabel>
        </IonChip>
    );
};

// Único chip que ES un botón, no una lectura — separado visualmente con
// tono de acento para que no se confunda con un dato más. Vive al final de
// la fila a propósito: los de lectura primero (lo que el usuario vino a
// ver), la acción al final (lo que puede hacer con eso).
const ChipCopiar = ({ onCopiar }) => (
    <IonChip className="map-chip map-chip--accion" onClick={onCopiar} button>
        <IonIcon icon={copyOutline} className="map-chip__ic map-chip__ic--primary" aria-hidden="true" />
        <IonLabel>Copiar</IonLabel>
    </IonChip>
);

// Solo aparece donde el navegador de verdad tiene Web Share (típicamente
// móvil) — nunca en desktop, que no lo soporta y solo lanzaría el catch en
// todos los toques. Complemento de "Copiar": manda el punto directo a
// WhatsApp/Maps/lo que el usuario elija en la hoja nativa del sistema, sin
// pasar por copiar y pegar a mano.
const ChipCompartir = ({ onCompartir }) => (
    <IonChip className="map-chip map-chip--accion" onClick={onCompartir} button>
        <IonIcon icon={shareOutline} className="map-chip__ic map-chip__ic--primary" aria-hidden="true" />
        <IonLabel>Compartir</IonLabel>
    </IonChip>
);

const CoordinateChips = ({ readout, onCopiar, onCompartir, onBordeCambia }) => {
    const filaRef = useRef(null);
    // Sin detección de scroll: se quitó el degradado de "hay más a la derecha"
    // (ver CoordinateChips.css), así que ya no hay nada que encender y sobra
    // todo el aparato de medir el scroll — un listener, un ResizeObserver y un
    // estado que re-renderizaba la fila en cada desplazamiento.

    // Borde INFERIOR real de esta fila, para quien flote justo debajo (ver
    // `.denue-cargando-chip` en pages/MapPage.jsx) — mismo patrón que
    // `onTopeCambia` de TrazadoPanel.jsx (medir con ResizeObserver, no
    // calcular a mano): la fila cambia de alto según haya o no `readout`, y
    // un desplazamiento fijo en CSS se desincroniza en cuanto cambia.
    const contRef = useRef(null);
    useEffect(() => {
        const el = contRef.current;
        if (!el || !onBordeCambia) return undefined;
        const ro = new ResizeObserver(() => onBordeCambia(el.getBoundingClientRect().bottom));
        ro.observe(el);
        return () => ro.disconnect();
    }, [onBordeCambia]);

    return (
        <div style={overlay} ref={contRef}>
            {readout ? (
                <div className="chip-scroll-wrap">
                    <div style={scrollRow} ref={filaRef}>
                        <ChipLugar lugar={readout.lugar} />
                        <ChipLectura
                            icono={earthOutline}
                            tono="tertiary"
                            valor={fmt(readout.elev, 2)}
                            unidad="m s.n.m."
                        />
                        <ChipLectura
                            icono={navigateOutline}
                            tono="primary"
                            valor={fmt(readout.x, 6)}
                            unidad="° longitud"
                        />
                        <ChipLectura
                            icono={locationOutline}
                            tono="primary"
                            valor={fmt(readout.y, 6)}
                            unidad="° latitud"
                        />
                        <ChipDosel altura={readout.dosel} />
                        {readout.raster !== false && <ChipRaster raster={readout.raster} />}
                        <ChipCopiar onCopiar={onCopiar} />
                        {onCompartir && <ChipCompartir onCompartir={onCompartir} />}
                    </div>
                </div>
            ) : (
                // `chip-scroll-wrap` también aquí: es el MISMO elemento en
                // otro estado —la guía cuando aún no has tocado el mapa— y
                // tiene que entrar igual que la fila de datos, o el cambio
                // entre los dos estados se ve como un corte.
                <IonChip className="map-chip map-chip--full chip-scroll-wrap">
                    <IonIcon
                        icon={locationOutline}
                        className="map-chip__ic map-chip__ic--primary"
                        aria-hidden="true"
                    />
                    <IonLabel>Toca el mapa para ver coordenadas</IonLabel>
                </IonChip>
            )}
        </div>
    );
};

export default CoordinateChips;
