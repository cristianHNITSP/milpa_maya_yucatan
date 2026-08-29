import { useCallback, useEffect, useRef, useState } from 'react';
import MapView from './MapView';
import {
    mecatesPintados, segmentosRejilla, celdasMecate, microceldasBorde,
    hojasVisibles,
} from '../utils/rejillaMecates';
import { colorDeCultivoId, cultivoPorId, COLOR_SIN_USAR } from '../utils/cultivos';
import { obtenerCatalogos } from '../utils/catalogos';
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


/**
 * Un rótulo por mecate: qué se siembra y con qué se riega.
 *
 * Se arma aquí y no en el backend porque son datos que la lista ya tiene —
 * el reparto, los overrides y el catálogo— y pedirlos otra vez por cada
 * tarjeta sería una consulta por miniatura.
 *
 * Los mecates SIN USAR también llevan el suyo, y ese es el punto: sin
 * marca, un mecate en barbecho se ve como un hueco y no como una decisión.
 * El rojo del rótulo es el mismo `COLOR_SIN_USAR` que pinta su relleno.
 */
function etiquetasDeMecates(parcela, vertices) {
    if (!Array.isArray(vertices) || vertices.length < 3) return null;

    const origen = vertices[0];
    const completas = celdasMecate(vertices, origen);
    const clavesCompletas = new Set(completas.map((c) => c.clave));
    const base = [...completas, ...microceldasBorde(vertices, origen, clavesCompletas)];
    const hojas = hojasVisibles(base, new Set(parcela.rejilla_meta?.expandidas ?? []));
    const porClave = new Map(hojas.map((c) => [c.clave, c]));

    const metodos = obtenerCatalogos().metodosRiego ?? [];
    const nombreMetodo = (id) => metodos.find((m) => m.id === id)?.nombre ?? null;
    // Con qué se riega cada cultivo: el suyo si lo tiene, el de la parcela si no.
    const metodoDe = (cultivoId) => {
        const propio = (parcela.reparto ?? [])
            .find((c) => c.cultivo_id === cultivoId)?.metodo_riego_id;
        return nombreMetodo(propio ?? parcela.metodo_riego_id);
    };

    const features = [];
    for (const [clave, info] of Object.entries(parcela.celdas ?? {})) {
        const celda = porClave.get(clave);
        if (!celda) continue;
        const cultivoId = info?.cultivo_id ?? null;
        const esquinas = celda.esquinas;
        const centro = [
            esquinas.reduce((a, e) => a + e[0], 0) / esquinas.length,
            esquinas.reduce((a, e) => a + e[1], 0) / esquinas.length,
        ];

        let texto;
        let color;
        if (cultivoId == null) {
            // El mecate que se decidió NO sembrar. Con marca, porque sin
            // ella se lee como un hueco y no como una decisión.
            texto = 'sin usar';
            color = COLOR_SIN_USAR;
        } else {
            const cultivo = cultivoPorId(cultivoId);
            const metodo = metodoDe(cultivoId);
            // Dos renglones: el cultivo pesa más que el riego, y en un
            // recuadro de 160 px una sola línea con los dos no cabe.
            texto = [cultivo?.nombre ?? '—', metodo?.toLowerCase()]
                .filter(Boolean).join('\n');
            color = colorDeCultivoId(cultivoId);
        }

        features.push({
            type: 'Feature',
            properties: { texto, color },
            geometry: { type: 'Point', coordinates: centro },
        });
    }
    return features.length ? { type: 'FeatureCollection', features } : null;
}

