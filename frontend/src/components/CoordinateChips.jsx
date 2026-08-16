import { useRef, useState, useEffect, useCallback } from 'react';
import { IonChip, IonIcon, IonLabel } from '@ionic/react';
import { navigateOutline, locationOutline, earthOutline, leafOutline, pinOutline, copyOutline, shareOutline } from 'ionicons/icons';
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
// árbol en ese punto (milpa, potrero, urbano) — un dato real, no "sin dato".
const ChipDosel = ({ altura }) => {
    if (altura === undefined) {
        return (
            <IonChip className="map-chip">
                <IonIcon icon={leafOutline} className="map-chip__ic map-chip__ic--medium" aria-hidden="true" />
                <IonLabel><span className="map-chip__unit">Vegetación…</span></IonLabel>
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

// Pista de que hay más chips fuera de vista: un degradado en el borde
// derecho que solo aparece si de verdad hay contenido cortado (no un
// adorno fijo) y desaparece al llegar al final del scroll — así se nota
// que el chip de dosel/lugar sigue ahí en vez de tener que arrastrar a
// ciegas para descubrirlo. Neutro (negro a baja opacidad) porque el fondo
// real es la foto satelital, no un color fijo del tema — un degradado con
// un color de marca se vería mal sobre una foto impredecible.
const CoordinateChips = ({ readout, onCopiar, onCompartir }) => {
    const filaRef = useRef(null);
    const [hayMasDerecha, setHayMasDerecha] = useState(false);

    const revisarScroll = useCallback(() => {
        const el = filaRef.current;
        // 2px de margen: evita que el degradado parpadee por redondeo de
        // subpíxel justo al llegar al final del scroll.
        setHayMasDerecha(!!el && el.scrollWidth - el.clientWidth - el.scrollLeft > 2);
    }, []);

    useEffect(() => {
        revisarScroll();
        const el = filaRef.current;
        if (!el) return;
        el.addEventListener('scroll', revisarScroll, { passive: true });
        const ro = new ResizeObserver(revisarScroll);
        ro.observe(el);
        return () => {
            el.removeEventListener('scroll', revisarScroll);
            ro.disconnect();
        };
        // Se re-revisa cuando cambia qué chips hay (readout.dosel/lugar
        // llegan async y pueden ensanchar la fila después del primer pintado).
    }, [readout, revisarScroll]);

    return (
        <div style={overlay}>
            {readout ? (
                <div className={`chip-scroll-wrap${hayMasDerecha ? ' chip-scroll-wrap--mas' : ''}`}>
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
                        <ChipCopiar onCopiar={onCopiar} />
                        {onCompartir && <ChipCompartir onCompartir={onCompartir} />}
                    </div>
                </div>
            ) : (
                <IonChip className="map-chip map-chip--full">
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
