import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCultivos } from '../hooks/useCultivos';
import MapView from './MapView';
import { perf } from '../utils/perfLog';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { colorDeCultivoId } from '../utils/cultivos';
// El MISMO helper que usa el detalle: duplicarlo dejaría que la miniatura y
// el mapa grande enseñaran cosas distintas de la misma parcela.
import { etiquetasDeMecates } from '../utils/etiquetasMecates';
import {
    preferenciasMapa, onCambioPreferenciasMapa, doselEfectivo,
} from '../utils/preferenciasMapa';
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

// ¿Exporta WebP este navegador? `null` = aún no se sabe (se averigua con la
// primera miniatura).
let exportaWebp = null;
const blobDe = (lienzo, tipo, calidad) => new Promise((ok) => { lienzo.toBlob(ok, tipo, calidad); });
const dataUrlDe = (blob) => new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => mal(r.error);
    r.readAsDataURL(blob);
});

// Techo de espera por miniatura. El mapa avisa con 'idle' cuando no le queda
// nada pendiente, pero en una zona nueva y con red lenta eso puede tardar:
// mejor una miniatura con el terreno a medio cargar que una tarjeta en
// blanco para siempre.
//
// ── La causa de fondo NO era este techo ──────────────────────────────────
//
// Subir esto de 9 a 14s (commit anterior) fue un primer arreglo INCOMPLETO:
// tapaba el síntoma de una sesión fría en general, pero una parcela concreta
// seguía saliendo pelona SIEMPRE, sin importar en qué posición de la cola
// estuviera — descartaba la teoría de "cola fría". La causa real vivía en
// `MapView.jsx::remuestrear`: su reintento de elevación (`esReintento`)
// arrancaba una GENERACIÓN nueva cada 1200ms, y cualquier chunk cuyo worker
// tardara más que eso perdía la carrera y se descartaba —aunque hubiera
// encontrado árboles reales—: `[perf][chunk] descartado (resultado
// obsoleto: la vista cambió mientras esperaba el worker)`. Comprobado
// bajando el dosel y la foto satelital REALES de esa tesela exacta: selva
// de verdad (88% de píxeles con dosel, foto uniformemente verde), no tierra
// pelada — el bug estaba en la cancelación, no en los datos.
//
// Ya arreglado en origen: el intervalo del reintento subió a 2500ms (más
// que el peor caso medido de una tesela lenta, ~1.8s), así que una tesela
// lenta pero real ahora tiene margen para llegar antes de que el siguiente
// reintento la invalide.
//
// Este techo sigue existiendo como RED DE SEGURIDAD, no como mecanismo
// principal — y su número tiene que seguir cubriendo el peor caso real:
// `evento 'load'=4701.0ms` (el propio mapa) + hasta 5 reintentos de 2500ms
// (12500ms) = ~17.2s en el peor caso. 20s deja margen de sobra sin
// convertirse en una espera eterna si de plano el DEM nunca llega.
const MS_MAXIMO = 20000;

