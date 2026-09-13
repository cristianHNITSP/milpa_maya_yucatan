import { useState, useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { IonSpinner, IonFab, IonFabButton, IonButton, IonIcon, useIonToast, useIonActionSheet, useIonViewWillEnter, useIonViewWillLeave } from '@ionic/react';
import { water, mapOutline, leafOutline, informationCircleOutline, checkmarkOutline, closeCircleOutline, createOutline, moveOutline, syncOutline, chevronUpOutline, chevronDownOutline } from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import MapView from '../components/MapView';
import AvisoModal from '../components/ui/AvisoModal';
import { AVISO_DESCARTABLE, avisoInfo } from '../utils/avisos';
import { clasificarPunto, impideMarcar } from '../utils/aguaEnMapa';
import { elevacionEnPunto } from '../utils/relieveHybrid';
import { precargarMunicipios } from '../utils/buscarLugar';
import { BASE_LAYERS } from '../components/mapBaseLayers';
import CreditosMapaModal from '../components/CreditosMapaModal';
import MapaBuscadorModal from '../components/MapaBuscadorModal';
import CoordinateChips from '../components/CoordinateChips';
import LeyendaVegetacion from '../components/LeyendaVegetacion';
import LeyendaRaster from '../components/LeyendaRaster';
import TrazadoPanel from '../components/TrazadoPanel';
import '../components/TrazadoPanel.css';
import NuevaParcelaModal from '../components/NuevaParcelaModal';
import {
    seCruza, areaPoligonoM2, mecatesDe, MAX_MECATES_PARCELA, MECATE_LADO_M, rectanguloDesdeCentro,
    centroDe, rotarVertices, metrosPorGradoLat, metrosPorGradoLng, anguloDominante,
} from '../utils/mecates';
import { useIonRouter } from '@ionic/react';
import { guardarParcelaTrazada, actualizarParcelaTrazada, consumirModoDibujo, consumirCentroDibujo, consumirModoEdicion, eraRedimensionar, consumirModoPozo, pedirAbrirDetalle } from '../utils/parcelasGuardadas';
import { crearZona, actualizarZona, reasignarZonas } from '../utils/zonas';
import { pointInFeature, pointInRing } from '../utils/geo';
import { mapaVivo } from '../utils/mapaVivo';
import yucatanFrontera from './data/yucatan-frontera.json';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { elevarSobrePanel } from '../utils/elevarSobrePanel';
import {
    reactivarDescargasLocales, obtenerMunicipiosActivos, reactivarVegetacionLocal, reactivarCiudad3DLocal,
} from '../utils/relieveOffline';
import { onProgresoCarga, reiniciarProgreso } from '../utils/progresoCarga';
import { reiniciarAvisosCapaCaida, onCapaCaida, doselEstaCaido } from '../utils/avisoCapaCaida';
import { alturaDoselEn } from '../utils/dosel';
import { lugarCercano } from '../utils/lugarCercano';
import { esModoIOS } from '../utils/platform';
import { useAuth } from '../context/AuthContext';
import {
    consumirPuntoParaElMapa, ubicacionSiYaHayPermiso,
} from '../utils/ubicarUsuario';
import { DIMENSIONES_RASTER, obtenerCapaRaster, dimensionPorId } from '../utils/gisRasterDatos';
import { obtenerRasterCapa, establecerActivo as establecerRasterActivo, establecerDimension as establecerRasterDimension, establecerOpacidad as establecerRasterOpacidad } from '../utils/rasterCapaEstilo';
import { muestraGrilla } from '../utils/rasterCapaColor';
import './MapPage.css';
import { leerVista, guardarVista } from '../utils/vistaMapa';
import {
    preferenciasMapa, guardarPreferenciaMapa, onCambioPreferenciasMapa,
    doselEfectivo,
} from '../utils/preferenciasMapa';
import { marcarMapaAbierto, marcarMapaCerrado } from '../utils/mapaAbierto';

// Avisos de punto inválido: icono grande + texto corto sin jerga técnica
// (nada de "elevación ≤ 0 m") — pensado para alfabetización baja, el icono
// debe entenderse solo. Ver components/ui/AvisoModal.jsx.
const AVISOS = {
    agua: {
        icon: water,
        tone: 'danger',
        title: 'Es agua',
        subtitle: 'Ahí no se puede sembrar. Toca un punto de tierra firme.',
    },
    // El manglar y la ciénaga son agua, pero decir "es agua" sobre un manglar
    // se lee como un error del mapa: en la foto se ve vegetación, no una
    // laguna. Nombrarlos por lo que son explica el bloqueo en vez de
    // discutirlo, y de paso dice algo cierto del terreno.
    manglar: {
        icon: leafOutline,
        tone: 'warning',
        title: 'Es manglar',
        subtitle: 'El suelo está inundado y es zona protegida. Toca un punto de tierra firme.',
    },
    cienaga: {
        icon: water,
        tone: 'warning',
        title: 'Es humedal',
        subtitle: 'El suelo se inunda y no sirve para milpa. Toca un punto de tierra firme.',
    },
    fueraDeYucatan: {
        icon: mapOutline,
        tone: 'warning',
        title: 'Fuera de Yucatán',
        subtitle: 'Toca un punto dentro del estado de Yucatán.',
    },
};

// Nombre por defecto si el usuario guarda sin escribir uno. No se usa hoy —el
// botón Guardar exige nombre— pero deja el camino listo si algún día se
// permite guardar rápido.
export const NOMBRE_PARCELA_POR_DEFECTO = 'Parcela sin nombre';

// MapLibre usa orden [lng, lat]. Centro y límites del estado de Yucatán.
const YUCATAN_CENTER = [-89.624, 20.967];
const YUCATAN_BOUNDS = [[-90.9, 19.2], [-87.0, 22.1]]; 
const MapPage = () => {
    const [presentToast] = useIonToast();
    // El invitado no puede marcar parcelas: Mis Parcelas está detrás de
    // "Necesitas una cuenta", así que si pudiera trazar guardaría algo en una
    // pantalla que no puede abrir. Se sigue el mismo criterio que con
    // Administración — no se carga lo que no se puede usar, en vez de
    // enseñarlo y bloquearlo después.
    const { esInvitado, invitadoPuedeDimensionar, perfil } = useAuth();
    // El centro del municipio del perfil, si lo hay. Lo manda el backend en
    // `municipio_centro` ([lng, lat] del centroide): el nombre por sí solo no
    // sirve para mover una cámara.
    // Un solo uso: si vienes de conceder la ubicación, el mapa abre ahí. Se
    // lee UNA vez al montar —`useState` con función— porque leerlo en cada
    // render lo gastaría en el primero y el resto vería `null`.
    const [irAMiUbicacion] = useState(consumirPuntoParaElMapa);
    const puntoPendiente = irAMiUbicacion?.respaldo ?? null;
    const centroDelPerfil = Array.isArray(perfil?.municipio_centro)
        && perfil.municipio_centro.length === 2
        ? perfil.municipio_centro
        : null;
    const [presentActionSheet] = useIonActionSheet();
    const [readout, setReadout] = useState(null);

    // Precarga del catálogo de municipios (utils/buscarLugar.js) en cuanto
    // se monta el mapa, no solo cuando se abre el buscador. Reportado tal
    // cual: "la primera vez que abro la web... el buscador tarda demasiado,
    // parece que se congela". Si el primer intento tropieza con una
    // conexión fría, esto le da toda la exploración del mapa por delante
    // para resolver en segundo plano — para cuando el usuario de verdad
    // toca la lupa, ya está listo. No bloquea nada: es "fire and forget",
    // el resultado se cachea en el propio módulo y se descarta si nadie lo
    // usa.
    useEffect(() => { precargarMunicipios(); }, []);

    // Ciudad 3D por defecto (pedido explícito). A la vista general de todo
    // el estado (zoom 8 inicial, ver YUCATAN_CENTER/zoom más abajo) se ve
    // plana porque los edificios ni se piden hasta zoom 12+ y las calles son
    // líneas finas apenas visibles tan alejado — eso es así en cualquier
    // mapa vectorial a esa distancia (Apple/Google Maps también se ven así
    // de "vacíos" a nivel país/estado), no es un bug que se pueda arreglar
    // sin cambiar el zoom inicial de toda la app. Se acomoda solo en cuanto
    // se acerca a cualquier pueblo o ciudad.
    // Arranca con lo que el usuario dejó la última vez, no con un valor
    // fijo: la capa base es una preferencia suya y hasta ahora se perdía en
    // cada recarga — y no salía de esta pantalla, así que la miniatura de
    // Mis Parcelas no tenía forma de respetarla.
    const [baseLayer, setBaseLayer] = useState(() => preferenciasMapa().baseLayer);

    // Marca el PRÓXIMO cambio de `baseLayer` como automático (no una
    // elección) para que el efecto de abajo no lo guarde como preferencia.
    // Ver el efecto de respaldo a Satélite, más abajo.
    const cambioBaseAutomaticoRef = useRef(false);

    // Y se guarda cuando cambia — salvo que el cambio lo haya disparado el
    // propio código como respaldo ante un fallo, no el usuario.
    useEffect(() => {
        if (cambioBaseAutomaticoRef.current) {
            cambioBaseAutomaticoRef.current = false;
            return;
        }
        guardarPreferenciaMapa({ baseLayer });
    }, [baseLayer]);

    // Si los datos propios de "Ciudad 3D" (calles/edificios/agua/…) no
    // están disponibles —ver utils/avisoCapaCaida.js—, cae a Satélite en vez
    // de dejar al usuario viendo una base rota a medias con solo un aviso
    // que se pierde. Reportado tal cual: "que funcione el mapa con lo que
    // tiene [...] usar las alternativas".
    //
    // NO se guarda como preferencia (de ahí `cambioBaseAutomaticoRef`): es un
    // respaldo de ESTA visita, no una elección. Si se guardara, el día que
    // el servidor por fin tenga los datos el mapa seguiría arrancando en
    // Satélite para siempre, sin que nada se lo dijera al usuario.
    useEffect(() => {
        let yaCayo = false;
        return onCapaCaida(() => {
            if (yaCayo || baseLayer !== BASE_LAYERS.CIUDAD3D) return;
            yaCayo = true;
            cambioBaseAutomaticoRef.current = true;
            setBaseLayer(BASE_LAYERS.SATELITE);
            avisoInfo('Ciudad 3D no está disponible ahora mismo. Se muestra Satélite.');
        });
    }, [baseLayer]);
    // El terreno (DEM) está listo cuando el mapa quedó 'idle' tras cargar los
    // tiles visibles; hasta entonces mostramos un loading y bloqueamos clics.
    // Para llevar a dimensionar desde el aviso de "parcela guardada".
    const router = useIonRouter();

    // Cada visita al mapa es una carga NUEVA. Sin esto los totales de la
    // tarjeta de progreso seguían sumando sobre la visita anterior — ver
    // utils/progresoCarga.js.
    useEffect(() => { reiniciarProgreso(); reiniciarAvisosCapaCaida(); }, []);
    // El gesto de borde de PreferenciasMenu.jsx (deslizar/mantener pulsado
    // para abrir el panel) vive fuera de esta pantalla y no tiene forma de
    // saber si el mapa está montado — ver utils/mapaAbierto.js.
    //
    // NO con un `useEffect([])` de montaje/desmontaje: como ya explica el
    // comentario de `useIonViewWillEnter` más abajo, con IonTabs esta
    // página se monta UNA VEZ y se queda montada (solo se oculta) al
    // cambiar de pestaña — el cleanup de un efecto `[]` nunca vuelve a
    // correr, así que "entrar al mapa y luego ir a otra sección" marcaba
    // `mapaAbierto` y JAMÁS lo desmarcaba: el gesto quedaba apagado en
    // el resto de la app para siempre. Reportado tal cual: "si entro en
    // el mapa y luego voy a otra sección desaparece [el gesto]". Los
    // ganchos de ciclo de vida de Ionic sí se disparan en cada cambio de
    // pestaña, entrando y saliendo — ver `mecate-detalle` en
    // MecateDetalleModal.jsx, que por depender de `isOpen` (un toggle de
    // verdad, no un montaje) nunca tuvo este problema.
    useIonViewWillEnter(() => marcarMapaAbierto('map-page'));
    useIonViewWillLeave(() => marcarMapaCerrado('map-page'));
    // Red de seguridad: si esta página SÍ llega a desmontarse de verdad
    // (fuera de IonTabs, o un remonte por `key` en algún flujo futuro), que
    // no se quede la marca puesta para siempre.
    useEffect(() => () => marcarMapaCerrado('map-page'), []);
    const [terrainReady, setTerrainReady] = useState(false);
    // El motivo por el que este navegador no puede dibujar mapas, si es el
    // caso. Lo dice MapView (`onSinMapa`).
    const [sinMapa, setSinMapa] = useState(null);
    // Cuántas veces se ha vuelto a montar el mapa desde cero. Es la `key` del
    // <MapView>: cambiarla lo desmonta y lo monta de nuevo de verdad, con
    // contexto WebGL nuevo y TODOS sus efectos corriendo otra vez —que es lo
    // que hace falta, porque las capas de datos (mecates, trazado, celdas) las
    // ponen efectos que ya corrieron y no volverían a correr sobre un mapa
    // rehecho por dentro. Ver `onReintentar` en MapView.jsx.
    const [generacionMapa, setGeneracionMapa] = useState(0);
    // Negocios DENUE/INEGI en vuelo (MapView.jsx::pedirDenue) — un
    // cache-miss en el backend puede tardar hasta 6s (ver denue.py). Sin
    // ninguna señal, ese tiempo se siente como que la app se congeló; con
    // esto se pinta un indicador sutil que no bloquea el mapa (a diferencia
    // de `terrainReady`, que sí bloquea clics mientras carga el terreno).
    const [cargandoDenue, setCargandoDenue] = useState(false);
    // Marcador del punto elegido, gestionado por MapView (se borra con null).
    const [marker, setMarker] = useState(null);
    // Qué aviso mostrar (clave de AVISOS) o null si no hay ninguno abierto.
    const [aviso, setAviso] = useState(null);
    // Capa de color de altura de dosel (utils/dosel.js) — prendida por
    // defecto (ver components/dosel.js); el usuario la puede apagar con el
    // botón de la hoja si prefiere ver el satélite sin el tinte.
    // De las preferencias COMPARTIDAS, no de un estado de esta pantalla: así
    // lo heredan las miniaturas y el mapa del detalle, y sobrevive a recargar.
    //
    //   · `quiereDosel`   lo que el usuario pidió — es lo que se guarda.
    //   · `mostrarDosel`  lo que de verdad se dibuja, ya con la regla del
    //                     satélite aplicada.
    //
    // Separarlos es lo que permite que el botón se vea apagado en satélite
    // SIN perder la preferencia: al volver a otra capa reaparece como estaba.
    const [prefsMapa, setPrefsMapa] = useState(preferenciasMapa);
    useEffect(() => onCambioPreferenciasMapa(setPrefsMapa), []);
    // Solo lo que se DIBUJA: el botón (con su estado activo y su motivo) se
    // fue al propio mapa, así que esta pantalla ya no necesita saber qué
    // quiso el usuario ni cómo cambiarlo — solo qué pintar.
    const mostrarDosel = doselEfectivo(prefsMapa);
    // Mismo respaldo que la base "Ciudad 3D" (ver el efecto de arriba): si
    // el dosel no tiene datos, el botón de la hoja se deshabilita en vez de
    // quedar prendido sobre un mapa sin nada que mostrar. Reportado tal
    // cual: "los hubs [...] deberían decir disable [...] como en este caso
    // la vegetación [...] porque aún no corremos los workers".
    const [doselCaido, setDoselCaido] = useState(doselEstaCaido);
    useEffect(() => onCapaCaida(() => setDoselCaido(doselEstaCaido())), []);

    // ── Foto realista: la regla vive en las preferencias ────────────────
    //
    // Aquí había un `useRef` que, al entrar en satélite, APAGABA la
    // vegetación y el estilo de copas 3D, y al salir los restauraba desde
    // lo que hubiera guardado. Se ha quitado entero, y con él cuatro fallos
    // que parecían no tener relación:
    //
    //   · La regla solo corría en ESTA pantalla. Cambiar de capa desde otro
    //     mapa se la saltaba y quedaban satélite y vegetación a la vez.
    //   · Al restaurar reescribía el estilo del dosel con el que había
    //     guardado antes, pisando el que el usuario hubiera elegido entre
    //     medias: el preset que "se cambiaba solo" de árboles 3D a natural.
    //   · Mutaba una preferencia de verdad para conseguir un efecto de
    //     presentación, así que ir y volver del satélite podía dejarla
    //     distinta de como estaba.
    //   · Y no se heredaba: ninguna miniatura sabía nada de esto.
    //
    // Ahora se guarda la INTENCIÓN (`prefs.dosel`) y se deriva lo que se
    // PINTA (`doselEfectivo`, en utils/preferenciasMapa.js). La regla vale
    // en todos los mapas a la vez sin que nadie la aplique a mano, y la
    // preferencia sobrevive intacta a ir y volver del satélite.
    // Créditos del mapa: cerrado al montar, y sin persistencia — solo se abre
    // si el usuario toca el botón.
    const [creditos, setCreditos] = useState(false);
    // Buscador de municipio/pueblo/comisaría (utils/buscarLugar.js) — mismo
    // criterio que `creditos`: cerrado al montar, sin persistencia.
    const [buscadorAbierto, setBuscadorAbierto] = useState(false);

    // Progreso de carga del relieve (utils/relieveHybrid.js): no hay un
    // total de MB conocido de antemano (los tiles que hacen falta cambian
    // según hacia dónde mira la cámara), así que el "%" es tiles pedidos vs.
    // resueltos — mismo criterio que usan otros mapas con terreno dinámico.
    // Nota: en modo offline (offlineClaves) esto no aplica — ese camino no
    // pasa por el protocolo híbrido, así que no hay progreso que mostrar.
    const [progresoRelieve, setProgresoRelieve] = useState({ solicitados: 0, resueltos: 0, fallidos: 0, bytes: 0 });
    useEffect(() => onProgresoCarga(setProgresoRelieve), []);
    const porcentajeRelieve = progresoRelieve.solicitados
        ? Math.round((progresoRelieve.resueltos / progresoRelieve.solicitados) * 100)
        : 0;
    const mbRelieve = (progresoRelieve.bytes / 1e6).toFixed(1);

    // Relieve sin conexión: mientras hay red, siempre el maestro estatal
    // (streaming, cubre todo Yucatán). Sin red, el municipio que el usuario
    // marcó como activo en Preferencias → Datos sin conexión (si descargó
    // alguno) — ver components/DescargasRelieveModal.jsx.
    const conectado = useNetworkStatus();
    const [municipioLocalListo, setMunicipioLocalListo] = useState(false);
    useEffect(() => {
        // Las tres reactivaciones en paralelo: registran en el protocolo
        // pmtiles:// (relieveProtocol.js) lo que ya se había descargado en
        // una sesión anterior — el registro en MEMORIA no sobrevive un
        // refresh, aunque el archivo en disco sí. `dosel`/Ciudad 3D usan el
        // MISMO flag de "listo" que relieve: las tres deben resolver antes
        // de que el mapa arme su estilo inicial (buildStyle, MapView.jsx),
        // o esa primera versión del estilo se arma sin saber qué hay
        // disponible localmente.
        Promise.all([
            reactivarDescargasLocales(),
            reactivarVegetacionLocal(),
            reactivarCiudad3DLocal(),
        ]).finally(() => setMunicipioLocalListo(true));
    }, []);
    const offlineClaves = !conectado && municipioLocalListo ? obtenerMunicipiosActivos() : [];
    // Mismo criterio que `offlineClaves` arriba (sin red Y ya se leyó del
    // disco lo que había) pero para dosel/Ciudad 3D — que no se combinan por
    // municipio como el relieve, se usan como "todo el estado" o nada (ver
    // utils/relieveOffline.js::fuenteCapaSegunConexion). Se evalúa UNA vez al
    // montar el mapa (buildStyle, MapView.jsx) — igual que las demás fuentes
    // 'ciudad3d-*', que tampoco se reconstruyen en caliente si la
    // conectividad cambia a media sesión.
    const usarLocalCiudad3D = !conectado && municipioLocalListo;

    // ── Modo "marcar parcela" ───────────────────────────────────────────
    //
    // Es un MODO y no una acción suelta porque se apropia del toque del mapa,
    // que en reposo sirve para leer coordenadas. Mientras está activo, cada
    // toque pone una esquina; los chips de coordenadas se ocultan para que no
    // haya dos lecturas compitiendo por la misma pantalla.
    const [modoDibujo, setModoDibujo] = useState(false);
    const [vertices, setVertices] = useState([]);
    const [dibujoCerrado, setDibujoCerrado] = useState(false);
    // Mover el trazo YA cerrado, entero, sin cambiar su forma — independiente
    // de "Redimensionar" (arriba: ese vuelve a trazar desde cero a propósito,
    // el trazado NO es un editor de nodos). Armado/desarmado con el botón
    // "Mover" de TrazadoPanel.jsx; el arrastre en sí se maneja en el efecto
    // de más abajo, sobre el lienzo del mapa.
    const [moviendoTrazo, setMoviendoTrazo] = useState(false);
    // Girar el trazo YA cerrado, entero, alrededor de su propio centro —
    // mismo espíritu que "Mover" (traslación), pero rotación. Mutuamente
    // excluyente con Mover: no tiene sentido trasladar y girar en el mismo
    // gesto, y las dos comparten la misma pila de deshacer
    // (`registrarEstadoAnteriorTrazo`), que se confundiría con los dos
    // modos armados a la vez.
    const [rotandoTrazo, setRotandoTrazo] = useState(false);
    // La insignia flotante "Moviendo"/"Rotando" (creada más abajo, cerca de
    // donde se usa por primera vez) — declarada aquí arriba, antes de los
    // efectos de "Mover"/"Rotar", para que sus propios `alBajar` puedan
    // leer `marcadorModoRef.current` al vuelo (en el momento del toque, no
    // al montar el efecto) y aceptar un toque en LA INSIGNIA MISMA como
    // otra forma de agarrar el trazo, además de tocar dentro del área.
    // Pedido explícito: "que si los presiono, tanto click como touch,
    // mueva o rote — adicionalmente a presionar el área".
    const marcadorModoRef = useRef(null);
    // El `alBajar` de ESTE MODO (el de "Mover" o el de "Rotar", los dos más
    // abajo), expuesto para que la insignia pueda llamarlo directo cuando
    // el toque cae en ella — su propio `pointerdown` está en el LIENZO del
    // mapa, no en la insignia (un elemento HTML aparte que MapLibre
    // posiciona por su cuenta, sin relación de padre/hijo con el lienzo),
    // así que un toque en la insignia nunca llega ahí por burbujeo. Cada
    // efecto lo puebla mientras está activo y lo limpia al desactivarse.
    const alBajarActivoRef = useRef(null);
    // Girar SOLO la rejilla (el ángulo interior de los mecates), dejando el
    // contorno quieto — distinto de "Rotar" de arriba, que mueve las dos
    // cosas como una sola pieza. Pedido explícito: el contorno puede ya
    // estar perfecto (hasta un rectángulo exacto) y lo que falta ajustar es
    // solo con qué ángulo se reparte por dentro, para que el borde no
    // termine con mecates de sobra por una inclinación de unos grados.
    // Mutuamente excluyente con Mover Y con Rotar, mismo motivo de siempre
    // (comparten `registrarEstadoAnteriorTrazo`).
    const [ajustandoRejilla, setAjustandoRejilla] = useState(false);
    // Verdadero SOLO mientras hay un dedo/puntero abajo arrastrando el trazo
    // (Mover, Rotar o Ajustar rejilla) — no mientras el modo está armado sin
    // arrastrar todavía.
    // Se manda a MapView como `arrastrandoTrazo` para que trazadoCapa3d.js
    // sepa con CERTEZA, sin tener que inferirlo comparando geometría entre
    // llamadas, cuándo ocultar la rejilla (cara) y saltar el rebuild en cada
    // fotograma del arrastre — mismo espíritu que ocultarla durante un
    // pan/zoom de CÁMARA, pero para el arrastre que hacemos nosotros.
    const [arrastrandoTrazo, setArrastrandoTrazo] = useState(false);
    // Giro ACUMULADO de la rejilla de mecates, en radianes — la contraparte
    // de `rotarVertices` (que gira el CONTORNO) para la malla interior:
    // ver utils/rejillaMecates.js::fabricarConversion. Sube por el MISMO
    // delta que el gesto ya aplica a `vertices` en cada fotograma, así que
    // el contorno y la rejilla giran como una sola pieza rígida alrededor
    // del mismo pivote (demostrable: con origen = vertices[0] rotando
    // igual que el resto, la esquina de cualquier celda resulta ser
    // exactamente la rotación de la celda sin girar alrededor del mismo
    // centro del gesto).
    const [anguloRejillaTrazo, setAnguloRejillaTrazo] = useState(0);
    // Mismo motivo que `verticesRef`: el efecto de "Rotar" de más abajo
    // solo depende de [rotandoTrazo, mapaListo], así que un SEGUNDO
    // arrastre (sin rearmar "Rotar" entre uno y otro) necesita leer el
    // ángulo acumulado del primero, no el de cuando se armó el modo.
    const anguloRejillaTrazoRef = useRef(anguloRejillaTrazo);
    useEffect(() => { anguloRejillaTrazoRef.current = anguloRejillaTrazo; }, [anguloRejillaTrazo]);
    // Tamaño elegido en TrazadoPanel.jsx ("Elegir tamaño") para colocar la
    // parcela de un solo toque — {mecates, cols, filas} o `null` (trazado a
    // mano, el de siempre). Se consume en `handleClick`, más abajo.
    const [presetElegido, setPresetElegido] = useState(null);
    // Leído por el gesto de arrastre (ver el efecto de "Mover el trazo"): ese
    // efecto solo depende de [moviendoTrazo, mapaListo], así que necesita un
    // ref para no quedarse con el `vertices` de cuando se armó el modo.
    const verticesRef = useRef(vertices);
    useEffect(() => { verticesRef.current = vertices; }, [vertices]);
    // Deshacer/Rehacer del TRAZADO — pila de snapshots {vertices,
    // dibujoCerrado}, mismo patrón que ya usa el reparto de mecates en
    // NuevaParcelaModal.jsx. Cubre añadir/quitar esquinas, cerrar el trazo,
    // colocar un preset y mover el trazo entero — todo en un mecanismo
    // genérico, así que un rectángulo colocado por preset se deshace
    // ENTERO de un tirón sin necesitar ningún flag aparte: el snapshot de
    // justo antes YA es "vacío y abierto".
    const [pilaDeshacerTrazo, setPilaDeshacerTrazo] = useState([]);
    const [pilaRehacerTrazo, setPilaRehacerTrazo] = useState([]);
    // Se llama UNA vez, justo ANTES de cada mutación real de
    // vertices/dibujoCerrado (nunca después) — ver cada punto de llamada.
    const registrarEstadoAnteriorTrazo = () => {
        setPilaDeshacerTrazo((p) => [...p, { vertices, dibujoCerrado }]);
        setPilaRehacerTrazo([]);
    };
    const deshacerTrazo = () => {
        setPilaDeshacerTrazo((pila) => {
            if (pila.length === 0) return pila;
            const anterior = pila[pila.length - 1];
            setPilaRehacerTrazo((r) => [...r, { vertices, dibujoCerrado }]);
            setVertices(anterior.vertices);
            setDibujoCerrado(anterior.dibujoCerrado);
            return pila.slice(0, -1);
        });
    };
    const rehacerTrazo = () => {
        setPilaRehacerTrazo((pila) => {
            if (pila.length === 0) return pila;
            const siguiente = pila[pila.length - 1];
            setPilaDeshacerTrazo((d) => [...d, { vertices, dibujoCerrado }]);
            setVertices(siguiente.vertices);
            setDibujoCerrado(siguiente.dibujoCerrado);
            return pila.slice(0, -1);
        });
    };
    const [formAbierto, setFormAbierto] = useState(false);
    // Parcela que se está EDITANDO (viene de MecateCard.jsx vía
    // utils/parcelasGuardadas.js::pedirModoEdicion) — `null` en el alta
    // normal. Con esto puesto, `handleGuardarParcela` hace PATCH en vez de
    // POST y el trazo no se pide de nuevo: ya existe (`parcela.vertices`).
    const [parcelaEnEdicion, setParcelaEnEdicion] = useState(null);
    // Puesto solo cuando se entra por "Mover el pozo y la bomba" (menú de
    // tres puntos) — le dice a NuevaParcelaModal que salte directo al paso
    // 4, en esta zona. `null` el resto de las veces (comportamiento normal:
    // Editar entra en el paso de reparto).
    const [pozoAMover, setPozoAMover] = useState(null);

    // La "limpieza de pantalla" del modo dibujo (ocultar capa base/capas/
    // terreno/buscador/dosel, subir zoom+compás y créditos) es SOLO para
    // móvil: en escritorio el panel de trazado es una tarjeta compacta y
    // centrada (TrazadoPanel.css, la media query de 30rem no aplica ahí),
    // nunca compite por espacio con la columna de controles — limpiar la
    // pantalla ahí no resuelve nada real y solo apagaría controles que el
    // usuario sigue viendo con hueco de sobra alrededor.
    const { isMobile } = useBreakpoint();
    const limpiarEnDibujo = modoDibujo && isMobile;

    // Posición real (Y de viewport) del borde superior del panel de trazado
    // — TrazadoPanel.jsx la mide con ResizeObserver, cambia mucho según el
    // estado ("toca las esquinas" vs. cifra+área+pista de cierre). Se manda
    // a MapView (columna de zoom/compás) y se usa aquí mismo (créditos) para
    // que los dos midan contra el mismo dato — ver utils/elevarSobrePanel.js
    // para el porqué de medir en vez de calcular a mano.
    const [topeTrazado, setTopeTrazado] = useState(null);
    const topeParaControles = limpiarEnDibujo ? topeTrazado : null;
    // Borde inferior REAL de la fila de chips de coordenadas (medido por
    // CoordinateChips.jsx con ResizeObserver, no un número fijo) — lo usa
    // `.denue-cargando-chip` más abajo para no montarse encima de esa fila
    // en escritorio, sea cual sea su alto en cada momento (con `readout` es
    // más alta que sin él, y el propio contenido puede envolver distinto
    // según el idioma/tamaño de fuente).
    const [bordeChips, setBordeChips] = useState(null);
    // Borde inferior real de "Marcar parcela" — vive a la DERECHA de los
    // chips, no debajo, así que su alto no lo cubre `bordeChips`. En móvil
    // angosto (icono solo, sin texto) es más chico; en pantallas altas con
    // fuente grande puede ser más alto que la fila de chips. Reportado con
    // captura: "buscando negocios cercanos" se montaba sobre la leyenda de
    // abajo porque en móvil se anclaba al PIE con un desplazamiento fijo
    // (`--map-ctrl-bottom` + alto de un control) en vez de leer lo que de
    // verdad ocupa esa esquina — que es justo lo que aquí se mide.
    const [bordeAccion, setBordeAccion] = useState(null);
    const accionCrearRef = useRef(null);
    useEffect(() => {
        const el = accionCrearRef.current;
        if (!el) { setBordeAccion(null); return undefined; }
        const medir = () => setBordeAccion(el.getBoundingClientRect().bottom);
        medir();
        const ro = new ResizeObserver(medir);
        ro.observe(el);
        window.addEventListener('resize', medir);
        return () => { ro.disconnect(); window.removeEventListener('resize', medir); };
    }, [modoDibujo]);
    const creditosFabRef = useRef(null);
    useEffect(() => {
        elevarSobrePanel(creditosFabRef.current, topeParaControles);
    }, [topeParaControles]);

    // Un anillo que se cruza a sí mismo no encierra una superficie que
    // signifique nada (ver utils/mecates.js): se detecta para poder avisar y
    // bloquear el cierre, en vez de dar por buena una cifra falsa.
    const trazadoInvalido = seCruza(vertices);
    // Excede el tamaño de una parcela. Se pinta en rojo igual que el contorno
    // cruzado: los dos significan "esto no se puede cerrar así".
    const trazadoEnorme = vertices.length >= 3
        && mecatesDe(areaPoligonoM2(vertices)) > MAX_MECATES_PARCELA;

    // "Nueva parcela" desde Mis Parcelas deja una bandera (ver
    // utils/parcelasGuardadas.js) y navega aquí.
    //
    // Se consume en `useIonViewWillEnter` y NO al montar: con IonTabs, esta
    // página se queda montada tras la primera visita, así que un inicializador
    // de estado o un efecto con [] solo correrían la primera vez y de la
    // segunda en adelante el botón no haría nada. `useIonViewWillEnter` es el
    // gancho de Ionic que sí se dispara cada vez que la pestaña pasa a estar
    // activa, incluida la primera.
    useIonViewWillEnter(() => {
        // Las dos banderas se consumen igualmente aunque sea invitado: si no,
        // se quedarían puestas y arrancarían el modo correspondiente al
        // entrar más tarde con una cuenta de verdad, sin que nadie lo hubiera
        // pedido. `consumirModoEdicion()` se revisa primero: son excluyentes
        // (nunca se piden los dos a la vez), pero si algún día lo fueran,
        // editar una parcela concreta gana sobre "empezar una nueva".
        const redibujar = eraRedimensionar();
        const parcela = consumirModoEdicion();
        // El invitado CON sesión también traza y edita: es lo que vino a
        // hacer, y el backend le permite UNA parcela (más allá contesta 409
        // con `necesita_cuenta`). El corte de antes era del invitado viejo,
        // que no tenía sesión y por tanto no tenía de quién colgar nada.
        if (parcela && (!esInvitado || invitadoPuedeDimensionar)) {
            setReadout(null);
            setMarker(null);
            if (redibujar) {
                // REDIMENSIONAR: se entra en blanco para volver a marcar las
                // esquinas. No se precargan los vértices viejos porque no se
                // pueden arrastrar —el trazado es "toca las esquinas", no un
                // editor de nodos—, y dejarlos puestos daría a entender que sí.
                setVertices([]);
                setDibujoCerrado(false);
                setMoviendoTrazo(false);
                setRotandoTrazo(false);
                setAjustandoRejilla(false);
                setAnguloRejillaTrazo(0);
                setPresetElegido(null);
                setPilaDeshacerTrazo([]);
                setPilaRehacerTrazo([]);
                setModoDibujo(true);
                setParcelaEnEdicion(parcela);
                setPozoAMover(null);
                presentToast({
                    message: `Vuelve a marcar las esquinas de ${parcela.nombre}.`,
                    duration: 3400, position: 'top', ...AVISO_DESCARTABLE,
                });
                return;
            }
            // EDITAR: el trazo ya existe — se entra con el polígono puesto y
            // CERRADO de una, sin pasar por "toca el mapa para marcarlo".
            setVertices(parcela.vertices ?? []);
            setDibujoCerrado(true);
            setMoviendoTrazo(false);
            setRotandoTrazo(false);
            setAjustandoRejilla(false);
            setAnguloRejillaTrazo(0);
            setPresetElegido(null);
            setPilaDeshacerTrazo([]);
            setPilaRehacerTrazo([]);
            setModoDibujo(true);
            setParcelaEnEdicion(parcela);
            setPozoAMover(null);
            setFormAbierto(true);
            return;
        }

        // MOVER EL POZO: mismo camino que EDITAR (el trazo ya existe), pero
        // saltando directo al paso 4 en vez del reparto — ver
        // `pedirModoPozo` en utils/parcelasGuardadas.js.
        const pedidoPozo = consumirModoPozo();
        if (pedidoPozo && (!esInvitado || invitadoPuedeDimensionar)) {
            setReadout(null);
            setMarker(null);
            setVertices(pedidoPozo.parcela.vertices ?? []);
            setDibujoCerrado(true);
            setMoviendoTrazo(false);
            setRotandoTrazo(false);
            setAjustandoRejilla(false);
            setAnguloRejillaTrazo(0);
            setPresetElegido(null);
            setPilaDeshacerTrazo([]);
            setPilaRehacerTrazo([]);
            setModoDibujo(true);
            setParcelaEnEdicion(pedidoPozo.parcela);
            setPozoAMover({ numeroZona: pedidoPozo.numeroZona });
            setFormAbierto(true);
            return;
        }

        // Mismo criterio que arriba: sin sesión de invitado no hay dónde
        // guardar el trazo, con ella sí.
        if (!consumirModoDibujo() || (esInvitado && !invitadoPuedeDimensionar)) return;
        setReadout(null);
        setMarker(null);
        setVertices([]);
        setDibujoCerrado(false);
        setMoviendoTrazo(false);
        setRotandoTrazo(false);
        setAjustandoRejilla(false);
        setAnguloRejillaTrazo(0);
        setPresetElegido(null);
        setPilaDeshacerTrazo([]);
        setPilaRehacerTrazo([]);
        setModoDibujo(true);
        setParcelaEnEdicion(null);
        // Si Mis Parcelas pudo resolver dónde está el usuario, se arranca
        // ahí en vez de en la vista del estado entero: marcar las esquinas
        // de una milpa desde el zoom de Yucatán es buscarla primero.
        // `jumpTo` y no `flyTo`: el usuario acaba de cambiar de pantalla, un
        // vuelo aquí no informa de nada.
        const centro = consumirCentroDibujo();
        if (centro && mapaRef.current) {
            mapaRef.current.jumpTo({ center: centro, zoom: 17 });
        }
    });

    const salirDeDibujo = () => {
        setModoDibujo(false);
        setVertices([]);
        setDibujoCerrado(false);
        setMoviendoTrazo(false);
        setRotandoTrazo(false);
        setAjustandoRejilla(false);
        setAnguloRejillaTrazo(0);
        setPresetElegido(null);
        setPilaDeshacerTrazo([]);
        setPilaRehacerTrazo([]);
        setFormAbierto(false);
        setParcelaEnEdicion(null);
    };

    const entrarEnDibujo = () => {
        // Al entrar se limpia el readout: los chips de coordenadas y el panel
        // de trazado ocupan la misma franja inferior.
        setReadout(null);
        setMarker(null);
        setModoDibujo(true);
    };

    // Las zonas 2 en adelante ("Anexar otra infraestructura", paso 4) no
    // viajan en el POST/PATCH de la parcela —`parcela_zona` pide un
    // `parcela_id` que una parcela nueva todavía no tiene—, así que se
    // crean AQUÍ, justo después, ya con el id resuelto. Y de una vez se
    // reparten los mecates entre todas por cercanía ("automático por
    // cercanía", lo pedido): sin este último paso, una parcela con dos
    // pozos guardaría el segundo pozo pero ningún mecate sabría que es
    // suyo hasta que alguien entrara a repartirlos a mano.
    //
    // NO propaga: cuando esto se llama, la parcela YA está guardada. Que
    // falle una zona extra no puede convertirse en "no se pudo guardar la
    // parcela" —el aviso que sale del `catch` de abajo— porque es mentira y
    // deja al usuario reintentando un alta que ya existe. Devuelve si todo
    // cuajó, para poder decir la verdad más pequeña ("la parcela sí, las
    // zonas extra no") en su propio aviso.
    const _crearZonasExtra = async (parcelaId, zonasExtra) => {
        if (!zonasExtra?.length) return true;
        try {
            for (const z of zonasExtra) {
                const creada = await crearZona(parcelaId, z.puntoEquipo);
                const numeroReal = creada.zonas?.at(-1)?.numero;
                if (numeroReal && (z.orientacion != null || z.redConduccion != null)) {
                    await actualizarZona(parcelaId, numeroReal, {
                        orientacion: z.orientacion, redConduccion: z.redConduccion,
                    });
                }
            }
        } catch {
            return false;
        }
        try {
            await reasignarZonas(parcelaId);
        } catch {
            // El reparto automático es una comodidad, no un requisito: las
            // zonas y sus pozos ya quedaron guardados aunque esto falle.
            // Se puede repartir a mano después.
        }
        return true;
    };

    // El aviso de "la parcela sí, sus zonas extra no". Aparte del `catch`
    // general a propósito: ese dice que no se guardó nada y mantiene el
    // modal abierto para reintentar; esto es lo contrario, el alta está
    // hecha y lo único pendiente es volver a marcar los otros pozos.
    const _avisarZonasExtraFallidas = () => {
        presentToast({
            message: 'La parcela se guardó, pero no se pudieron anexar los '
                + 'otros pozos. Ábrela y vuelve a marcarlos.',
            duration: 5000, position: 'top', color: 'warning', ...AVISO_DESCARTABLE,
        });
    };

    const handleGuardarParcela = async (datos) => {
        // Editando: mismo trazo, mismo id — PATCH sobre la parcela existente.
        // Nueva: POST crea una fila. `geometry` viaja igual en los dos casos
        // (NuevaParcelaModal no distingue) y el PATCH ahora SÍ la aplica: el
        // trazo ya se puede cambiar. Editar manda el mismo polígono que ya
        // tenía, así que no cambia nada; redimensionar manda uno nuevo y el
        // backend poda los mecates que quedan fuera —ver `actualizar_parcela`
        // en backend/app/gis/routes.py para por qué el reparto no se puede
        // conservar por clave.
        const editando = Boolean(parcelaEnEdicion);
        try {
            if (editando) {
                const idNumerico = Number(parcelaEnEdicion.id.split('-')[1]);
                const res = await actualizarParcelaTrazada(idNumerico, datos);
                const zonasOk = await _crearZonasExtra(idNumerico, datos.zonas_extra);
                // Redimensionar tiene un costo que no se ve: los mecates que
                // caen fuera del trazo nuevo se pierden, y el
                // dimensionamiento guardado deja de valer porque se calculó
                // sobre otra superficie. Se dice; descubrirlo mirando sería
                // peor que la molestia del aviso.
                if (res?.trazo_cambio) {
                    const perdidos = res.mecates_perdidos ?? 0;
                    presentToast({
                        message: perdidos > 0
                            ? `Trazo actualizado. ${perdidos} mecate${perdidos === 1 ? '' : 's'} `
                              + 'quedaron fuera y hay que volver a calcular.'
                            : 'Trazo actualizado. Hay que volver a calcular.',
                        duration: 4200, position: 'top', color: 'warning', ...AVISO_DESCARTABLE,
                    });
                }
                if (!zonasOk) _avisarZonasExtraFallidas();
                salirDeDibujo();
                // Con su botón, igual que al crear. Cambiar el trazo obliga a
                // volver a dimensionar —la propuesta anterior deja de valer,
                // y el aviso de arriba lo dice—, así que el paso siguiente es
                // el mismo y no tiene sentido que aquí haya que buscarlo a
                // mano.
                const idEditada = String(parcelaEnEdicion?.id ?? '').split('-').pop();
                presentToast({
                    message: `${datos.nombre} actualizada`,
                    duration: idEditada ? 6000 : 2600,
                    position: 'top',
                    color: 'success',
                    ...AVISO_DESCARTABLE,
                    buttons: [
                        ...(idEditada ? [{
                            text: 'Calcular',
                            role: 'info',
                            handler: () => {
                                pedirAbrirDetalle(idEditada);
                                router.push('/Parcelas', 'forward');
                            },
                        }] : []),
                        ...(AVISO_DESCARTABLE.buttons ?? []),
                    ],
                });
            } else {
                const creada = await guardarParcelaTrazada(datos);
                // Las zonas extra ANTES de `salirDeDibujo()`: esa función
                // vacía `vertices` y cierra el modal, así que hacerlas
                // después dejaba el trazo borrado mientras todavía podía
                // fallar algo — y un segundo toque a Guardar mandaba un
                // polígono vacío ("GeoJSON inválido").
                const idCreada = creada?.parcela?.id ?? creada?.id ?? null;
                const zonasOk = idCreada
                    ? await _crearZonasExtra(idCreada, datos.zonas_extra) : true;
                salirDeDibujo();
                if (!zonasOk) _avisarZonasExtraFallidas();
                // ── Y AHORA, ¿qué? ───────────────────────────────────────
                //
                // Marcar la parcela es la mitad del trabajo: sirve para
                // dimensionarla, que es a lo que se viene. El aviso decía
                // "guardada en Mis Parcelas" y ahí terminaba, dejando al
                // usuario que encontrara solo el camino — ir a otra
                // pestaña, buscar su parcela entre las demás y abrirla.
                //
                // Con el botón, el paso siguiente está donde acaba el
                // anterior. Dura más porque hay algo que decidir, no solo
                // que leer, y se puede ignorar: quien quiera marcar tres
                // parcelas seguidas sigue donde está.
                presentToast({
                    message: `${datos.nombre} guardada en Mis Parcelas`,
                    duration: idCreada ? 6000 : 2600,
                    position: 'top',
                    color: 'success',
                    // Este trae acción propia, así que el "Cerrar" se añade
                    // a SU lista en vez de esparcir `AVISO_DESCARTABLE`,
                    // que sobrescribiría `buttons` y se llevaría por
                    // delante el botón de Dimensionar.
                    swipeGesture: 'vertical',
                    buttons: [
                        ...(idCreada
                            ? [{
                                text: 'Calcular',
                                role: 'info',
                                handler: () => {
                                    pedirAbrirDetalle(idCreada);
                                    router.push('/Parcelas', 'forward');
                                },
                            }]
                            : []),
                        { text: 'Cerrar', role: 'cancel' },
                    ],
                });
            }
            // Le dice a NuevaParcelaModal.jsx que este guardado sí cuajó —
            // lo usa para no preguntar "¿Descartar esta parcela?" cuando
            // `salirDeDibujo()` (arriba) cierra el modal a continuación.
            return true;
        } catch (err) {
            // No se sale del modo dibujo: el usuario sigue viendo su
            // trazado y el formulario, y puede reintentar sin perder nada.
            presentToast({
                message: err?.data?.error || 'No se pudo guardar la parcela. Intenta de nuevo.',
                duration: 3200,
                position: 'top',
                color: 'danger',
                ...AVISO_DESCARTABLE,
            });
            return false;
        }
    };

    const toqueIdRef = useRef(0);
    const lugarAbortRef = useRef(null);
    // Instancia real de MapLibre, para poder volar la cámara al elegir un
    // resultado del buscador (ver handleSeleccionarLugar). Un ref y no
    // estado: cambia sin que nada deba re-renderizar por ello.
    const mapaRef = useRef(null);
    // Se lee UNA vez, al montar: es el encuadre de ARRANQUE. Leerlo en cada
    // render haría que el mapa saltara a lo guardado mientras lo mueves, que es
    // justo lo contrario de recordar dónde estabas.
    //
    // `useState` con inicializador perezoso y no un `useRef`: leer un ref
    // durante el render está prohibido (react-hooks/refs), y aquí el valor se
    // usa en el JSX. Nunca se actualiza, así que no hace falta el setter.
    const [vistaGuardada] = useState(leerVista);

    // ── La pregunta de ubicación, una sola vez ──────────────────────────────
    //
    // Solo si NO hay encuadre guardado: si ya estuviste aquí, el mapa abre
    // donde lo dejaste y preguntar dónde estás no aporta nada.
    //
    // La respuesta se guarda para no volver a interrumpir. Es lo contrario del
    // aviso de las otras pantallas, que sí reaparece a la semana: aquel es una
    // tarjeta que se ignora sin coste, y este tapa la pantalla.
    // Adónde hay que volar en cuanto el mapa esté listo. Hace falta porque el
    // modal sale al MONTAR la pantalla, antes de que MapLibre haya terminado de
    // construirse: si respondes rápido —y se responde rápido, es un botón—
    // `mapaRef.current` todavía es null y el vuelo se perdía en silencio.
    // Medido: el municipio se guardaba bien y el mapa se quedaba en Yucatán.
    const centroPendienteRef = useRef(null);

    // ── Releer dónde estamos, sin preguntar ────────────────────────────────
    //
    // Dos casos, y los dos acaban aquí:
    //
    //   · vienes de conceder la ubicación en otra pantalla (hay intención
    //     pendiente): el respaldo ya centró el mapa para no hacerte esperar,
    //     y esto lo corrige con la posición de AHORA — que puede no ser la de
    //     cuando la concediste;
    //   · no hay nada guardado —navegador limpio, modo privado, otro
    //     dispositivo— pero el permiso sigue dado. El permiso NO vive en
    //     `localStorage`: lo guarda el navegador o el sistema, así que sigue
    //     ahí cuando todo lo demás se ha ido. Sin esto, borrar los datos del
    //     sitio te devolvía a abrir sobre el municipio o sobre Yucatán entero
    //     aunque llevaras meses con la ubicación concedida.
    //
    // En los dos, el ciclo se recompone solo: se lee la posición y se vuelve
    // a dejar la nota. Y nunca interrumpe — `ubicacionSiYaHayPermiso` no
    // dispara el diálogo del sistema: o el permiso estaba dado y se usa, o no
    // y no pasa nada.
    //
    // Solo con la vista SIN guardar: si ya estuviste aquí, el mapa abre donde
    // lo dejaste y moverte de sitio sería quitarte lo que estabas mirando.
    const releerHechoRef = useRef(false);
    useEffect(() => {
        if (releerHechoRef.current) return;
        if (vistaGuardada && !irAMiUbicacion) return;
        releerHechoRef.current = true;

        let vivo = true;
        ubicacionSiYaHayPermiso().then((punto) => {
            if (!vivo || !punto) return;
            const map = mapaRef.current;
            if (map) map.flyTo({ center: punto, zoom: 16, duration: 900 });
            // Y si el mapa todavía no está listo, se deja anotado: el
            // manejador de `onReady` lo consume (mismo camino que el modal).
            else centroPendienteRef.current = punto;
        });
        return () => { vivo = false; };
    }, [vistaGuardada, irAMiUbicacion]);

    // Función normal y no `useCallback`: no necesita identidad estable —el
    // modal que la recibe no está memoizado— y envolverla hacía que el
    // analizador considerara `mapaRef` capturado por un hook, con lo que
    // `handleReady` pasaba a estar «modificando un valor pasado a un hook».
    // Ídem, pero en ESTADO — hace falta para poder pasarla como prop a
    // NuevaParcelaModal/PintorMecates.jsx: leer `mapaRef.current` dentro del
    // JSX no dispara ningún re-render cuando el mapa queda listo (el mismo
    // motivo que ya documentaba PintorMecates.jsx para su propio `mapa` de
    // estado, antes de este cambio). Los dos se escriben juntos en
    // `handleReady`, nunca por separado.
    const [mapaListo, setMapaListo] = useState(null);

    // ── Espejo real para PintorMecates.jsx (paso "Qué siembras") ───────────
    // Antes ese paso montaba su PROPIO <MapView> — terreno, dosel, árboles
    // 3D, edificios, todo desde cero — mientras ESTE mapa seguía vivo debajo
    // del modal (es un overlay, no un cambio de ruta). Dos motores de mapa a
    // la vez, reportado explícito como "mega lento". Ahora el pintor pide
    // prestado ESTE mapa (ver el prop `portalDestino` en MapView.jsx): cero
    // terreno/árboles/edificios recalculados, es literalmente la misma
    // sesión de MapLibre.
    //
    // `destinoPintor`: el nodo DOM (el recuadro del modal) donde debe
    // aparecer el lienzo mientras el pintor está activo; null = el lienzo
    // vive en su lugar normal de página completa.
    const [destinoPintor, setDestinoPintor] = useState(null);
    // Lo que hay que devolver EXACTO al terminar — se captura UNA vez, al
    // entrar (no en cada remuestreo): cámara y capa base de antes de que el
    // pintor tomara el mapa prestado. Un ref porque no dispara render por sí
    // solo — solo se lee al salir.
    const estadoAntesDePintorRef = useRef(null);
    // Lo que antes eran props DIRECTAS de PintorMecates.jsx a su propio
    // <MapView> (celdasPintadas/rejilla/celdaResaltada/edificiosTenues) —
    // ahora, como solo hay UN <MapView> real (este), el pintor las REPORTA
    // con `onCapasCambian` y aquí se guarda el último valor recibido, para
    // pasárselo a la capa mientras `destinoPintor` esté activo.
    const [capasPintor, setCapasPintor] = useState(null);

    const handlePintorMontado = (nodo) => {
        const map = mapaRef.current;
        if (map) {
            estadoAntesDePintorRef.current = {
                center: map.getCenter(),
                zoom: map.getZoom(),
                bearing: map.getBearing(),
                pitch: map.getPitch(),
                baseLayer,
            };
        }
        setDestinoPintor(nodo);
    };

    const handlePintorDesmontado = () => {
        setDestinoPintor(null);
        const previo = estadoAntesDePintorRef.current;
        const map = mapaRef.current;
        if (previo && map) {
            // `jumpTo`, no `flyTo`: el usuario no movió la cámara, así que
            // no hay ningún "viaje" que animar de vuelta — una animación
            // aquí solo confundiría (¿por qué se mueve el mapa solo?).
            //
            // Reportado con traza completa: si el contexto WebGL se
            // perdió mientras el pintor tenía el lienzo prestado (p. ej.
            // dentro de CuadriculaPozo.jsx, el paso de marcar el pozo),
            // `jumpTo` proyecta contra un estilo que ya no existe y
            // revienta — tumbando TODO el asistente, no solo el mapa.
            // `setBaseLayer` sigue corriendo igual: es estado de React,
            // no toca el mapa, y no hay motivo para perder esa
            // restauración solo porque la cámara no se pudo mover.
            if (mapaVivo(map)) {
                map.jumpTo({
                    center: previo.center, zoom: previo.zoom,
                    bearing: previo.bearing, pitch: previo.pitch,
                });
            }
            setBaseLayer(previo.baseLayer);
        }
        estadoAntesDePintorRef.current = null;
        // El reparto pintado deja de tener sentido en el mapa normal — sin
        // esto, la última celda señalada o el resaltado del pintor se
        // quedarían pegados en la vista principal tras salir.
        setCapasPintor(null);
    };

    const handleReady = (map) => {
        mapaRef.current = map;
        setMapaListo(map);

        // Recordar el encuadre para la próxima vez que se entre al mapa. En
        // 'moveend' —cuando el gesto TERMINÓ— y no en 'move': durante un
        // arrastre eso serían decenas de escrituras a sessionStorage por
        // segundo, y solo interesa dónde se quedó.
        map.on('moveend', () => guardarVista(map));

        // El salto pendiente va DESPUÉS de enganchar 'moveend', no antes: si se
        // concedió la ubicación mientras el mapa se construía, este salto es el
        // único movimiento que va a haber, y con el escucha aún sin poner su
        // evento se perdía — el mapa quedaba en el sitio correcto pero no lo
        // recordaba para la próxima visita.
        //
        // `jumpTo` y no `flyTo`: el mapa acaba de aparecer, no hay recorrido que
        // enseñar porque no se venía de ningún sitio.
        if (centroPendienteRef.current) {
            map.jumpTo({ center: centroPendienteRef.current, zoom: 14 });
            centroPendienteRef.current = null;
        }
        // Antes esto esperaba a que `queryTerrainElevation` respondiera
        // (el DEM cargado, el mesh 3D activo) antes de dejar interactuar con
        // el mapa — toda una máquina de reintentos con techo de 30 s. El
        // relieve 3D real está desactivado en todas partes ahora (pedido
        // explícito): no hay ningún mesh que esperar, así que no hay nada
        // que bloquee el mapa. La elevación del readout se resuelve aparte,
        // de forma asíncrona y sin bloquear nada — ver `elevacionEnPunto`
        // en utils/relieveHybrid.js y `handleClick` más abajo.
        setTerrainReady(true);
    };

    const handleClick = (e, map) => {
        if (!terrainReady) return; // aún cargando terreno
        const { lng, lat } = e.lngLat;

        // La elevación YA NO se pregunta aquí, síncrona, contra el mesh 3D
        // (`map.queryTerrainElevation()` — el relieve 3D real está
        // desactivado en todas partes, así que siempre habría devuelto
        // null). `clasificarPunto` recibe `null` y usa su camino principal
        // (consultar los polígonos de agua/manglar/océano, ver
        // utils/aguaEnMapa.js) — la elevación ahí era solo un RESPALDO
        // para cuando esos polígonos todavía no habían cargado. El número
        // real para el readout se pide aparte, asíncrono, más abajo (ver
        // `elevacionEnPunto`).
        const elevation = null;

        // Dos validaciones DISTINTAS, cada una con su aviso (icono + texto
        // simple, ver AVISOS arriba — nada de jerga técnica para el usuario).
        // El ORDEN importa: primero el polígono (frontera oficial de INEGI,
        // trazada con precisión), después la elevación. Al revés, cualquier
        // punto fuera del estado con elevación <= 0 (mar real, o el borde del
        // recorte del DEM, que fuera de la cobertura real del CEM queda en 0m
        // por diseño — ver backend/scripts/inegi_cem.py) se leía como "es
        // agua" en vez de "fuera de Yucatán", aunque el punto ni siquiera
        // esté en territorio del estado.
        // 1) Fuera del estado: el polígono traza la frontera/costa con precisión.
        if (!pointInFeature(lng, lat, yucatanFrontera)) {
            setMarker(null);
            setAviso('fueraDeYucatan');
            if (!modoDibujo) setReadout(null);
            return;
        }

        // 2) Agua o humedal DENTRO del estado — ya sabemos que el punto cae en
        // Yucatán.
        //
        // Se pregunta a los POLÍGONOS (océano, agua de OSM, humedal de
        // WorldCover), no a la elevación. El porqué completo está en
        // utils/aguaEnMapa.js; en corto: el DEM rellena con 0 lo que no midió,
        // así que `elevación <= 0` no distinguía "nivel del mar" de "sin
        // dato" — y con el mapa alejado, donde no hay teselas de relieve,
        // TODO el estado se leía como agua.
        //
        // Cada tipo tiene su aviso: un manglar no es "agua" para quien lo
        // está mirando en la foto, y llamarlo por su nombre convierte el
        // bloqueo en información sobre el terreno.
        // `e.point` es el píxel real que se tocó; ver la nota en aguaEnMapa.js
        // sobre por qué con el mapa inclinado no vale reproyectar la coordenada.
        const { tipo } = clasificarPunto(map, e.lngLat, elevation, e.point);
        if (impideMarcar(tipo)) {
            setMarker(null);
            setAviso(tipo === 'manglar' ? 'manglar'
                : tipo === 'cienaga' ? 'cienaga'
                    : 'agua');
            // En modo dibujo NO se borra el readout: no hay ninguno, y ponerlo
            // a null dispararía un render de más por cada esquina rechazada.
            if (!modoDibujo) setReadout(null);
            return;
        }

        // ── Modo dibujo: el toque pone una esquina ──────────────────────────
        //
        // Va DESPUÉS de las dos validaciones a propósito: una esquina fuera del
        // estado o en agua es tan inválida como un punto de lectura, y el
        // usuario recibe exactamente el mismo aviso que ya conoce. Si se
        // comprobara antes, se podrían trazar parcelas en el mar.
        if (modoDibujo) {
            // Con el polígono ya cerrado, tocar el mapa no añade nada: para
            // cambiarlo hay que deshacer. Sin esta guarda, un toque suelto tras
            // cerrar reabría el contorno y el área saltaba sin explicación.
            if (dibujoCerrado) return;

            // ── Colocar la parcela de un toque, por tamaño elegido ──────────
            //
            // Con un preset armado ("Elegir tamaño" en TrazadoPanel.jsx), el
            // toque deja de poner UNA esquina y en su lugar coloca el
            // rectángulo COMPLETO, centrado en el punto tocado — sin pasar
            // por "toca la primera esquina para cerrar".
            if (presetElegido) {
                const { cols, filas } = presetElegido;
                const candidato = rectanguloDesdeCentro(
                    [lng, lat], cols * MECATE_LADO_M, filas * MECATE_LADO_M,
                );
                if (!verticesValidos(map, candidato)) {
                    avisarPorQueInvalido(map, candidato);
                    return;
                }
                registrarEstadoAnteriorTrazo();
                setVertices(candidato);
                setDibujoCerrado(true);
                setPresetElegido(null);
                return;
            }

            // Cerrar tocando la PRIMERA esquina, que es como se cierra un
            // trazo a mano: se vuelve al punto de partida. El botón "Cerrar"
            // sigue estando para quien no acierte a darle al vértice.
            //
            // La distancia se mide en PÍXELES de pantalla y no en grados: con
            // la cámara inclinada, un mismo margen en grados es una diana
            // enorme cerca del horizonte y minúscula al pie. `map.project`
            // devuelve justo dónde se está pintando el vértice.
            // Tampoco se cierra tocando el primer vértice si el área se pasó
            // del tope: si no, ese camino se saltaba la validación del panel.
            if (vertices.length >= 3 && !trazadoEnorme && !trazadoInvalido) {
                const primero = map.project(vertices[0]);
                const aqui = map.project([lng, lat]);
                const dx = primero.x - aqui.x;
                const dy = primero.y - aqui.y;
                // 18 px: algo más que el radio pintado del vértice (6 px + 3 de
                // borde), para que se pueda acertar con el dedo sin tener que
                // afinar, pero sin tragarse toques que iban a una esquina nueva
                // cercana.
                if (Math.hypot(dx, dy) <= 18) {
                    registrarEstadoAnteriorTrazo();
                    setDibujoCerrado(true);
                    return;
                }
            }

            registrarEstadoAnteriorTrazo();
            setVertices((v) => [...v, [lng, lat]]);
            return;
        }

        setReadout({ x: lng, y: lat, elev: undefined, dosel: undefined, lugar: undefined, raster: undefined });
        setMarker([lng, lat]);

        // Altura de dosel: consulta aparte (lee el pixel del PMTiles, ver
        // utils/dosel.js), no bloquea el resto del readout. `toqueIdRef`
        // evita que un toque viejo (más lento) pise el readout de uno nuevo.
        //
        // Con la capa APAGADA (el usuario la quitó con el botón, o cayó —
        // `doselCaido`) ni se consulta: antes se pedía igual y el chip
        // mostraba un dato real (o "Sin dato"/"Sin vegetación") como si la
        // capa estuviera prendida y de verdad se hubiera mirado ese punto
        // — engañoso, porque no se miró nada. `false` (ni número, ni
        // `null`, ni `undefined`) es la señal de "no se consultó porque la
        // capa no está activa", y el chip la distingue de las demás (ver
        // ChipDosel en CoordinateChips.jsx). Reportado tal cual.
        const idToque = ++toqueIdRef.current;

        // Elevación real: consulta aparte, asíncrona (utils/relieveHybrid.js
        // — decodifica el tile DEM a mano, sin pasar por el mesh 3D que
        // ahora está siempre apagado). Mismo patrón que dosel/lugar debajo:
        // no bloquea el resto del readout, y `toqueIdRef` descarta la
        // respuesta si el usuario ya tocó otro punto mientras tanto.
        elevacionEnPunto(lng, lat).then((elev) => {
            if (toqueIdRef.current !== idToque) return;
            setReadout((r) => (r ? { ...r, elev } : r));
        });

        if (mostrarDosel && !doselCaido) {
            alturaDoselEn(lng, lat).then((dosel) => {
                if (toqueIdRef.current !== idToque) return;
                setReadout((r) => (r ? { ...r, dosel } : r));
            });
        } else {
            setReadout((r) => (r ? { ...r, dosel: false } : r));
        }

        // Capa de datos GIS (aptitud/irradiación/precipitación/ET0/
        // evaporación/nivel freático): un chip MÁS, contextual a la variable
        // que se esté viendo — mismo patrón que dosel arriba. Solo si la
        // capa está activa; `false` (ni número, ni `null`) es la misma señal
        // de "no se consultó" que ya usa el chip de dosel.
        const rasterCapa = obtenerRasterCapa();
        if (rasterCapa.activo) {
            obtenerCapaRaster(rasterCapa.dimension).then((capa) => {
                if (toqueIdRef.current !== idToque) return;
                const valor = capa?.grid ? muestraGrilla(capa.grid, lng, lat) : null;
                setReadout((r) => (r ? {
                    ...r,
                    raster: { valor, dim: dimensionPorId(rasterCapa.dimension) },
                } : r));
            });
        } else {
            setReadout((r) => (r ? { ...r, raster: false } : r));
        }

        // Nombre del poblado más cercano (utils/lugarCercano.js, Nominatim).
        // Aparte de la elevación/dosel: cancela la petición anterior si el
        // usuario toca varias veces rápido — Nominatim es un servicio
        // público compartido, no vale la pena dejarle peticiones viejas en
        // vuelo que ya nadie va a leer.
        lugarAbortRef.current?.abort();
        const controlador = new AbortController();
        lugarAbortRef.current = controlador;
        lugarCercano(lng, lat, controlador.signal)
            .then((lugar) => {
                if (toqueIdRef.current !== idToque) return;
                setReadout((r) => (r ? { ...r, lugar } : r));
            })
            .catch(() => {}); // abortado o sin red: el chip se queda en "Buscando…" hasta el siguiente toque, no es grave
    };

    // ── Mover el trazo entero (traslación rígida) ───────────────────────────
    //
    // Misma validación que ya usa `handleClick` para UNA esquina suelta
    // (arriba: `pointInFeature` contra la frontera de Yucatán, después
    // `clasificarPunto`/`impideMarcar` contra agua/manglar/ciénaga) — aquí se
    // exige que TODOS los vértices trasladados la pasen, no solo uno. Los
    // LADOS entre vértices no se comprueban, igual que hoy tampoco se
    // comprueba el lado recién trazado al ir poniendo esquinas una a una: no
    // es una limitación nueva de "mover", es la misma que ya tiene el trazado.
    // `completo = false` se salta SOLO la parte cara: `clasificarPunto`
    // pregunta a MapLibre con `queryRenderedFeatures` (utils/aguaEnMapa.js),
    // que camina el índice de rasgos renderizados y no es barato —documentado
    // como tal en la propia librería—, y aquí se llamaba UNA VEZ POR VÉRTICE
    // EN CADA FOTOGRAMA del arrastre de "Mover"/"Rotar el trazo". Con una
    // parcela de una docena de esquinas eso es más de una decena de
    // consultas nativas por cuadro, 60 veces por segundo, y competía por el
    // mismo hilo principal que ya está pintando el arrastre — el "delay" que
    // se reportó sobrevivía al cambio a `useLayoutEffect` (MapView.jsx)
    // precisamente porque el cuello de botella no estaba ahí, estaba aquí.
    //
    // La frontera de Yucatán (`pointInFeature`) se queda SIEMPRE, en todos
    // los fotogramas: es una comprobación en JS puro sobre coordenadas ya en
    // memoria, no una consulta al mapa, y es justo la que da el freno duro
    // más visible (el borde del estado). Quien llama decide con qué
    // frecuencia pedir la parte cara — ver `K_VALIDACION_COMPLETA` más abajo.
    const verticesValidos = (map, verts, { completo = true } = {}) => verts.every(([lng, lat]) => {
        if (!pointInFeature(lng, lat, yucatanFrontera)) return false;
        if (!completo) return true;
        // `null`, no una consulta al mesh 3D: el relieve 3D real está
        // desactivado en todas partes, así que esa consulta siempre volvía
        // null de todos modos — `clasificarPunto` ya sabe resolver esto
        // solo con los polígonos (ver la nota junto a `handleClick`).
        const punto = map.project([lng, lat]);
        const { tipo } = clasificarPunto(map, { lng, lat }, null, punto);
        return !impideMarcar(tipo);
    });

    // Cada cuántos fotogramas se repite la consulta cara (agua/manglar/
    // ciénaga) durante un arrastre en curso. 1 de cada 3 a 60 fps son
    // ~20 consultas/seg en vez de 60 — de sobra para que un dedo real no
    // pueda cruzar de tierra firme a la laguna sin que se note dentro de los
    // ~50 ms que tarda en volver a tocar. Dos cosas cierran el hueco que este
    // ahorro abre: (1) un rechazo completo BLOQUEA los cuadros baratos
    // siguientes, para que no vuelvan a sacar el trazo a un sitio que ya se
    // rechazó (ver `paso()` en "Mover"); (2) al SOLTAR se comprueba completo
    // el sitio donde quedó (ver `alSoltar`), porque soltar en uno de los 2 de
    // cada 3 cuadros baratos dejaba committed una posición nunca comprobada
    // del todo. La frontera de Yucatán no espera:
    // sigue frenando en el 100% de los fotogramas porque es la parte barata.
    const K_VALIDACION_COMPLETA = 3;

    // Mismo aviso que ya conoce el usuario de una esquina rechazada — pero
    // evaluado sobre el PRIMER vértice que de verdad falla, no sobre el
    // punto del cursor/toque: con varios vértices en juego (mover el trazo,
    // colocar un preset) el que rompe la validación no siempre es el que se
    // está tocando.
    const avisarPorQueInvalido = (map, verts) => {
        const invalido = verts.find(([lng, lat]) => {
            if (!pointInFeature(lng, lat, yucatanFrontera)) return true;
            const punto = map.project([lng, lat]);
            return impideMarcar(clasificarPunto(map, { lng, lat }, null, punto).tipo);
        });
        if (!invalido) return; // no debería pasar: solo se llama tras `!verticesValidos`
        const [lng, lat] = invalido;
        if (!pointInFeature(lng, lat, yucatanFrontera)) { setAviso('fueraDeYucatan'); return; }
        const punto = map.project([lng, lat]);
        const { tipo } = clasificarPunto(map, { lng, lat }, null, punto);
        setAviso(tipo === 'manglar' ? 'manglar' : tipo === 'cienaga' ? 'cienaga' : 'agua');
    };

    // Gesto de arrastre sobre el lienzo, SOLO mientras "Mover" está armado
    // (`moviendoTrazo`) — el efecto se monta y desmonta con el modo, así que
    // el resto del tiempo no interfiere para nada con el mapa normal.
    //
    // Lee `vertices` desde un ref y no del closure: el efecto solo depende de
    // `[moviendoTrazo, mapaListo]` (no se remonta con cada arrastre), así que
    // sin el ref un SEGUNDO arrastre —sin volver a tocar "Mover" entre uno y
    // otro— partiría del `vertices` de cuando se armó el modo, no de dónde
    // quedó el trazo tras el primero.
    //
    // El trabajo de verdad —validar, aplicar, auto-panear cerca del borde—
    // corre en un bucle de `requestAnimationFrame`, no solo dentro de
    // `pointermove`: si el dedo se queda quieto pegado al borde de la
    // pantalla no llegan más eventos de movimiento, así que el auto-paneo
    // tiene que seguir sin depender de ellos.
    useEffect(() => {
        if (!moviendoTrazo || !mapaListo) return undefined;
        const mapa = mapaListo;
        const lienzo = mapa.getCanvas();
        // Apaga el paneo NATIVO de MapLibre mientras dura el modo: es lo que
        // corrige que en móvil el mapa se moviera A LA VEZ que la parcela
        // (mismo fallo, y misma corrección, que el clic derecho de
        // PintorMecates.jsx — `preventDefault` en `pointerdown` no basta
        // para suprimir el paneo táctil nativo, hay que apagar el handler).
        // `dragRotate`/`touchZoomRotate` se dejan encendidos: pellizcar para
        // acercar sigue funcionando. Mientras dure el modo, la única forma
        // de ver más mapa es el auto-paneo de borde de aquí abajo.
        mapa.dragPan.disable();

        let gesto = null; // { pointerId, lngInicio, latInicio, verticesBase, clientX, clientY, frame }
        let rafId = null;
        const BORDE_PX = 32; // qué tan cerca del borde dispara el auto-paneo
        const VELOCIDAD_PX = 10; // paneo por cuadro pegado al borde

        const paso = () => {
            if (!gesto) { rafId = null; return; }
            const rect = lienzo.getBoundingClientRect();
            let dx = 0, dy = 0;
            if (gesto.clientX - rect.left < BORDE_PX) dx = -VELOCIDAD_PX;
            else if (rect.right - gesto.clientX < BORDE_PX) dx = VELOCIDAD_PX;
            if (gesto.clientY - rect.top < BORDE_PX) dy = -VELOCIDAD_PX;
            else if (rect.bottom - gesto.clientY < BORDE_PX) dy = VELOCIDAD_PX;
            if (dx || dy) mapa.panBy([dx, dy], { duration: 0 });

            // Se recalcula con el punto ACTUAL, no el del último
            // `pointermove`: el auto-paneo cambia qué lng/lat hay bajo el
            // mismo píxel aunque el dedo no se haya movido ni un pixel.
            const { lng, lat } = mapa.unproject([gesto.clientX - rect.left, gesto.clientY - rect.top]);
            // Delta SIEMPRE respecto al punto de inicio del gesto (no
            // incremental entre cuadros): así una incursión inválida
            // momentánea no desplaza el ancla, y el trazo puede "volver" sin
            // acumular error si el usuario corrige el arrastre. Panear la
            // cámara tampoco lo rompe: el punto geográfico ancla no se
            // mueve, solo cambia a qué lng/lat corresponde el mismo píxel.
            const dLng = lng - gesto.lngInicio;
            const dLat = lat - gesto.latInicio;
            const candidato = gesto.verticesBase.map(([vLng, vLat]) => [vLng + dLng, vLat + dLat]);
            // Agua/manglar/ciénaga solo 1 de cada `K_VALIDACION_COMPLETA`
            // fotogramas — ver el porqué junto a `verticesValidos`. La
            // frontera de Yucatán sigue corriendo en el 100%.
            const completo = gesto.frame % K_VALIDACION_COMPLETA === 0;
            gesto.frame += 1;
            // ── El rechazo es PEGAJOSO ──────────────────────────────────
            //
            // Sin esto, con el dedo parado sobre el agua el trazo hacía
            // esto 60 veces por segundo: el cuadro completo lo rechaza y
            // lo devuelve a tierra, los dos cuadros baratos siguientes
            // solo miran la frontera del estado —que el agua de la costa
            // sí pasa— y lo vuelven a sacar. Tierra, agua, agua, tierra,
            // agua, agua... Es el "empieza a parpadear" reportado, y
            // también el "se sigue pudiendo sacar": 2 de cada 3 cuadros
            // el trazo estaba de verdad en el mar.
            //
            // Una vez que una consulta COMPLETA dice que no, solo otra
            // consulta COMPLETA puede volver a decir que sí. Los cuadros
            // baratos de en medio no tocan nada: el trazo se queda quieto
            // donde estaba. El bloqueo dura como mucho
            // `K_VALIDACION_COMPLETA` cuadros (~50 ms), así que en cuanto
            // el dedo vuelve a tierra el trazo lo sigue sin retraso que se
            // note.
            if (completo || !gesto.bloqueado) {
                if (verticesValidos(mapa, candidato, { completo })) {
                    gesto.bloqueado = false;
                    setVertices(candidato);
                    // Qué posición está PUESTA ahora mismo. La necesita el
                    // cierre del gesto (`alSoltar`) para poder comprobarla
                    // completa antes de darla por buena.
                    gesto.aplicado = candidato;
                    // Solo se guarda como "confirmado" cuando pasó la consulta
                    // CARA — un fotograma barato que solo comprobó la frontera
                    // no dice nada de agua/manglar, y si se guardara como
                    // confirmado un rebote más tarde (ver la rama de abajo)
                    // podría volver a un punto que en realidad nunca se llegó
                    // a comprobar del todo.
                    if (completo) gesto.ultimoConfirmado = candidato;
                } else {
                    // Inválido: NO se congela en el candidato actual —ese pudo
                    // haber quedado puesto por un fotograma barato de hace un
                    // instante que nunca comprobó agua/manglar—, se vuelve al
                    // último punto que sí pasó la consulta completa. Mismo
                    // efecto de siempre ("el trazo se queda pegado en la última
                    // posición válida"), pero con "válida" queriendo decir lo
                    // mismo que antes de este cambio.
                    //
                    // El aviso se da UNA vez por incursión, al entrar: antes
                    // se llamaba en cada cuadro completo fallido, o sea ~20
                    // `setAviso` por segundo mientras el dedo siguiera sobre
                    // el agua. Si el dedo vuelve a tierra y sale otra vez, eso
                    // es otra incursión y sí vuelve a avisar.
                    const primerRechazo = !gesto.bloqueado;
                    gesto.bloqueado = true;
                    setVertices(gesto.ultimoConfirmado);
                    gesto.aplicado = gesto.ultimoConfirmado;
                    if (primerRechazo) avisarPorQueInvalido(mapa, candidato);
                }
            }

            rafId = requestAnimationFrame(paso);
        };

        const alBajar = (ev) => {
            if (gesto) return;
            const rect = lienzo.getBoundingClientRect();
            const { lng, lat } = mapa.unproject([ev.clientX - rect.left, ev.clientY - rect.top]);
            // Arranca si el toque cae DENTRO del trazo actual, o si cayó en
            // la insignia flotante "Moviendo" (`marcadorModoRef` — es
            // también un asa, ver el porqué largo junto a su creación más
            // abajo). Pedido explícito: "que además de presionar el área
            // también funcione [presionar la insignia]". El punto de
            // partida (fuera del trazo, arriba de él) no importa: lo único
            // que hace falta es un ancla desde la que medir el arrastre, y
            // eso lo da igual de bien.
            const tocoLaInsignia = marcadorModoRef.current?.getElement()?.contains(ev.target);
            if (!tocoLaInsignia && !pointInRing(lng, lat, verticesRef.current)) return;
            lienzo.setPointerCapture?.(ev.pointerId);
            registrarEstadoAnteriorTrazo(); // UNA vez, al empezar el gesto
            gesto = {
                pointerId: ev.pointerId, lngInicio: lng, latInicio: lat,
                verticesBase: verticesRef.current, clientX: ev.clientX, clientY: ev.clientY,
                frame: 0,
                // El trazo YA COMMITTED con el que se arranca es la única
                // posición de la que se puede estar seguro sin volver a
                // preguntar: existía antes de tocar "Mover", así que ya pasó
                // esta misma validación en su momento.
                ultimoConfirmado: verticesRef.current,
                aplicado: verticesRef.current,
                // Ver el bloque del rechazo pegajoso en `paso()`.
                bloqueado: false,
            };
            setArrastrandoTrazo(true);
            ev.preventDefault();
            rafId = requestAnimationFrame(paso);
        };

        const alMover = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            // Solo guarda dónde está el dedo AHORA — el trabajo lo hace
            // `paso()` en el rAF, así que sigue corriendo aunque no lleguen
            // más eventos (el dedo quieto pegado al borde, por ejemplo).
            gesto.clientX = ev.clientX;
            gesto.clientY = ev.clientY;
        };

        const alSoltar = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            lienzo.releasePointerCapture?.(ev.pointerId);
            // ── El último fotograma también se comprueba COMPLETO ──────
            //
            // Solo 1 de cada `K_VALIDACION_COMPLETA` cuadros pregunta por
            // agua/manglar; los otros dos únicamente miran la frontera del
            // estado. Soltar el dedo justo en uno de esos cuadros baratos
            // dejaba el trazo COMMITTED en una posición que nadie llegó a
            // comprobar del todo — y como el arrastre no vuelve a correr,
            // ahí se quedaba. Es el "si insisto puedo sacar el mecate de
            // tierra firme" reportado: no hacía falta ser rápido, solo
            // caer 2 de cada 3 veces en el cuadro que no preguntaba.
            //
            // Aquí se paga UNA consulta cara al soltar —una por gesto, no
            // una por cuadro— y, si no pasa, se vuelve al último sitio que
            // sí pasó la completa, con el mismo aviso de siempre.
            if (gesto.aplicado && !verticesValidos(mapa, gesto.aplicado, { completo: true })) {
                setVertices(gesto.ultimoConfirmado);
                avisarPorQueInvalido(mapa, gesto.aplicado);
            }
            gesto = null;
            setArrastrandoTrazo(false);
        };

        lienzo.addEventListener('pointerdown', alBajar);
        lienzo.addEventListener('pointermove', alMover);
        // En `window`, igual que PintorMecates.jsx: si el gesto se corta fuera
        // del lienzo (el dedo sale, el navegador cancela el puntero) sin esto
        // se quedaría "moviendo" para siempre.
        window.addEventListener('pointerup', alSoltar, true);
        window.addEventListener('pointercancel', alSoltar, true);
        // Para que la insignia "Moviendo" pueda arrancar este mismo gesto
        // (ver su `pointerdown` más abajo) — no le llega por burbujeo, así
        // que lo llama directo por esta ref mientras el modo esté armado.
        alBajarActivoRef.current = alBajar;

        return () => {
            mapa.dragPan.enable();
            if (rafId) cancelAnimationFrame(rafId);
            lienzo.removeEventListener('pointerdown', alBajar);
            lienzo.removeEventListener('pointermove', alMover);
            window.removeEventListener('pointerup', alSoltar, true);
            window.removeEventListener('pointercancel', alSoltar, true);
            if (alBajarActivoRef.current === alBajar) alBajarActivoRef.current = null;
            // Por si el modo se desarma con un arrastre a medias (se soltó
            // "Mover" sin soltar el dedo primero): no dejar la rejilla
            // oculta para siempre.
            setArrastrandoTrazo(false);
        };
    }, [moviendoTrazo, mapaListo]);

    // ── Rotar el trazo entero, alrededor de su propio centro ────────────────
    //
    // Mismo mecanismo que "Mover" de arriba (rAF, auto-paneo de borde,
    // Pointer Events en window/lienzo, `verticesRef`, `verticesValidos`/
    // `avisarPorQueInvalido` sin cambios) — lo único distinto es el cálculo
    // del candidato: en vez de una traslación (delta de lng/lat), es un
    // giro alrededor de `centroDe(verticesBase)`, medido en METROS locales
    // (`rotarVertices`, utils/mecates.js) para que el ángulo sea geométrico
    // de verdad y no se distorsione por la diferencia entre grados de
    // longitud y de latitud a esta latitud.
    useEffect(() => {
        if (!rotandoTrazo || !mapaListo) return undefined;
        const mapa = mapaListo;
        const lienzo = mapa.getCanvas();
        // Igual que "Mover": el paneo nativo se apaga para que no compita
        // con el gesto. Aquí ADEMÁS se apaga la ROTACIÓN nativa de la
        // cámara (botón derecho / dos dedos girando) — sin esto, ese mismo
        // gesto rotaría la cámara A LA VEZ que el trazo, y no habría forma
        // de saber cuál de las dos cosas se está viendo girar. El zoom con
        // pellizco se deja vivo (`disableRotation`, no `disable()` entero
        // de `touchZoomRotate`).
        mapa.dragPan.disable();
        mapa.dragRotate.disable();
        mapa.touchZoomRotate.disableRotation();

        // Ángulo de un punto respecto al centro, en metros locales — misma
        // conversión que usa `rotarVertices` para que el ángulo tenga
        // sentido geométrico real.
        const angulo = ([lng, lat], [lngC, latC], mLng, mLat) =>
            Math.atan2((lat - latC) * mLat, (lng - lngC) * mLng);

        let gesto = null; // { pointerId, centro, mLng, mLat, anguloInicio, verticesBase, clientX, clientY }
        let rafId = null;
        const BORDE_PX = 32;
        const VELOCIDAD_PX = 10;

        const paso = () => {
            if (!gesto) { rafId = null; return; }
            const rect = lienzo.getBoundingClientRect();
            let dx = 0, dy = 0;
            if (gesto.clientX - rect.left < BORDE_PX) dx = -VELOCIDAD_PX;
            else if (rect.right - gesto.clientX < BORDE_PX) dx = VELOCIDAD_PX;
            if (gesto.clientY - rect.top < BORDE_PX) dy = -VELOCIDAD_PX;
            else if (rect.bottom - gesto.clientY < BORDE_PX) dy = VELOCIDAD_PX;
            if (dx || dy) mapa.panBy([dx, dy], { duration: 0 });

            const { lng, lat } = mapa.unproject([gesto.clientX - rect.left, gesto.clientY - rect.top]);
            const anguloActual = angulo([lng, lat], gesto.centro, gesto.mLng, gesto.mLat);
            // Delta SIEMPRE respecto al ángulo de inicio del gesto (no
            // incremental entre cuadros), mismo motivo que "Mover": una
            // incursión inválida momentánea no desplaza el ancla.
            const deltaAngulo = anguloActual - gesto.anguloInicio;
            const candidato = rotarVertices(gesto.verticesBase, gesto.centro, deltaAngulo);
            // Agua/manglar/ciénaga solo 1 de cada `K_VALIDACION_COMPLETA`
            // fotogramas — mismo motivo y mismo mecanismo que "Mover", ver
            // los comentarios junto a `verticesValidos`.
            const completo = gesto.frame % K_VALIDACION_COMPLETA === 0;
            gesto.frame += 1;
            // Rechazo pegajoso y aviso una vez por incursión — mismo motivo
            // y mismo mecanismo que en "Mover", donde está explicado a fondo:
            // sin esto, girar contra el agua alternaba tierra/agua/agua a 60
            // fps (el parpadeo reportado) y 2 de cada 3 cuadros el trazo
            // estaba de verdad fuera de tierra firme.
            if (completo || !gesto.bloqueado) {
                if (verticesValidos(mapa, candidato, { completo })) {
                    gesto.bloqueado = false;
                    setVertices(candidato);
                    // La rejilla gira con el MISMO delta, para que quede como
                    // una sola pieza rígida con el contorno — ver el
                    // comentario junto a `anguloRejillaTrazo`.
                    setAnguloRejillaTrazo(gesto.anguloRejillaBase + deltaAngulo);
                    // Lo que está PUESTO ahora — lo comprueba completo el cierre
                    // del gesto (`alSoltar`), igual que en "Mover".
                    gesto.aplicado = candidato;
                    if (completo) {
                        gesto.ultimoConfirmado = candidato;
                        gesto.anguloConfirmado = gesto.anguloRejillaBase + deltaAngulo;
                    }
                } else {
                    // Mismo criterio que "Mover": vuelve al último ÁNGULO Y
                    // TRAZO que de verdad pasaron la consulta completa, no al
                    // candidato de un fotograma barato que solo comprobó la
                    // frontera.
                    const primerRechazo = !gesto.bloqueado;
                    gesto.bloqueado = true;
                    setVertices(gesto.ultimoConfirmado);
                    setAnguloRejillaTrazo(gesto.anguloConfirmado);
                    gesto.aplicado = gesto.ultimoConfirmado;
                    if (primerRechazo) avisarPorQueInvalido(mapa, candidato);
                }
            }

            rafId = requestAnimationFrame(paso);
        };

        const alBajar = (ev) => {
            if (gesto) return;
            const rect = lienzo.getBoundingClientRect();
            const { lng, lat } = mapa.unproject([ev.clientX - rect.left, ev.clientY - rect.top]);
            // Mismo bypass que "Mover" (ver el porqué largo ahí): también
            // arranca si el toque cayó en la insignia "Rotando", aunque su
            // posición (offset arriba del vértice 1) caiga fuera del
            // polígono. A ESTE `alBajar` (el de rotar) le faltaba este
            // bypass — se puso solo en "Mover" por error — y por eso la
            // insignia de rotar no hacía NADA al tocarla: `alBajar`
            // devolvía antes de crear `gesto`, así que ningún movimiento
            // posterior (arriba, abajo, lo que fuera) tenía nada que
            // mover. Reportado tal cual: "el de rotar no sirve, hago
            // arriba o abajo y no funciona".
            const tocoLaInsignia = marcadorModoRef.current?.getElement()?.contains(ev.target);
            if (!tocoLaInsignia && !pointInRing(lng, lat, verticesRef.current)) return;
            lienzo.setPointerCapture?.(ev.pointerId);
            registrarEstadoAnteriorTrazo();
            const centro = centroDe(verticesRef.current);
            const mLat = metrosPorGradoLat(centro[1]);
            const mLng = metrosPorGradoLng(centro[1]);
            gesto = {
                pointerId: ev.pointerId,
                centro,
                mLng,
                mLat,
                anguloInicio: angulo([lng, lat], centro, mLng, mLat),
                anguloRejillaBase: anguloRejillaTrazoRef.current,
                verticesBase: verticesRef.current,
                clientX: ev.clientX,
                clientY: ev.clientY,
                frame: 0,
                ultimoConfirmado: verticesRef.current,
                anguloConfirmado: anguloRejillaTrazoRef.current,
                aplicado: verticesRef.current,
                // Ver el bloque del rechazo pegajoso en `paso()` de "Mover".
                bloqueado: false,
            };
            setArrastrandoTrazo(true);
            ev.preventDefault();
            rafId = requestAnimationFrame(paso);
        };

        const alMover = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            gesto.clientX = ev.clientX;
            gesto.clientY = ev.clientY;
        };

        const alSoltar = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            lienzo.releasePointerCapture?.(ev.pointerId);
            // El último fotograma, comprobado COMPLETO — mismo motivo y
            // mismo arreglo que en "Mover"; aquí además se restaura el
            // ángulo, que gira junto con el trazo.
            if (gesto.aplicado && !verticesValidos(mapa, gesto.aplicado, { completo: true })) {
                setVertices(gesto.ultimoConfirmado);
                setAnguloRejillaTrazo(gesto.anguloConfirmado);
                avisarPorQueInvalido(mapa, gesto.aplicado);
            }
            gesto = null;
            setArrastrandoTrazo(false);
        };

        lienzo.addEventListener('pointerdown', alBajar);
        lienzo.addEventListener('pointermove', alMover);
        window.addEventListener('pointerup', alSoltar, true);
        window.addEventListener('pointercancel', alSoltar, true);
        // Mismo motivo que en "Mover": la insignia "Rotando" llama a este
        // mismo `alBajar` por esta ref, porque el toque en ella no le
        // llega al lienzo por burbujeo.
        alBajarActivoRef.current = alBajar;

        return () => {
            mapa.dragPan.enable();
            mapa.dragRotate.enable();
            mapa.touchZoomRotate.enableRotation();
            if (rafId) cancelAnimationFrame(rafId);
            lienzo.removeEventListener('pointerdown', alBajar);
            lienzo.removeEventListener('pointermove', alMover);
            window.removeEventListener('pointerup', alSoltar, true);
            window.removeEventListener('pointercancel', alSoltar, true);
            if (alBajarActivoRef.current === alBajar) alBajarActivoRef.current = null;
            setArrastrandoTrazo(false);
        };
    }, [rotandoTrazo, mapaListo]);

    // ── Ajustar SOLO la rejilla, sin mover el contorno ───────────────────────
    //
    // Distinto de "Rotar" de arriba: ahí el candidato es el CONTORNO girado
    // (y la rejilla lo sigue como efecto secundario, `verticesValidos` de
    // por medio). Aquí el contorno no se toca en absoluto — nada que
    // validar, un ángulo de rejilla no puede ser "inválido" — así que el
    // gesto es más simple: solo lee el ángulo del puntero respecto al
    // centro y lo aplica directo a `anguloRejillaTrazo`.
    // ── Insignia flotante: qué modo está ARMADO ──────────────────────────
    //
    // Pedido explícito: "no sale un icono flotante superior a la geometría
    // en la esquina del área para indicar qué funcionalidad está activa,
    // si rotar o mover". A diferencia del chip de grados de más abajo
    // (`chipGradosRef`, que solo vive mientras dura UN arrastre de
    // "Ajustar rejilla"), esta insignia vive todo el tiempo que el modo
    // esté ARMADO — se vea o no un dedo tocando la pantalla — porque lo
    // que hay que decir es "esto es lo que va a pasar si tocas el trazo",
    // no "esto está pasando ahora mismo".
    //
    // Mismo icono que ya usa el botón que arma el modo (TrazadoPanel.jsx:
    // `moveOutline`/`syncOutline`), mismo patrón de marcador DOM que los
    // rótulos de vértice (ancla + pastilla, MapView.css) y mismo anclaje
    // que el chip de grados (vértice 1, offset -52) — Mover/Rotar/Ajustar
    // rejilla son mutuamente excluyentes (TrazadoPanel.jsx), así que nunca
    // compiten por el mismo sitio.
    //
    // Y ahora TAMBIÉN es un asa: tocar/hacer clic AQUÍ arranca el mismo
    // arrastre que tocar dentro del área (ver el `pointerdown` de los
    // efectos de "Mover"/"Rotar" — comprueban `marcadorModoRef` al vuelo).
    // Un rótulo normal NO roba el toque (`.vertice-rotulo-ancla{pointer-
    // events:none}`, MapView.css — es solo informativo), así que aquí se
    // le devuelve con `--interactivo` y se le pone cursor de agarre, para
    // que se note que este SÍ se puede tomar.
    // (`marcadorModoRef` se declara arriba del todo, junto a
    // `moviendoTrazo`/`rotandoTrazo` — los efectos de "Mover"/"Rotar" lo
    // necesitan ANTES de que este efecto corra por primera vez.)
    useEffect(() => {
        if (!mapaListo) return undefined;
        const modo = moviendoTrazo ? 'mover' : rotandoTrazo ? 'rotar' : null;
        if (!modo || !verticesRef.current?.length) {
            marcadorModoRef.current?.remove();
            marcadorModoRef.current = null;
            return undefined;
        }
        const el = document.createElement('div');
        // `--interactivo`: a diferencia de un rótulo normal (que no roba
        // el toque, `pointer-events:none`), este SÍ se puede tocar/hacer
        // clic — ver el porqué largo arriba del efecto.
        el.className = 'vertice-rotulo-ancla vertice-rotulo-ancla--interactivo';
        const pastilla = document.createElement('div');
        pastilla.className = 'vertice-rotulo vertice-rotulo--entra';
        pastilla.style.cursor = 'grab';
        el.appendChild(pastilla);
        const icono = document.createElement('ion-icon');
        icono.setAttribute('icon', modo === 'mover' ? moveOutline : syncOutline);
        icono.setAttribute('aria-hidden', 'true');
        icono.className = 'vertice-rotulo__n';
        pastilla.appendChild(icono);
        const pie = document.createElement('span');
        pie.className = 'vertice-rotulo__pie';
        pie.textContent = modo === 'mover' ? 'Moviendo' : 'Rotando';
        pastilla.appendChild(pie);
        // El toque en la insignia no le llega al lienzo del mapa por
        // burbujeo (son elementos hermanos, no padre/hijo), así que se
        // llama directo al `alBajar` del modo activo — ver
        // `alBajarActivoRef`, poblado por los efectos de "Mover"/"Rotar".
        const alTocarInsignia = (ev) => alBajarActivoRef.current?.(ev);
        el.addEventListener('pointerdown', alTocarInsignia);
        marcadorModoRef.current = new maplibregl.Marker({
            element: el,
            anchor: 'bottom',
            offset: [0, -52], // mismo hueco que ya usa el chip de grados
            opacityWhenCovered: '1',
            pitchAlignment: 'viewport',
        }).setLngLat(verticesRef.current[0]).addTo(mapaListo);
        return () => {
            el.removeEventListener('pointerdown', alTocarInsignia);
            marcadorModoRef.current?.remove();
            marcadorModoRef.current = null;
        };
    }, [mapaListo, moviendoTrazo, rotandoTrazo]);

    // Sigue al vértice 1 mientras "Mover" arrastra el trazo entero — sin
    // esto, la insignia se quedaba clavada en el sitio donde el modo se
    // armó, cada vez más lejos del trazo real a medida que se desplazaba.
    useEffect(() => {
        marcadorModoRef.current?.setLngLat(vertices[0]);
    }, [vertices]);

    // Chip de grados que acompaña el arrastre — ver `chipGradosRef` más
    // abajo. Guarda { marcador, numero, salidaId } o null cuando no hay uno
    // puesto.
    const chipGradosRef = useRef(null);
    useEffect(() => {
        if (!ajustandoRejilla || !mapaListo) return undefined;
        const mapa = mapaListo;
        const lienzo = mapa.getCanvas();
        // Igual que "Rotar": apaga el paneo y el giro NATIVOS de cámara
        // mientras dura, para que el mismo gesto (arrastrar/girar dos
        // dedos) no compita con "qué se está viendo girar".
        mapa.dragPan.disable();
        mapa.dragRotate.disable();
        mapa.touchZoomRotate.disableRotation();

        const angulo = ([lng, lat], [lngC, latC], mLng, mLat) =>
            Math.atan2((lat - latC) * mLat, (lng - lngC) * mLng);

        // ── Chip de grados: marcador DOM, mismo patrón que los rótulos de
        // vértice de MapView.jsx (ancla + pastilla, la pastilla es la que
        // se anima — ver MapView.css). Anclado al PRIMER vértice, quieto
        // toda la duración del gesto (el contorno no se mueve aquí).
        const quitarChip = () => {
            const chip = chipGradosRef.current;
            if (!chip) return;
            chipGradosRef.current = null;
            chip.pastilla.classList.remove('vertice-rotulo--entra');
            chip.pastilla.classList.add('rejilla-angulo--sale');
            setTimeout(() => chip.marcador.remove(), 220);
        };
        const crearChip = () => {
            quitarChip();
            const el = document.createElement('div');
            el.className = 'vertice-rotulo-ancla';
            const pastilla = document.createElement('div');
            pastilla.className = 'vertice-rotulo rejilla-angulo vertice-rotulo--entra';
            el.appendChild(pastilla);
            const numero = document.createElement('span');
            numero.className = 'vertice-rotulo__n';
            pastilla.appendChild(numero);
            const marcador = new maplibregl.Marker({
                element: el,
                anchor: 'bottom',
                // Más arriba que el rótulo del vértice 1 ("1 / Aquí
                // empecé", offset -10, hasta ~42px de alto) — con -10 el
                // chip salía apilado encima de ese rótulo, tapándolo
                // (reportado con captura). -52 lo deja por encima con un
                // hueco.
                offset: [0, -52],
                opacityWhenCovered: '1',
                pitchAlignment: 'viewport',
            }).setLngLat(verticesRef.current[0]).addTo(mapa);
            chipGradosRef.current = { marcador, pastilla, numero };
        };
        const actualizarChip = (anguloRad) => {
            const chip = chipGradosRef.current;
            if (!chip) return;
            // Normalizado a [0, 360): `%` de JS puede devolver negativo
            // (un giro antihorario acumulado da grados negativos), y
            // "-283°" no dice nada de un vistazo — se ve el resto que
            // corresponde a la misma vuelta, siempre positivo.
            const grados = Math.round((((anguloRad * 180) / Math.PI) % 360 + 360) % 360);
            chip.numero.textContent = `${grados}°`;
        };

        let gesto = null; // { pointerId, centro, mLng, mLat, anguloInicio, anguloBase, clientX, clientY }
        let rafId = null;
        const BORDE_PX = 32;
        const VELOCIDAD_PX = 10;

        const paso = () => {
            if (!gesto) { rafId = null; return; }
            const rect = lienzo.getBoundingClientRect();
            let dx = 0, dy = 0;
            if (gesto.clientX - rect.left < BORDE_PX) dx = -VELOCIDAD_PX;
            else if (rect.right - gesto.clientX < BORDE_PX) dx = VELOCIDAD_PX;
            if (gesto.clientY - rect.top < BORDE_PX) dy = -VELOCIDAD_PX;
            else if (rect.bottom - gesto.clientY < BORDE_PX) dy = VELOCIDAD_PX;
            if (dx || dy) mapa.panBy([dx, dy], { duration: 0 });

            const { lng, lat } = mapa.unproject([gesto.clientX - rect.left, gesto.clientY - rect.top]);
            const anguloActual = angulo([lng, lat], gesto.centro, gesto.mLng, gesto.mLat);
            const deltaAngulo = anguloActual - gesto.anguloInicio;
            const anguloNuevo = gesto.anguloBase + deltaAngulo;
            setAnguloRejillaTrazo(anguloNuevo);
            actualizarChip(anguloNuevo);

            rafId = requestAnimationFrame(paso);
        };

        const alBajar = (ev) => {
            if (gesto) return;
            const rect = lienzo.getBoundingClientRect();
            const { lng, lat } = mapa.unproject([ev.clientX - rect.left, ev.clientY - rect.top]);
            if (!pointInRing(lng, lat, verticesRef.current)) return;
            lienzo.setPointerCapture?.(ev.pointerId);
            registrarEstadoAnteriorTrazo();
            const centro = centroDe(verticesRef.current);
            const mLat = metrosPorGradoLat(centro[1]);
            const mLng = metrosPorGradoLng(centro[1]);
            gesto = {
                pointerId: ev.pointerId,
                centro,
                mLng,
                mLat,
                anguloInicio: angulo([lng, lat], centro, mLng, mLat),
                anguloBase: anguloRejillaTrazoRef.current,
                clientX: ev.clientX,
                clientY: ev.clientY,
            };
            setArrastrandoTrazo(true);
            crearChip();
            actualizarChip(gesto.anguloBase);
            ev.preventDefault();
            rafId = requestAnimationFrame(paso);
        };

        const alMover = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            gesto.clientX = ev.clientX;
            gesto.clientY = ev.clientY;
        };

        const alSoltar = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            lienzo.releasePointerCapture?.(ev.pointerId);
            gesto = null;
            quitarChip();
            setArrastrandoTrazo(false);
        };

        lienzo.addEventListener('pointerdown', alBajar);
        lienzo.addEventListener('pointermove', alMover);
        window.addEventListener('pointerup', alSoltar, true);
        window.addEventListener('pointercancel', alSoltar, true);

        return () => {
            mapa.dragPan.enable();
            mapa.dragRotate.enable();
            mapa.touchZoomRotate.enableRotation();
            if (rafId) cancelAnimationFrame(rafId);
            lienzo.removeEventListener('pointerdown', alBajar);
            lienzo.removeEventListener('pointermove', alMover);
            window.removeEventListener('pointerup', alSoltar, true);
            window.removeEventListener('pointercancel', alSoltar, true);
            quitarChip();
            setArrastrandoTrazo(false);
        };
    }, [ajustandoRejilla, mapaListo]);

    // "Copiar" del chip de acción (CoordinateChips.jsx): TODO lo que muestran
    // los chips, no solo las coordenadas — antes copiaba nada más "lat, lng"
    // y el resto de la fila (lugar, elevación, dosel) se perdía. Las
    // coordenadas van en su propia línea (siguen siendo el formato "lat, lng"
    // que Google Maps reconoce si se pega esa línea sola en su buscador).
    //
    // Cada línea opcional se omite si el dato no está listo o no aplica —
    // mismo criterio que ya usa cada chip (ChipLugar/ChipDosel): `undefined`
    // = todavía buscando, no hay nada real que copiar; `null` = se buscó y
    // no hay dato. Ninguno de los dos suma una línea vacía o "undefined" al
    // texto copiado.
    const handleCopiar = async () => {
        if (!readout) return;
        const lineas = [];
        if (readout.lugar) lineas.push(readout.lugar);
        lineas.push(`${readout.y.toFixed(6)}, ${readout.x.toFixed(6)}`);
        if (readout.elev != null) lineas.push(`${readout.elev.toFixed(2)} m s.n.m.`);
        // `false` = capa apagada, no un dato real — no suma línea, igual
        // que `undefined`/`null` (ver el porqué junto a `dosel: false` más
        // arriba).
        if (typeof readout.dosel === 'number') {
            lineas.push(readout.dosel > 0 ? `${readout.dosel.toFixed(1)} m de dosel` : 'Sin vegetación');
        }
        const texto = lineas.join('\n');
        try {
            await navigator.clipboard.writeText(texto);
            presentToast({ message: 'Datos del punto copiados', duration: 1800, position: 'top', color: 'success', ...AVISO_DESCARTABLE });
        } catch {
            // Clipboard API puede fallar por permisos (sobre todo en iOS
            // fuera de un gesto directo del usuario, o en http sin TLS) —
            // se avisa en vez de fallar en silencio, el usuario puede
            // copiarlos a mano de los chips.
            presentToast({ message: 'No se pudo copiar. Anota los datos de los chips.', duration: 2600, position: 'top', color: 'warning', ...AVISO_DESCARTABLE });
        }
    };

    // "Compartir" — solo se pasa a CoordinateChips si el navegador tiene
    // Web Share (típicamente móvil); en desktop ese chip ni aparece (ver
    // CoordinateChips.jsx). El link de Google Maps hace que quien lo reciba
    // pueda abrirlo directo, no solo leer un par de números.
    const handleCompartir = async () => {
        if (!readout) return;
        try {
            await navigator.share({
                title: 'Ubicación en SIMDES',
                text: `${readout.y.toFixed(6)}, ${readout.x.toFixed(6)}`,
                url: `https://www.google.com/maps?q=${readout.y.toFixed(6)},${readout.x.toFixed(6)}`,
            });
        } catch {
            // AbortError si el usuario cierra la hoja de compartir sin
            // elegir nada — no es un error real, no hace falta avisar.
        }
    };

    // Menú de capas de datos. Es un ACTION SHEET nativo, no un panel propio:
    // §1.5 pide componentes de Ionic siempre que existan, y §14.5 ya viste los
    // action sheets con los colores del sistema en iOS. Además resuelve solo el
    // problema que tenía el panel hecho a mano — se salía de la pantalla cuando
    // no había hueco encima del botón, sin poder reposicionarse.
    //
    // La capa activa se marca con un icono de palomita (icono real, no un
    // carácter decorativo — §3), y hay una salida explícita para apagarla en
    // vez de "vuelve a tocar la que ya está activa", que no se adivina.
    //
    // ── Opacidad, aquí también ───────────────────────────────────────────
    //
    // El control DE VERDAD (un `IonRange` deslizable) vive en
    // AjustesMapaModal.jsx — un action sheet nativo es solo una lista de
    // botones de texto, no puede llevar un deslizador. Pedido explícito de
    // todos modos: "me gustaría que ese ajuste de opacidad también esté
    // aquí", y luego "un botón que suba y otro que baje" — dos botones,
    // uno por sentido, cada uno un escalón fijo por toque. Sin vuelta al
    // extremo opuesto (a diferencia del primer intento, un solo botón que
    // envolvía): con los dos sentidos disponibles, envolver solo
    // confundiría ("le di subir y bajó a 10 %"). Cada botón desaparece
    // solo al llegar a su propio tope — no tiene sentido ofrecer "subir"
    // ya en el máximo. Mismos topes que el deslizador de escritorio
    // (10 %–80 %), así que los dos controles llegan a los mismos valores
    // por caminos distintos.
    //
    // Cierra el menú en cada toque, como cualquier botón de un action
    // sheet — para moverla varios escalones hay que volver a abrirlo y
    // tocarla otra vez. Es la limitación real de usar el componente nativo
    // (no hay forma de "quedarse abierto" y refrescar solo un renglón), y
    // se acepta a cambio de no inventar un panel propio para esto.
    const MIN_OPACIDAD_RASTER = 0.1;
    const MAX_OPACIDAD_RASTER = 0.8;
    const PASO_OPACIDAD_RASTER = 0.1;
    const abrirCapasDatos = () => {
        const estado = obtenerRasterCapa();
        // Redondeo a 2 decimales: sumar/restar 0.1 en punto flotante deja
        // basura (0.30000000000000004) que luego se compara mal contra
        // MAX/MIN.
        const mover = (paso) => establecerRasterOpacidad(
            Math.round((estado.opacidad + paso) * 100) / 100,
        );
        presentActionSheet({
            header: 'Capas de datos',
            buttons: [
                ...DIMENSIONES_RASTER.map((d) => {
                    const activa = estado.activo && estado.dimension === d.id;
                    return {
                        text: d.label,
                        icon: activa ? checkmarkOutline : undefined,
                        handler: () => {
                            establecerRasterDimension(d.id);
                            establecerRasterActivo(true);
                        },
                    };
                }),
                ...(estado.activo && estado.opacidad < MAX_OPACIDAD_RASTER
                    ? [{
                        text: `Subir opacidad (${Math.round(estado.opacidad * 100)}%)`,
                        icon: chevronUpOutline,
                        handler: () => mover(PASO_OPACIDAD_RASTER),
                    }]
                    : []),
                ...(estado.activo && estado.opacidad > MIN_OPACIDAD_RASTER
                    ? [{
                        text: `Bajar opacidad (${Math.round(estado.opacidad * 100)}%)`,
                        icon: chevronDownOutline,
                        handler: () => mover(-PASO_OPACIDAD_RASTER),
                    }]
                    : []),
                ...(estado.activo
                    ? [{
                        text: 'Quitar la capa',
                        icon: closeCircleOutline,
                        role: 'destructive',
                        handler: () => establecerRasterActivo(false),
                    }]
                    : []),
                { text: 'Cancelar', role: 'cancel' },
            ],
        });
    };

    // Resultado elegido en el buscador (utils/buscarLugar.js): volar la
    // cámara ahí. `essentials: true` respeta prefers-reduced-motion (Ionic/
    // MapLibre lo consultan solos con eso). El zoom de destino es fijo — no
    // tiene el detalle de una parcela exacta, así que 14 (se ve el pueblo y
    // su entorno inmediato) sirve igual para un municipio grande que para
    // una comisaría chica. Antes tenía que ser ≥ ZOOM_MINIMO_ARBOLES (ver
    // utils/arbolesDatos.js) o la vegetación no cargaba hasta que el usuario
    // hacía zoom a mano (reportado: "uso el buscador... no carga nada de
    // vegetación hasta que muevo el zoom") — ahora ese umbral bajó a 13, por
    // debajo de este destino, así que ya no puede volver a pasar.
    const handleSeleccionarLugar = ({ lng, lat }) => {
        mapaRef.current?.flyTo({ center: [lng, lat], zoom: 14, essential: true });
    };

    return (
        <AppLayout title="Mapa" scrollY={false} pageHead={false} onSearch={() => setBuscadorAbierto(true)}>
            {/* ── El modal de entrada, retirado ──────────────────────
                Interrumpía al entrar al mapa para pedir la ubicación, y
                salía UNA vez en la vida: la respuesta se guardaba en el
                navegador y no volvía a aparecer nunca. Así que era a la vez
                lo más intrusivo de la aplicación y lo menos fiable — quien
                le diera a "prefiero buscarla" se quedaba sin ese camino
                para siempre, sin nada que lo dijera.

                Los tres caminos que quedan son mejores y están siempre:

                  · el control de ubicación del propio mapa, que además
                    enseña dónde estás con su círculo de precisión y sigue
                    tu posición mientras caminas por el lindero;
                  · la tarjeta de Mis Parcelas, Mi Resumen y Mi perfil, que
                    se retira sola en cuanto hay municipio y vuelve si se
                    borra;
                  · el botón del campo de municipio en Mi perfil.

                Ninguno interrumpe y ninguno se gasta. */}
            <MapView
                key={generacionMapa}
                onReintentar={() => {
                    // El aviso se va con el mapa viejo; el nuevo dirá lo suyo
                    // si vuelve a fallar.
                    setSinMapa(null);
                    setGeneracionMapa((n) => n + 1);
                }}
                // Dónde abre el mapa, de lo más exacto a lo más general:
                //
                //   1. donde lo dejaste la última vez;
                //   2. tu MUNICIPIO del perfil, si lo tienes puesto;
                //   3. Yucatán entero.
                //
                // El paso 2 no existía: el perfil guardaba el municipio y el
                // mapa lo ignoraba, así que quien ya había dicho dónde vive
                // seguía abriendo sobre el estado y buscando su terreno entre
                // 106 municipios. Guardar un dato y no usarlo es pedirlo dos
                // veces.
                //
                // Y con la ubicación concedida, el modal vuela al punto
                // exacto por encima de esto — más fino todavía.
                //   0. donde acabas de decir que estás, si vienes de
                //      conceder la ubicación en otra pantalla — la
                //      intención más reciente gana sobre la memoria de la
                //      vista, que si no se quedaba con el encuadre viejo y
                //      la ubicación recién dada no servía de nada;
                center={puntoPendiente ?? vistaGuardada?.center
                    ?? centroDelPerfil ?? YUCATAN_CENTER}
                // El zoom va con lo que se está mirando: tu punto exacto
                // pide ver el terreno (16), y un municipio entero pide
                // verlo entero (12) — con 11 se quedaba en una escala que
                // no era ni una cosa ni la otra.
                zoom={vistaGuardada && !puntoPendiente
                    ? vistaGuardada.zoom
                    : (puntoPendiente ? 16 : (centroDelPerfil ? 12 : 8))}
                minZoom={7}
                pitch={vistaGuardada?.pitch ?? 55}
                bearing={vistaGuardada?.bearing ?? -18}
                maxBounds={YUCATAN_BOUNDS}
                terrain
                offlineClaves={offlineClaves}
                usarLocalCiudad3D={usarLocalCiudad3D}
                mostrarDosel={mostrarDosel}
                // PROVISIONAL: en Mis Parcelas cada mini-mapa usa la
                // precipitación real de SU parcela (parcela.precipitacionMm).
                // Aquí, en el mapa libre, no hay una parcela fija de la que
                // sacar ese dato — haría falta una consulta en vivo por punto
                // contra el backend (interpolar_precipitacion, protegida con
                // JWT, ver docs/CLAUDE.md) que todavía no está conectada.
                // Mientras tanto, un valor fijo de temporada de lluvias para
                // que la lluvia SÍ se vea aquí durante las pruebas — cámbialo
                // por la consulta real en cuanto esté conectada.
                precipitacionMm={150}
                bloqueado={!terrainReady}
                controles="completos"
                // `terrain` a secas (true): esta prop solo decide si el
                // estilo lleva la fuente del DEM (para el hillshade, ver
                // buildStyle en MapView.jsx) — el relieve 3D real
                // (`map.setTerrain()`) está desactivado en todas partes,
                // pedido explícito, así que ya no hay preferencia que
                // pasarle aquí. Ver utils/preferenciasMapa.js.
                terrain
                baseLayer={baseLayer}
                onBaseLayerChange={setBaseLayer}
                onAbrirCapas={abrirCapasDatos}
                onAbrirBuscador={() => setBuscadorAbierto(true)}
                ocultarControlesExtra={limpiarEnDibujo}
                enDibujo={modoDibujo}
                topeTrazado={topeParaControles}
                marker={marker}
                dibujo={modoDibujo || vertices.length ? vertices : null}
                dibujoCerrado={dibujoCerrado}
                dibujoInvalido={trazadoInvalido || trazadoEnorme}
                dibujoCerrable={vertices.length >= 3 && !trazadoInvalido && !trazadoEnorme}
                onReady={handleReady}
                onSinMapa={setSinMapa}
                onClick={handleClick}
                onCargandoDenue={setCargandoDenue}
                style={{ position: 'absolute', inset: 0 }}
                portalDestino={destinoPintor}
                // Mientras el pintor está activo (`destinoPintor` no nulo),
                // estos cuatro vienen de lo último que PintorMecates.jsx
                // reportó (`onCapasCambian`, ver más arriba) — fuera de ahí,
                // el mapa normal no tiene reparto de mecates que pintar.
                celdasPintadas={destinoPintor ? (capasPintor?.celdasPintadas ?? null) : null}
                rejilla={destinoPintor ? (capasPintor?.rejilla ?? null) : null}
                // Respaldo de trazadoCapa3d.js MIENTRAS se traza (antes de
                // llegar al reparto, cuando `rejilla` de arriba todavía es
                // null) — una vez hay `rejilla` de verdad, este valor no se
                // llega a usar.
                anguloRejilla={anguloRejillaTrazo}
                // Verdadero SOLO mientras hay un arrastre de Mover/Rotar/
                // Ajustar rejilla en curso (ver el estado más arriba) —
                // trazadoCapa3d.js lo usa para nunca animar el gesto por el
                // camino de `_animarElevacion`, sin tener que inferirlo
                // comparando geometría entre llamadas.
                arrastrandoTrazo={arrastrandoTrazo}
                // Verdadero SOLO durante el arrastre de "Ajustar rejilla"
                // en concreto (no Mover/Rotar) — ese gesto SÍ necesita ver
                // la rejilla en vivo, es lo que está cambiando.
                mostrarRejillaEnGesto={arrastrandoTrazo && ajustandoRejilla}
                celdaResaltada={destinoPintor ? (capasPintor?.celdaResaltada ?? null) : null}
                edificiosTenues={destinoPintor ? (capasPintor?.edificiosTenues ?? false) : false}
            />

            {/* Los chips y el panel de trazado ocupan la MISMA franja
                inferior, así que se excluyen: en modo dibujo manda el panel. */}
            {!modoDibujo && (
                <CoordinateChips
                    readout={readout}
                    onCopiar={handleCopiar}
                    onCompartir={navigator.share ? handleCompartir : undefined}
                    onBordeCambia={setBordeChips}
                />
            )}

            {/* Marcar parcela: acción principal del mapa, así que va ARRIBA y
                con texto, no escondida como un icono más.

                Antes vivía en la columna inferior derecha, junto al dosel, y
                allí hacía dos daños: se perdía entre siete iconos iguales, y
                al crecer esa columna empujaba y tapaba el control de capa base
                de MapLibre — el usuario se quedaba sin poder cambiar a
                topográfico. Fuera de esa columna, el problema desaparece por
                construcción en vez de con un ajuste de márgenes.

                Visible también para el invitado — a propósito, a diferencia
                de otras acciones de la app: dibujar y dimensionar no
                depende de tener cuenta, solo GUARDAR el resultado en Mis
                Parcelas la sigue necesitando (ver NuevaParcelaModal.jsx). */}
            {/* Solo se ve FUERA del modo dibujo: es la ENTRADA.
                La salida es cosa del panel de trazado, que ya tiene su "Salir"
                junto a Deshacer y Cerrar. Cuando este botón también cambiaba a
                "Salir", había dos botones idénticos en pantalla a la vez —uno
                arriba y otro abajo— haciendo lo mismo. */}
            {!modoDibujo && (
                <IonButton
                    ref={accionCrearRef}
                    className="map-accion-crear"
                    onClick={entrarEnDibujo}
                    size="small"
                >
                    <IonIcon slot="start" icon={createOutline} />
                    Marcar parcela
                </IonButton>
            )}

            {modoDibujo && (
                <TrazadoPanel
                    vertices={vertices}
                    cerrado={dibujoCerrado}
                    invalido={trazadoInvalido}
                    onDeshacer={deshacerTrazo}
                    onRehacer={rehacerTrazo}
                    puedeDeshacer={pilaDeshacerTrazo.length > 0}
                    puedeRehacer={pilaRehacerTrazo.length > 0}
                    onCerrar={() => {
                        if (!dibujoCerrado) {
                            registrarEstadoAnteriorTrazo();
                            setDibujoCerrado(true);
                            return;
                        }
                        setMoviendoTrazo(false);
                        setRotandoTrazo(false);
                        setAjustandoRejilla(false);
                        setPresetElegido(null);
                        setFormAbierto(true);
                    }}
                    onCancelar={salirDeDibujo}
                    onTopeCambia={setTopeTrazado}
                    moviendo={moviendoTrazo}
                    // Al armar uno se desarman los otros dos: no tiene
                    // sentido trasladar/girar/ajustar la rejilla en el
                    // mismo gesto, y las tres comparten la misma pila de
                    // deshacer (`registrarEstadoAnteriorTrazo`).
                    onAlternarMover={() => {
                        setRotandoTrazo(false);
                        setAjustandoRejilla(false);
                        setMoviendoTrazo((m) => !m);
                    }}
                    rotando={rotandoTrazo}
                    onAlternarRotar={() => {
                        setMoviendoTrazo(false);
                        setAjustandoRejilla(false);
                        setRotandoTrazo((r) => !r);
                    }}
                    ajustandoRejilla={ajustandoRejilla}
                    onAlternarAjustarRejilla={() => {
                        setMoviendoTrazo(false);
                        setRotandoTrazo(false);
                        setAjustandoRejilla((a) => !a);
                    }}
                    onAjusteAutomatico={() => setAnguloRejillaTrazo(anguloDominante(verticesRef.current))}
                    onAjusteAleatorio={() => setAnguloRejillaTrazo(Math.random() * (Math.PI / 2))}
                    presetElegido={presetElegido}
                    onElegirPreset={setPresetElegido}
                />
            )}

            <NuevaParcelaModal
                isOpen={formAbierto}
                vertices={vertices}
                anguloRejilla={anguloRejillaTrazo}
                parcelaExistente={parcelaEnEdicion}
                pasoInicial={pozoAMover ? 4 : null}
                zonaInicial={pozoAMover?.numeroZona ?? 1}
                onGuardar={handleGuardarParcela}
                // Cancelar el formulario NO tira el trazado: se vuelve al mapa
                // con el polígono puesto para poder ajustarlo. Perder el dibujo
                // por cerrar un modal sería un castigo desproporcionado.
                onCancelar={() => setFormAbierto(false)}
                // Espejo real del mapa principal para PintorMecates.jsx — ver
                // el comentario grande junto a `destinoPintor` más arriba.
                mapa={mapaListo}
                onPintorMontado={handlePintorMontado}
                onPintorDesmontado={handlePintorDesmontado}
                baseLayerActual={baseLayer}
                onCambiarBaseLayer={setBaseLayer}
                onCapasCambian={setCapasPintor}
            />

            {/* Los controles del mapa se reparten por FUNCIÓN, no por hueco
                libre: a la derecha lo que cambia lo que se ve (zoom, brújula,
                terreno, capa base — los ancla MapView — y el dosel), a la
                izquierda lo que solo informa (créditos). Las dos columnas
                comparten aspecto: la receta única está en MapView.css. */}

            {/* Izquierda — créditos de las tecnologías del mapa, obligatorios
                por licencia (OSM/OpenTopoMap/Esri). Sustituyen al
                control de atribución de MapLibre, ver MapView.jsx. Arranca
                SIEMPRE cerrado: el estado es nuestro, así que ya no puede
                reaparecer desplegado al recargar.
                NO se oculta en modo dibujo, a diferencia de todo lo demás en
                esta franja: es el único control que no es una comodidad —
                CreditosMapaModal.jsx ya deja dicho que la atribución tiene
                que ser alcanzable SIEMPRE, nunca detrás de una condición.
                Sí se SUBE en modo dibujo —solo en móvil, mismo criterio que
                `limpiarEnDibujo` de más arriba—, igual que la columna de
                zoom/compás (MapView.jsx, mismo dato `topeTrazado` y el mismo
                helper utils/elevarSobrePanel.js): quedaba pegado al borde
                del panel de trazado, que en móvil ocupa casi todo el ancho
                (reportado con captura). Se mide y se aplica en el efecto de
                abajo, no con un `style` calculado a mano — ver el porqué en
                el propio helper. */}
            <IonFab
                ref={creditosFabRef}
                vertical="bottom"
                horizontal="start"
                slot="fixed"
                className="map-fab-stack"
            >
                <IonFabButton
                    onClick={() => setCreditos(true)}
                    aria-label="Créditos de las tecnologías del mapa"
                    title="Créditos"
                >
                    <IonIcon icon={informationCircleOutline} />
                </IonFabButton>
            </IonFab>

            {/* Derecha — capa de dosel, debajo de la columna de MapLibre. El
                activo va por clase y no con la prop `color`: aquí el botón es
                una celda plana de un grupo, no un FAB circular (MapView.css).
                Se oculta en modo dibujo —solo en móvil, igual que el resto de
                la columna de controles, ver `limpiarEnDibujo`/
                `ocultarControlesExtra` más arriba—: es una comodidad, no algo
                obligatorio como los créditos de arriba.
                Se oculta por CSS (`display: none`), NUNCA desmontando el
                `<IonFab>` con un `{!modoDibujo && ...}`: probado que al
                volver a montarlo, `ion-fab-button` pierde su `aria-label`
                (queda sin nombre accesible aunque el `title` sí vuelve —
                verificado, es un quirk real del web component, no algo
                aleatorio). Ocultarlo sin desmontarlo lo evita de raíz. */}
            {/* El botón de VEGETACIÓN ya no vive aquí.
                
                Era un `IonFab` de esta pantalla, así que existía solo en el
                mapa grande: las miniaturas y el mapa del detalle heredaban
                el estado pero no tenían con qué cambiarlo. Ahora es un
                control del propio mapa (`DoselControl` en MapView.jsx), y
                por tanto aparece en TODAS las instancias, con su regla del
                satélite y su motivo. Dejarlo aquí además habría puesto dos
                botones para lo mismo en esta pantalla. */}
            {/* Ambas leyendas se excluyen en modo dibujo (mismo motivo que
                CoordinateChips, arriba): con el panel de trazado abierto
                (TrazadoPanel, centrado abajo) no hay hueco para ellas y se
                solapaban con sus botones de acción — bug real, visto en
                pantalla angosta.

                `leyendas-mapa`: en pantalla ancha es invisible para el layout
                (`display: contents`, ver MapPage.css) — cada leyenda se
                sigue posicionando sola, igual que si no existiera este div,
                una a cada lado de la columna de controles. En pantalla
                angosta (≤30rem) las dos ya no caben lado a lado con sus
                11rem de max-width cada una y se solapaban en el centro
                (reportado con captura); ahí el div SÍ se activa como
                columna flex apilada — raster arriba, vegetación abajo — y
                cada leyenda deja de posicionarse por su cuenta para fluir
                dentro. Se apilan por FLUJO, no calculando la altura de una
                para correr la otra: la vegetación es de contenido fijo (4
                categorías, siempre las mismas), pero adivinar su alto en
                vez de dejar que el propio flex la mida ya salió mal una vez
                esta sesión (ver el comentario de TrazadoPanel/MapView sobre
                `elevarSobrePanel.js`). */}
            <div className="leyendas-mapa">
                {/* Autocontrolada: se suscribe directo a rasterCapaEstilo.js
                    y decide sola si mostrarse, salvo en modo dibujo. */}
                {!modoDibujo && <LeyendaRaster />}
                {mostrarDosel && !modoDibujo && <LeyendaVegetacion />}
            </div>
            {/* Indicador sutil, NO bloqueante (a diferencia del overlay de
                terreno de abajo) — el mapa sigue usándose mientras carga. */}
            {cargandoDenue && (
                <div
                    className="denue-cargando-chip"
                    // Se ancla al borde REAL de lo que ocupa esa esquina —
                    // chips de coordenadas o el botón "Marcar parcela", el
                    // que llegue más abajo — medido con ResizeObserver, no a
                    // un desplazamiento fijo. Antes, en móvil, se mandaba al
                    // PIE con un número fijo y ahí abajo ya hay controles,
                    // leyendas y la barra de pestañas: con la leyenda de
                    // datos desplegada (gradiente + texto), este aviso se
                    // montaba encima de ella (reportado con captura). Mismo
                    // cálculo en las dos anchuras de pantalla ahora.
                    style={(bordeChips != null || bordeAccion != null)
                        ? { top: `${Math.max(bordeChips ?? 0, bordeAccion ?? 0) + 12}px` }
                        : undefined}
                >
                    <IonSpinner name={esModoIOS() ? 'lines' : 'crescent'} />
                    <span>Buscando negocios cercanos…</span>
                </div>
            )}
            {/* El velo de carga NO se pone si el mapa no puede existir.
                Sin WebGL no hay terreno que cargar, así que `terrainReady`
                no llegaba nunca y este velo se quedaba para siempre —gris,
                con un 0 % clavado— tapando el aviso de MapView que explica
                justamente eso. La pantalla decía "espera" ante algo que no
                iba a pasar. */}
            {!terrainReady && !sinMapa && (
                <div className="map-loading-overlay">
                    <div className="map-loading-card">
                        {/* El indicador de actividad de iOS es el de rayitas
                            radiales (UIActivityIndicatorView); el arco suave de
                            `crescent` es vocabulario de Material. El nombre es
                            una prop, no CSS, así que la piel se consulta aquí.
                            Se mira el MODO, no el aparato — ver esModoIOS(). */}
                        <IonSpinner name={esModoIOS() ? 'lines' : 'crescent'} />
                        <span className="map-loading-card__texto">Cargando terreno…</span>
                        {/* Dos (o tres) datos separados por ESPACIADO, no por
                            un "·" (§3: nada de caracteres decorativos). El
                            tercero solo aparece si algo falló: sin él, un
                            100 % con teselas caídas (404, sin red) se leía
                            como "ya cargó" cuando en realidad no llegó nada
                            — reportado tal cual, "dice que está al 100%
                            [...] eso no tiene sentido". `porcentajeRelieve`
                            cuenta intentos TERMINADOS (éxito o fallo), no
                            éxitos — por diseño, para que la tarjeta no se
                            quede colgada esperando algo que ya no va a
                            volver a intentarse. */}
                        <span className="map-loading-card__progreso">
                            <span>{porcentajeRelieve}%</span>
                            <span>{mbRelieve} MB</span>
                            {progresoRelieve.fallidos > 0 && (
                                <span>{progresoRelieve.fallidos} sin cargar</span>
                            )}
                        </span>
                        {/* La tarjeta NO tapa el mapa (fondo transparente,
                            ver MapPage.css) — el satélite ya se ve detrás
                            mientras carga el relieve 3D. Sin esta línea, esa
                            imagen de fondo se leía como algo decorativo o
                            roto ("¿por qué veo el mapa si dice que está
                            cargando?") en vez de una vista real ya
                            disponible, solo que todavía no tocable. */}
                        <span className="map-loading-card__subtexto">
                            Ya puedes ver el mapa; espera un momento para tocarlo
                        </span>
                    </div>
                </div>
            )}
            <CreditosMapaModal
                isOpen={creditos}
                onDidDismiss={() => setCreditos(false)}
                baseLayer={baseLayer}
            />
            <MapaBuscadorModal
                isOpen={buscadorAbierto}
                onDidDismiss={() => setBuscadorAbierto(false)}
                onSeleccionar={handleSeleccionarLugar}
            />

            {aviso && <AvisoModal isOpen onDidDismiss={() => setAviso(null)} {...AVISOS[aviso]} />}
        </AppLayout>
    );
};

export default MapPage;
