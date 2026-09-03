import { useCallback, useEffect, useRef, useState } from 'react';
import MapView from './MapView';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { colorDeCultivoId } from '../utils/cultivos';
// El MISMO helper que usa el detalle: duplicarlo dejaría que la miniatura y
// el mapa grande enseñaran cosas distintas de la misma parcela.
import { etiquetasDeMecates } from '../utils/etiquetasMecates';
import { preferenciasMapa, onCambioPreferenciasMapa } from '../utils/preferenciasMapa';
import { leerVista } from '../utils/vistaMapa';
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


// El centro de un polígono, para nacer ya encima de él. La media de los
// vértices basta: no hace falta el centroide exacto para elegir dónde abre
// una cámara que se va a reencuadrar en el mismo segundo.
const centroDe = (vertices) => {
    if (!Array.isArray(vertices) || vertices.length === 0) return undefined;
    const n = vertices.length;
    const suma = vertices.reduce(
        (a, v) => [a[0] + v[0], a[1] + v[1]], [0, 0],
    );
    return [suma[0] / n, suma[1] / n];
};

const FabricaMiniaturas = () => {
    // Cómo tiene el usuario configurado SU mapa. Se sigue, no se inventa.
    const [prefs, setPrefs] = useState(preferenciasMapa);
    useEffect(() => onCambioPreferenciasMapa(setPrefs), []);
    // El pitch de su última vista: si mira en plano, la miniatura en plano.
    const vista = leerVista();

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
    // Cuántos encargos van. Sirve de clave de encuadre: la firma de la
    // parcela NO vale para eso, porque es la misma cada vez que se recaptura
    // la misma parcela — y entonces el encuadre se saltaba y la foto salía
    // con la cámara donde hubiera quedado. Ver `encuadreClave` en MapView.
    //
    // ESTADO y no ref: tiene que llegar al render para que MapView lo vea.
    // Un ref cambia sin avisar a nadie, así que la prop se quedaría con el
    // valor del render anterior — justo el fallo que se quiere evitar.
    const [nEncargo, setNEncargo] = useState(0);
    // ¿La vegetación de la vista actual ya está sembrada? Se reinicia con
    // cada encargo: la del encargo anterior no dice nada del nuevo.
    const vegetacionRef = useRef(false);
    // Si la cámara ya está sobre ESTA parcela. Se pone a falso en cada
    // encargo, como la vegetación: lo que valía para la parcela anterior no
    // vale para la siguiente.
    const encuadradoRef = useRef(false);
    // La captura que quedó esperando.
    const pendienteRef = useRef(null);

    const tomarSiguiente = useCallback(() => {
        if (ocupadoRef.current) return;
        const siguiente = siguienteEncargo();
        if (!siguiente) return;
        ocupadoRef.current = true;
        vegetacionRef.current = false;
        encuadradoRef.current = false;
        pendienteRef.current = null;
        setNEncargo((n) => n + 1);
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

        // ── Encuadrar aquí mismo, justo antes de disparar ──────────────
        //
        // No como último recurso: SIEMPRE. El encuadre de MapView corre en
        // cuanto el estilo es utilizable, que es ANTES del evento 'load' y
        // por tanto antes de que se active el terreno — comprobado en el
        // registro: encuadra a zoom 18.69 y el 'load' llega después. Y
        // activar el relieve mueve la cámara, así que para cuando se toma la
        // foto la vista ya no es la que se encuadró.
        //
        // Reencuadrar en el último instante es barato (`duration: 0`, no hay
        // animación) y hace que la foto salga bien sin depender de en qué
        // orden ocurrieron las cosas antes.
        const encuadrarAhora = () => {
            const vs = encargo?.parcela?.vertices;
            if (!mapa || !(vs?.length >= 3)) return;
            try {
                const lngs = vs.map((v) => v[0]);
                const lats = vs.map((v) => v[1]);
                const mx = (Math.max(...lngs) - Math.min(...lngs)) * 0.12;
                const my = (Math.max(...lats) - Math.min(...lats)) * 0.12;
                const pitchPrevio = mapa.getPitch();
                // A plomo para medir: con la cámara inclinada `fitBounds` se
                // aleja muchísimo para meter la caja en el trapecio.
                if (pitchPrevio > 0) mapa.setPitch(0);
                mapa.fitBounds(
                    [[Math.min(...lngs) - mx, Math.min(...lats) - my],
                     [Math.max(...lngs) + mx, Math.max(...lats) + my]],
                    { padding: 16, duration: 0, maxZoom: 20 },
                );
                if (pitchPrevio > 0) mapa.setPitch(pitchPrevio);
                encuadradoRef.current = true;
            } catch { /* si no se puede, se captura con lo que haya */ }
        };

        const capturar = async (forzar = false) => {
            // Si el mapa ya está quieto pero la vegetación aún no ha
            // llegado, se aplaza: `onVegetacionLista` vuelve a llamar aquí.
            // `forzar` lo salta — lo usa el techo de tiempo, que existe
            // justo para el caso de que algo no llegue nunca: si también se
            // aplazara, la espera no tendría techo y volveríamos a la
            // tarjeta en gris para siempre.
            // Ni antes de que la cámara esté sobre la parcela.
            //
            // Es una espera aparte de la vegetación y por un motivo distinto:
            // 'idle' y el dosel se cumplen igual estando el mapa donde nació,
            // así que sin esto se fotografiaba la vista de arranque —la
            // parcela como un punto en medio de la costa— y esa foto se
            // guardaba en el caché como buena. Se reportó como "a veces no
            // carga bien la coordenada y se ve hipermegalejos".
            if (!forzar && !(vegetacionRef.current && encuadradoRef.current)) {
                pendienteRef.current = capturar;
                return;
            }
            pendienteRef.current = null;
            try {
                // ── Dos cuadros para que la vegetación llegue al lienzo ──
                //
                // `onVegetacionLista` dice que los DATOS de los árboles están
                // listos, no que se hayan pintado: las copas las dibuja una
                // capa propia de Three.js, que pinta en su siguiente vuelta.
                // Capturando en el mismo instante salía el terreno pelado
                // aunque los árboles ya estuvieran calculados — que es como
                // se veía la miniatura.
                //
                // No es una espera a ciegas: son los dos cuadros que separan
                // "hay datos" de "están en pantalla", y con `redraw()`
                // después para forzar el pintado final.
                // La cámara, a su sitio, justo antes de leer el lienzo.
                encuadrarAhora();
                if (!forzar) {
                    await new Promise((r) => {
                        requestAnimationFrame(() => requestAnimationFrame(r));
                    });
                    // El mapa pudo irse en esos dos cuadros.
                    if (!map?.style) return;
                }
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
        // El plazo dispara la captura pase lo que pase, para que una tarjeta
        // no se quede en gris para siempre. No hace falta encuadrar aquí: la
        // propia captura lo hace justo antes de leer el lienzo.
        const techo = setTimeout(() => {
            capturar(true);
        }, MS_MAXIMO);

        return () => {
            clearTimeout(techo);
            if (raf) cancelAnimationFrame(raf);
            map.off('idle', alQuedarQuieto);
        };
    }, [mapa, encargo, tomarSiguiente]);

    const parcela = encargo?.parcela ?? null;
    const vertices = parcela?.vertices ?? null;
    const angulo = parcela?.rejilla_meta?.angulo ?? 0;
    const celdas = vertices
        ? mecatesPintados(vertices, parcela.celdas,
                          parcela.rejilla_meta?.expandidas, colorDeCultivoId, angulo)
        : null;
    const rejilla = vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0], angulo)
        : null;
    const etiquetas = vertices ? etiquetasDeMecates(parcela, vertices) : null;

    return (
        <div style={FUERA_DE_PANTALLA} aria-hidden="true">
            <MapView
                capturable
                // ── La configuración es la DEL USUARIO, no la nuestra ──
                //
                // Antes iban `terrain` y `mostrarDosel` forzados aquí. Se
                // veía bien, y estaba mal: si alguien puso el mapa
                // principal en foto plana sin relieve ni árboles es porque
                // así lo quiere ver —o porque su aparato no da para más— y
                // devolvérselo en 3D en otra pantalla es ignorar una
                // decisión suya.
                //
                // Ahora sale de `preferenciasMapa()`, que es donde el mapa
                // principal las deja.
                terrain={prefs.relieve}
                mostrarDosel={prefs.relieve}
                baseLayer={prefs.baseLayer}
                // La cámara también: si mira en plano, la miniatura en
                // plano. `vistaMapa` guarda el pitch de su última vista.
                pitch={vista?.pitch ?? 50}
                bearing={vista?.bearing ?? -20}
                interactive={false}
                // ── Arrancar YA sobre la parcela ─────────────────────────
                //
                // Sin centro inicial el mapa nace donde nazca —el centro por
                // omisión, el estado entero— y solo se acerca cuando
                // `encuadrarA` consigue medir el contenedor y volar. Eso son
                // unos segundos mirando un paisaje que no es el de la
                // parcela, y se veía: "se queda hipermega lejos y luego se
                // acomoda".
                //
                // Dándole el centro de los vértices nace ya encima; el
                // encuadre solo ajusta el zoom fino, que no da salto.
                center={centroDe(vertices)}
                zoom={16}
                // Cada encargo reencuadra, aunque sea la misma parcela: la
                // instancia se reutiliza y sin esto la segunda captura salía
                // con la cámara donde hubiera quedado. Ver `encuadreClave`.
                encuadreClave={`${encargo?.firma ?? ''}#${nEncargo}`}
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
                // Un pelo de aire, no un paisaje. Con 0.35 la parcela
                // salía como un sello en medio del monte: en un recuadro de
                // tarjeta lo que tiene que reconocerse es la FORMA del
                // terreno, y para eso hace falta que lo llene.
                encuadreMargen={0.12}
                encuadrePadding={16}
                // El aire lo pone `encuadreMargen`, que es relativo a la
                // parcela. Esto es solo el tope para que una parcela
                // diminuta no acabe mirando tejas — y tiene que ser ALTO,
                // porque si no es el tope el que manda y no el margen:
                // con 18, una parcela de 0.16 ha no llegaba a llenar ni un
                // cuarto del recuadro por mucho margen que se pusiera.
                encuadreZoomMax={20}
                trazadoRiego={parcela?.trazado ?? null}
                // La instancia puede cambiar: en desarrollo React monta,
                // desmonta y vuelve a montar, y el primer mapa llega a
                // perder su contexto WebGL antes de cargar. Se guarda la
                // ÚLTIMA, y se intenta tomar encargo por si la cola ya
                // tenía alguno esperando a que hubiera mapa.
                onReady={(map) => { setMapa(map); tomarSiguiente(); }}
                onEncuadrado={() => {
                    encuadradoRef.current = true;
                    pendienteRef.current?.();
                }}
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