// Cuánto vive el mapa SIN encargos antes de soltarlo. Mis Parcelas se queda
// montada (Ionic guarda las pestañas), así que el mapa de la fábrica seguía
// vivo al volver al principal: otro contexto WebGL y ~45 MB de GPU (medido,
// Android emulado) para nada. En Android eso empujaba al navegador a matar el
// lienzo del mapa principal ("se llevó el dibujo del mapa"). Unos segundos de
// gracia para que una ráfaga de encargos no lo monte y desmonte en bucle.
const MS_SOLTAR = 4000;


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
    // El mapa solo existe mientras hay encargos (ver MS_SOLTAR).
    const [montada, setMontada] = useState(false);
    const soltarRef = useRef(0);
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
    // Cuántos árboles traía el ÚLTIMO aviso de `onVegetacionLista`, sea cual
    // sea su `elevacionCompleta` — solo para la traza de diagnóstico
    // `[perf][miniatura]`. No gobierna nada: 0 puede ser una respuesta
    // legítima (una parcela de verdad sin vegetación cerca), así que no se
    // usa para decidir si esperar más.
    const ultimoArbolesRef = useRef(null);
    // Si la cámara ya está sobre ESTA parcela. Se pone a falso en cada
    // encargo, como la vegetación: lo que valía para la parcela anterior no
    // vale para la siguiente.
    const encuadradoRef = useRef(false);
    // Cuándo se encuadró (ver `onVegetacionLista`).
    const encuadradoEnRef = useRef(Infinity);
    // La captura que quedó esperando.
    const pendienteRef = useRef(null);

    const tomarSiguiente = useCallback(() => {
        if (ocupadoRef.current) return;
        const siguiente = siguienteEncargo();
        clearTimeout(soltarRef.current);
        if (!siguiente) {
            soltarRef.current = setTimeout(() => { setMontada(false); setMapa(null); }, MS_SOLTAR);
            return;
        }
        setMontada(true);
        ocupadoRef.current = true;
        vegetacionRef.current = false;
        ultimoArbolesRef.current = null;
        encuadradoRef.current = false;
        encuadradoEnRef.current = Infinity;
        pendienteRef.current = null;
        setNEncargo((n) => n + 1);
        setEncargo(siguiente);
    }, []);

    useEffect(() => registrarFabrica(tomarSiguiente), [tomarSiguiente]);
    useEffect(() => () => clearTimeout(soltarRef.current), []);

    // Captura cuando el mapa se queda quieto con el encargo puesto.
    useEffect(() => {
        const map = mapa;
        if (!map || !encargo) return undefined;
        // Traza NUEVA: para saber si una miniatura sale pelona por el TECHO
        // de tiempo (MS_MAXIMO) ganándole a la vegetación, o por otra causa.
        // Mide desde que ESTE encargo arrancó (no desde que cargó el mapa),
        // que es lo que de verdad compite contra MS_MAXIMO.
        const tEncargo0 = performance.now();

        let cerrado = false;
        let reloj = 0; // reintento mientras faltan teselas
        let reencuadrado = false;
        const terminar = (dataUrl, motivo) => {
            if (cerrado) return;
            cerrado = true;
            perf(`[perf][miniatura] parcela=${encargo?.parcela?.id ?? '?'}`
                + ` motivo=${motivo}`
                + ` vegetacionLista=${vegetacionRef.current}`
                // ÚLTIMO conteo real de árboles que mandó MapView, sea cual
                // sea su elevación — la pregunta que la traza anterior no
                // contestaba: "vegetación lista" solo decía que la señal
                // llegó con `elevacionCompleta:true`, nunca cuántos árboles
                // traía esa señal.
                + ` arboles=${ultimoArbolesRef.current}`
                + ` encuadrado=${encuadradoRef.current}`
                + ` tardo=${(performance.now() - tEncargo0).toFixed(0)}ms`);
            // Solo la captura COMPLETA va a disco. La forzada por el techo
            // (teselas o árboles a medio llegar) o la fallida sirven para
            // esta sesión, pero guardadas eran para siempre: la tarjeta se
            // quedaba con la foto a medias en esa etapa de la parcela.
            entregar(encargo.firma, dataUrl, motivo === 'vegetacion-lista');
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
                // `onVegetacionLista` YA espera, del lado de MapView, a que
                // ningún árbol siga con su animación de nacer o morir en
                // marcha (ver el comentario grande junto a esa llamada,
                // `creciendoOMuriendo()` en arbolesCapa3d.js) — antes esta
                // capa esperaba un número fijo de milisegundos adivinando
                // cuánto tardaba esa animación, y salió corto: medido en
                // vivo, `arboles=797` con 397 todavía a medio crecer en el
                // instante de la captura. Ya no hace falta adivinar nada
                // aquí: la señal misma es la garantía.
                //
                // Lo que SÍ sigue haciendo falta son estos dos cuadros: son
                // el retraso de UN cuadro entre "los datos ya están" y
                // "Three.js pintó su copa", que es un problema distinto y
                // más chico (un cuadro de WebGL, no una animación de
                // cientos de ms) — capturando en el mismo instante que la
                // señal llega, el lienzo podía traer el pintado ANTERIOR.
                // Una vez por encargo: cada `fitBounds` es un movimiento de
                // cámara y un remuestreo, y repetirlo en la espera de abajo
                // atascaba el hilo principal (medido: página colgada a 25 s).
                if (!reencuadrado) { reencuadrado = true; encuadrarAhora(); }
                // Y con TODAS sus teselas: sin esto, la foto salía con media
                // parcela borrosa (la imagen de fondo aún llegando).
                // `areTilesLoaded` y no `loaded()`: este último exige además
                // un estilo sin cambios, y las capas animadas lo mantienen
                // "sucio" para siempre. El techo de MS_MAXIMO sigue mandando
                // si alguna tesela no llega nunca.
                if (!forzar && !map.areTilesLoaded()) {
                    clearTimeout(reloj);
                    reloj = setTimeout(() => { if (!cerrado) capturar(false); }, 150);
                    return;
                }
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
                // Pedir un tipo no soportado NO falla: sale un PNG. Safari y
                // los WebKit de iOS (Brave y Chrome de iPhone son WebKit por
                // dentro) no exportan WebP, así que se comprueba lo que salió,
                // no lo que se pidió — y se recuerda (`exportaWebp`) para no
                // codificar dos veces por miniatura.
                //
                // Con `toBlob` y no `toDataURL`: `toDataURL` copia el lienzo
                // Y lo comprime en el hilo principal, de golpe. Perfilado
                // abriendo Mis Parcelas: una tarea larga dominada por
                // `toDataURL` que congelaba la pantalla mientras se hacían
                // las miniaturas. `toBlob` toma la copia en el acto (lo que
                // ya se pintó con `redraw()`) y comprime aparte.
                const lienzo = map.getCanvas();
                let blob = exportaWebp !== false ? await blobDe(lienzo, 'image/webp', 0.85) : null;
                if (blob && exportaWebp == null) exportaWebp = blob.type === 'image/webp';
                if (!blob || blob.type !== 'image/webp') blob = await blobDe(lienzo, 'image/png');
                if (!blob) { terminar(null, 'lienzo-sin-blob'); return; }
                const url = await dataUrlDe(blob);
                // Un lienzo que todavía no ha pintado nada devuelve un PNG
                // mínimo. Entregarlo dejaría la tarjeta con un rectángulo en
                // blanco para siempre, que es peor que reintentar.
                if (url.length < 1024) { terminar(null, forzar ? 'techo-lienzo-vacio' : 'vegetacion-lienzo-vacio'); return; }
                terminar(url, forzar ? 'techo-de-tiempo' : 'vegetacion-lista');
            } catch {
                // Un lienzo "sucio" (una tesela de otro origen sin CORS) hace
                // que toDataURL lance. No es recuperable reintentando, así
                // que se entrega `null` y la tarjeta enseña su respaldo.
                terminar(null, 'excepcion-toDataURL');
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
            clearTimeout(reloj);
            if (raf) cancelAnimationFrame(raf);
            map.off('idle', alQuedarQuieto);
        };
    }, [mapa, encargo, tomarSiguiente]);

    const parcela = encargo?.parcela ?? null;
    // Memorizados: un derivado nuevo en cada render hacía que el mapa rehiciera
    // la malla 3D y reenviara los mecates a su worker sin que nada cambiara
    // (mismo arreglo que MecateDetalleModal.jsx). El catálogo entra como
    // dependencia porque decide los colores.
    const cultivosCatalogo = useCultivos();
    const vertices = parcela?.vertices ?? null;
    const angulo = parcela?.rejilla_meta?.angulo ?? 0;
    const celdas = useMemo(() => (vertices
        ? mecatesPintados(vertices, parcela.celdas,
                          parcela.rejilla_meta?.expandidas, colorDeCultivoId, angulo)
        : null
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el catálogo cambia los colores
    ), [parcela, vertices, angulo, cultivosCatalogo]);
    const rejilla = useMemo(() => (vertices && vertices.length >= 3
        ? segmentosRejilla(vertices, vertices[0], angulo)
        : null), [vertices, angulo]);
    const etiquetas = useMemo(() => (vertices ? etiquetasDeMecates(parcela, vertices) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el catálogo cambia los nombres
        [parcela, vertices, cultivosCatalogo]);

    if (!montada) return null;
    return (
        <div style={FUERA_DE_PANTALLA} aria-hidden="true">
            <MapView
                capturable
                // Sin animación de nacer/morir: la captura espera a que no
                // quede ningún árbol animándose, y cada tanda de chunks
                // sumaba 450 ms más de espera para una foto fija. Medido en
                // el propio [perf][miniatura]: ver `motivo=vegetacion-lista`.
                animarArboles={false}
                // ── La configuración es la DEL USUARIO, no la nuestra ──
                //
                // Antes iban `terrain` y `mostrarDosel` forzados aquí. Se
                // veía bien, y estaba mal: si alguien puso el mapa
                // principal sin árboles es porque así lo quiere ver —o
                // porque su aparato no da para más— y devolvérselo en otra
                // pantalla es ignorar una decisión suya.
                //
                // `terrain` a secas (true), no una preferencia: esta prop
                // solo decide si el estilo lleva la fuente del DEM (para el
                // hillshade) — el relieve 3D real está desactivado en todas
                // partes, así que ya no hay nada que "preferir" aquí. Ver
                // utils/preferenciasMapa.js.
                terrain
                // La preferencia de VEGETACIÓN sí sale de `preferenciasMapa()`,
                // que es donde el mapa principal la deja. Ver el mismo
                // criterio en MecateDetalleModal.jsx.
                mostrarDosel={doselEfectivo(prefs)}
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
                trazadoRiego={parcela?.trazadoVigente ?? null}
                // La instancia puede cambiar: en desarrollo React monta,
                // desmonta y vuelve a montar, y el primer mapa llega a
                // perder su contexto WebGL antes de cargar. Se guarda la
                // ÚLTIMA, y se intenta tomar encargo por si la cola ya
                // tenía alguno esperando a que hubiera mapa.
                onReady={(map) => { setMapa(map); tomarSiguiente(); }}
                onEncuadrado={() => {
                    encuadradoRef.current = true;
                    encuadradoEnRef.current = performance.now();
                    pendienteRef.current?.();
                }}
                onVegetacionLista={({ arboles, elevacionCompleta, desde }) => {
                    // Se guarda SIEMPRE, encaje o no la condición de abajo —
                    // es lo único que permite ver, en la traza final, cuántos
                    // árboles había la ÚLTIMA vez que MapView avisó, sin
                    // importar si esa llamada llegó a marcar "listo". Antes
                    // no se registraba en absoluto: la traza confirmaba que
                    // `elevacionCompleta` había llegado a `true`, pero nunca
                    // decía si `arboles` era 0 en ese mismo instante — que es
                    // justo la pregunta que hacía falta responder.
                    ultimoArbolesRef.current = arboles;
                    // ── El argumento importa, y antes se descartaba ─────
                    //
                    // MapView.jsx manda `{ arboles, elevacionCompleta }` en
                    // CADA remuestreo, incluidos los que se quedan a medias
                    // porque el terreno de parte del recuadro aún no había
                    // cargado (`elevacionCompleta: false`) — y ÉL MISMO ya
                    // reintenta solo hasta `MAX_REINTENTOS_ELEVACION`,
                    // volviendo a llamar aquí cuando el reintento resuelve.
                    //
                    // Aquí se ignoraba el argumento por completo: cualquier
                    // llamada, completa o no, ponía `vegetacionRef.current =
                    // true` y disparaba la captura. Medido en vivo con la
                    // traza `[perf][miniatura]`: la primera miniatura de una
                    // sesión capturaba con `puntos=0 elevacionCompleta=false`
                    // —cero árboles, terreno aún sin resolver del todo— y
                    // aun así se entregaba como "vegetación lista", 634ms
                    // después de arrancar. Es justo la tarjeta que salía
                    // pelona, sin ningún error ni excepción de por medio.
                    //
                    // Con la condición, una llamada incompleta simplemente
                    // NO marca listo — se espera al reintento (que ya existe
                    // y ya funciona) o, si de verdad nunca llega, al techo
                    // de MS_MAXIMO de siempre, que sigue cubriendo ese caso.
                    if (!elevacionCompleta) return;
                    // De ESTA parcela: el aviso de la anterior llegaba ya
                    // con el encargo nuevo puesto y disparaba la foto en
                    // ~1 s, con el mismo número de árboles que la otra
                    // (medido: arboles=2052 en las dos). Vale solo un
                    // muestreo que EMPEZÓ con la cámara ya encuadrada.
                    if (desde != null && desde < encuadradoEnRef.current) return;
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
