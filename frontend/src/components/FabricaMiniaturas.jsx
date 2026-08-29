import { useCallback, useEffect, useRef, useState } from 'react';
import MapView from './MapView';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { colorDeCultivoId } from '../utils/cultivos';
import {
    registrarFabrica, siguienteEncargo, entregar,
} from '../utils/miniaturasParcela';

/**
 * El ÚNICO mapa que dibuja las vistas previas de todas las parcelas.
 *
 * Se monta una sola vez (lo hace MiParcelasPage) y vive fuera de pantalla.
 * Va tomando encargos de la cola, se encuadra a cada parcela, espera a que
 * el mapa termine de pintar y captura el lienzo. Ver la cabecera de
 * `utils/miniaturasParcela.js` para el porqué de todo esto.
 *
 * ── Fuera de pantalla, pero no oculto ───────────────────────────────────
 *
 * `display:none` o `visibility:hidden` harían que el navegador no compusiera
 * el lienzo, y entonces no habría nada que capturar. Se aparta con
 * `position:fixed` y coordenadas negativas: sigue pintando, pero nadie lo
 * ve. `aria-hidden` y `pointer-events:none` para que tampoco exista para
 * quien navega con teclado o lector.
 */
const FUERA_DE_PANTALLA = {
    position: 'fixed',
    left: -10000,
    top: 0,
    width: 640,
    height: 320,
    pointerEvents: 'none',
    // Opaco del todo, y escondido solo por estar fuera de la ventana.
    // Con `opacity` baja algunos navegadores se saltan la composición del
    // lienzo —no hay nada que ver, no lo pintan— y entonces no queda nada
    // que capturar: la tarjeta se quedaba en gris para siempre.
    opacity: 1,
};

// Techo de espera por miniatura. El mapa avisa con 'idle' cuando no le queda
// nada pendiente, pero en una zona nueva y con red lenta eso puede tardar:
// mejor una miniatura con el terreno a medio cargar que una tarjeta en
// blanco para siempre. Nueve segundos y no seis porque en un teléfono con
// relieve y vegetación la primera tanda de teselas tarda de verdad.
const MS_MAXIMO = 9000;

const FabricaMiniaturas = () => {
    const mapaRef = useRef(null);
    const ocupadoRef = useRef(false);
    const [encargo, setEncargo] = useState(null);
    const encargoRef = useRef(null);
    encargoRef.current = encargo;

    const tomarSiguiente = useCallback(() => {
        if (ocupadoRef.current) return;
        const siguiente = siguienteEncargo();
        if (!siguiente) return;
        ocupadoRef.current = true;
        setEncargo(siguiente);
    }, []);

    useEffect(() => registrarFabrica(tomarSiguiente), [tomarSiguiente]);

    // Captura cuando el mapa se queda quieto con el encargo puesto.
    useEffect(() => {
        const map = mapaRef.current;
        if (!map || !encargo) return undefined;

        let cerrado = false;
        const terminar = (dataUrl) => {
            if (cerrado) return;
            cerrado = true;
            entregar(encargo.firma, dataUrl);
            encargo.resolve(dataUrl);
            ocupadoRef.current = false;
            setEncargo(null);
            // El siguiente en el mismo hilo de eventos, no de inmediato: así
            // el mapa alcanza a soltar lo del encargo anterior antes de que
            // le llegue el nuevo.
            setTimeout(tomarSiguiente, 0);
        };

        const capturar = () => {
            try {
                // `redraw()` fuerza un pintado sincrónico ANTES de leer. Sin
                // esto el lienzo puede estar con el contenido del encargo
                // anterior: `preserveDrawingBuffer` conserva el último
                // pintado, y "el último" no siempre es el que se acaba de
                // pedir.
                map.redraw();
                // WebP si el navegador sabe exportarlo, PNG si no.
                //
                // `toDataURL` con un tipo no soportado NO falla: devuelve un
                // PNG etiquetado como 'image/png' y se queda tan tranquilo.
                // Safari y los WebKit de iOS (Brave y Chrome de iPhone son
                // WebKit por dentro) llevan años sin exportar WebP, así que
                // pedirlo a ciegas funcionaba en el escritorio y en el
                // teléfono devolvía otra cosa. Se comprueba lo que salió, no
                // lo que se pidió.
                const lienzo = map.getCanvas();
                let url = lienzo.toDataURL('image/webp', 0.85);
                if (!url.startsWith('data:image/webp')) {
                    url = lienzo.toDataURL('image/png');
                }
                // Un lienzo que todavía no ha pintado nada devuelve un PNG
                // mínimo. Entregarlo dejaría la tarjeta con un rectángulo en
                // blanco para siempre, que es peor que reintentar.
                if (url.length < 1024) { terminar(null); return; }
                terminar(url);
            } catch {
                // Un lienzo "sucio" (una tesela de otro origen sin CORS) hace
                // que toDataURL lance. No es recuperable reintentando, así
                // que se entrega `null` y la tarjeta enseña su respaldo.
                terminar(null);
            }
        };

        const alQuedarQuieto = () => capturar();
        map.once('idle', alQuedarQuieto);
        const techo = setTimeout(capturar, MS_MAXIMO);

        return () => {
            clearTimeout(techo);
            map.off('idle', alQuedarQuieto);
        };
    }, [encargo, tomarSiguiente]);

    const parcela = encargo?.parcela ?? null;
    const vertices = parcela?.vertices ?? null;
    const celdas = vertices
        ? mecatesPintados(vertices, parcela.celdas,
                          parcela.rejilla_meta?.expandidas, colorDeCultivoId)
        : null;
    const rejilla = vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0])
        : null;

    return (
        <div style={FUERA_DE_PANTALLA} aria-hidden="true">
            <MapView
                capturable
                // Con relieve y vegetación: es lo que hace que la miniatura se
                // parezca a lo que el agricultor vio al trazar. Aquí sí sale a
                // cuenta —se paga una vez y se reparte entre todas— mientras
                // que un mapa por tarjeta no podía permitírselo.
                terrain
                // La vegetación no sale sola: la capa 3D arranca vacía y solo
                // se puebla con `mostrarDosel` encendido y a zoom >= 13
                // (ZOOM_MINIMO_ARBOLES). Encuadrada a una parcela el zoom
                // ronda 18-19, así que la condición se cumple.
                mostrarDosel
                pitch={50}
                bearing={-20}
                interactive={false}
                encuadrarA={vertices}
                dibujo={vertices}
                dibujoCerrado
                dibujoSoloArea
                rejilla={rejilla}
                celdasPintadas={celdas}
                trazadoRiego={parcela?.trazado ?? null}
                onReady={(map) => { mapaRef.current = map; tomarSiguiente(); }}
                style={{ position: 'absolute', inset: 0 }}
            />
        </div>
    );
};

export default FabricaMiniaturas;