const FabricaMiniaturas = () => {
    // ── El mapa va en ESTADO, no en un ref ──────────────────────────────
    //
    // Con un ref, esto se bloqueaba para siempre y en todas las
    // plataformas —también en escritorio, así que no era cosa del
    // teléfono—:
    //
    //   1. la tarjeta pide su miniatura: `ocupado = true`, encargo puesto;
    //   2. el efecto de captura corre y `mapaRef.current` todavía es null,
    //      porque el mapa tarda ~1.5-2 s en su evento 'load'. Sale;
    //   3. un ref no dispara render, así que ese efecto NO vuelve a correr
    //      cuando el mapa por fin llega;
    //   4. `onReady` llama a `tomarSiguiente`, pero `ocupado` ya es true y
    //      sale de inmediato.
    //
    // Nadie captura nunca y el encargo se queda tomado: la tarjeta en gris
    // para siempre. En estado, la llegada del mapa vuelve a disparar el
    // efecto, que es justo lo que hacía falta.
    const [mapa, setMapa] = useState(null);
    const ocupadoRef = useRef(false);
    const [encargo, setEncargo] = useState(null);
    // ¿La vegetación de la vista actual ya está sembrada? Se reinicia con
    // cada encargo: la del encargo anterior no dice nada del nuevo.
    const vegetacionRef = useRef(false);
    // La captura que quedó esperando a la vegetación.
    const pendienteRef = useRef(null);

    const tomarSiguiente = useCallback(() => {
        if (ocupadoRef.current) return;
        const siguiente = siguienteEncargo();
        if (!siguiente) return;
        ocupadoRef.current = true;
        vegetacionRef.current = false;
        pendienteRef.current = null;
        setEncargo(siguiente);
    }, []);

    useEffect(() => registrarFabrica(tomarSiguiente), [tomarSiguiente]);

    // Captura cuando el mapa se queda quieto con el encargo puesto.
    useEffect(() => {
        const map = mapa;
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

        const capturar = (forzar = false) => {
            // Si el mapa ya está quieto pero la vegetación aún no ha
            // llegado, se aplaza: `onVegetacionLista` vuelve a llamar aquí.
            // `forzar` lo salta — lo usa el techo de tiempo, que existe
            // justo para el caso de que algo no llegue nunca: si también se
            // aplazara, la espera no tendría techo y volveríamos a la
            // tarjeta en gris para siempre.
            if (!forzar && !vegetacionRef.current) {
                pendienteRef.current = capturar;
                return;
            }
            pendienteRef.current = null;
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

        // ── Y esperar también a la VEGETACIÓN ───────────────────────────
        //
        // 'idle' dice que el mapa terminó de pintar teselas, no que los
        // árboles estén sembrados: el remuestreo arranca 200 ms DESPUÉS de
        // 'moveend' y encima baja teselas de dosel. Capturar en 'idle' daba
        // una miniatura sin un solo árbol — que era justo lo que se veía.
        //
        // `vegetacionRef` lo pone `onVegetacionLista`. Si para cuando el
        // mapa queda quieto todavía no ha llegado, se espera a que llegue;
        // el techo de tiempo sigue cubriendo el caso de que no llegue nunca.
        // ── Esperar a 'idle', pero solo si hay algo que esperar ─────────
        //
        // `once('idle')` NO dispara si el mapa YA está quieto: no hay
        // transición a idle porque nunca dejó de estarlo. Y eso es
        // justamente lo normal aquí a partir de la segunda miniatura — la
        // primera deja el mapa cargado y las demás solo mueven la cámara.
        // Sin esta comprobación, cada tarjeta a partir de la segunda
        // esperaba los nueve segundos del techo antes de capturar.
        //
        // Es la misma lección que ya está escrita en PintorMecates.jsx,
        // por el mismo evento y con el mismo síntoma.
        let raf = 0;
        const alQuedarQuieto = () => capturar(false);
        if (map.loaded()) {
            // Un cuadro de margen para que el encuadre nuevo llegue a
            // pintarse: capturar en el mismo tick devolvería la vista de la
            // parcela ANTERIOR, que es peor que tardar.
            raf = requestAnimationFrame(() => requestAnimationFrame(() => capturar(false)));
        } else {
            map.once('idle', alQuedarQuieto);
        }
        const techo = setTimeout(() => capturar(true), MS_MAXIMO);

        return () => {
            clearTimeout(techo);
            if (raf) cancelAnimationFrame(raf);
            map.off('idle', alQuedarQuieto);
        };
    }, [mapa, encargo, tomarSiguiente]);

    const parcela = encargo?.parcela ?? null;
    const vertices = parcela?.vertices ?? null;
    const celdas = vertices
        ? mecatesPintados(vertices, parcela.celdas,
                          parcela.rejilla_meta?.expandidas, colorDeCultivoId)
        : null;
    const rejilla = vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0])
        : null;
    const etiquetas = vertices ? etiquetasDeMecates(parcela, vertices) : null;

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
                etiquetasCeldas={etiquetas}
                // Más aire que el del mapa normal: la miniatura es un
                // recuadro de 160 px y con el encuadre justo la parcela toca
                // los bordes, que se lee como si estuviera recortada.
                encuadrePadding={64}
                encuadreZoomMax={18}
                trazadoRiego={parcela?.trazado ?? null}
                // La instancia puede cambiar: en desarrollo React monta,
                // desmonta y vuelve a montar, y el primer mapa llega a
                // perder su contexto WebGL antes de cargar. Se guarda la
                // ÚLTIMA, y se intenta tomar encargo por si la cola ya
                // tenía alguno esperando a que hubiera mapa.
                onReady={(map) => { setMapa(map); tomarSiguiente(); }}
                onVegetacionLista={() => {
                    vegetacionRef.current = true;
                    // Si la captura ya había llegado y se aplazó por falta de
                    // árboles, ahora sí.
                    pendienteRef.current?.(false);
                }}
                style={{ position: 'absolute', inset: 0 }}
            />
        </div>
    );
};

export default FabricaMiniaturas;
