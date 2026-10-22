import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import maplibregl from 'maplibre-gl';
import Boton from '../components/bits/Boton';
import { IonFab, IonFabButton, IonIcon, useIonActionSheet, useIonViewWillEnter, useIonViewWillLeave } from '@ionic/react';
import {
    water, mapOutline, leafOutline, informationCircleOutline, createOutline, moveOutline, syncOutline, closeOutline, chevronForwardOutline,
} from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import MapView from '../components/MapView';
import AvisoModal from '../components/ui/AvisoModal';
import { presentarAviso, AVISO_DESCARTABLE, avisoInfo, avisoOk, avisoError, cerrarAvisosFijos } from '../utils/avisos';
import { clasificarPunto, impideMarcar } from '../utils/aguaEnMapa';
import { elevacionEnPunto } from '../utils/relieveHybrid';
import { precargarMunicipios } from '../utils/buscarLugar';
import { BASE_LAYERS } from '../components/mapBaseLayers';
import CreditosMapaModal from '../components/CreditosMapaModal';
import MapaBuscadorModal from '../components/MapaBuscadorModal';
import { LayoutGroup } from 'motion/react';
import CoordinateChips from '../components/CoordinateChips';
import { FranjaMapa, PiezaFranja } from '../components/FranjaMapa';
import LeyendaVegetacion from '../components/LeyendaVegetacion';
import EstadoCargaMapa from '../components/EstadoCargaMapa';
import ControlesSuelo from '../components/ControlesSuelo';
import { crearCamaraSuelo } from '../utils/camaraSuelo';
import LeyendaRaster from '../components/LeyendaRaster';
import TrazadoPanel from '../components/TrazadoPanel';
import GotaAyuda from '../components/GotaAyuda';
import TutorialTrazo, { BotonTutorial } from '../components/TutorialTrazo';
import Bienvenida from '../components/Bienvenida';
import { esTactil } from '../utils/manoGuia';
import { FelicitacionGuia, TopeGuia } from '../components/GuiaAsistente';
import {
    bienvenidaVista, deshacerPermitido, marcarTutorialTrazoVisto, pedirGuiaDetalle, rehacerPermitido, toquesTutorial, tutorialTrazoVisto,
} from '../utils/tutorialGuiado';
import CapasDatosHoja from '../components/CapasDatosHoja';
import '../components/TrazadoPanel.css';
import NuevaParcelaModal from '../components/NuevaParcelaModal';
import {
    seCruza, areaPoligonoM2, mecatesDe, MAX_MECATES_PARCELA, MECATE_LADO_M, rectanguloDesdeCentro,
    centroDe, rotarVertices, metrosPorGradoLat, metrosPorGradoLng, anguloDominante,
} from '../utils/mecates';
import { useIonRouter } from '@ionic/react';
import { guardarParcelaTrazada, actualizarParcelaTrazada, consumirModoDibujo, consumirCentroDibujo, onPedidoDibujo, consumirModoEdicion, eraRedimensionar, pasoDeEdicion, consumirModoPozo, consumirVerEnMapa, pedirAbrirDetalle, onCambioParcelasTrazadas, recargarParcelasTrazadas } from '../utils/parcelasGuardadas';
import { firmaDeParcela } from '../utils/miniaturasParcela';
import { coleccionDeParcelas, parcelasPorCercania, distanciaLegible, encuadreDeParcelas, parcelaEnPunto, ZOOM_SOLTAR_VISTA, PX_SOLTAR_VISTA, PX_CARGAR_VISTA, ladoEnPantalla, contornosDeParcelas } from '../utils/misParcelasEnMapa';
import { parcelaEncimada } from '../utils/traslapeParcelas';
import { sueloDelTrazo, sitioDelTrazo } from '../utils/sueloParcela';
import { mecatesPintados, segmentosRejilla } from '../utils/rejillaMecates';
import { colorDeCultivoId } from '../utils/cultivos';
import { crearZona, actualizarZona, eliminarZona, reasignarZonas } from '../utils/zonas';
import { planZonas } from '../utils/planZonas';
import { pointInFeature, pointInRing } from '../utils/geo';
import { mapaVivo } from '../utils/mapaVivo';
import yucatanFrontera from './data/yucatan-frontera.json';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { elevarSobrePanel } from '../utils/elevarSobrePanel';
import {
    reactivarVegetacionLocal, reactivarCiudad3DLocal, reactivarEstadoLocal,
} from '../utils/relieveOffline';
import { reiniciarAvisosCapaCaida, onCapaCaida, doselEstaCaido } from '../utils/avisoCapaCaida';
import { alturaDoselEn } from '../utils/dosel';
import { lugarCercano } from '../utils/lugarCercano';
import { useAuth } from '../context/AuthContext';
import {
    consumirPuntoParaElMapa, ubicacionSiYaHayPermiso, guardarUbicacion, metrosEntre, NO_SE_GUARDO,
    ubicarYGuardarMunicipio, mensajeDeUbicacion,
} from '../utils/ubicarUsuario';
import { ESTADO as ESTADO_PERMISO, consultarPermiso } from '../utils/permisoUbicacion';
import PreguntaUbicacion from '../components/PreguntaUbicacion';
import { obtenerCapaRaster, dimensionPorId } from '../utils/gisRasterDatos';
import { obtenerRasterCapa } from '../utils/rasterCapaEstilo';
import { muestraGrilla } from '../utils/rasterCapaColor';
import './MapPage.css';
import { leerVista, guardarVista } from '../utils/vistaMapa';
import {
    preferenciasMapa, guardarPreferenciaMapa, onCambioPreferenciasMapa,
    doselEfectivo,
} from '../utils/preferenciasMapa';
import { marcarMapaAbierto, marcarMapaCerrado, onCambioMapasAbiertos } from '../utils/mapaAbierto';
import { mantenerMapaOculto } from '../utils/capacidadDispositivo';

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
// Modo a pie en tercera persona (utils/modoSuelo.js): desactivado a pedido
// —"no lo descartes, solo desactívalo"—. Con él apagado corre la cámara al
// ras con colisión (utils/camaraSuelo.js); los dos mueven la cámara, así que
// es uno u otro.
const MODO_A_PIE = false;

// ── Consejos si te quedas sin hacer nada en el mapa ──────────────────────
// Pedido: "si me quedo en el mapa sin hacer nada, que diga presiona «Marcar
// parcela» o el botón del Dock brillando…; consejos si me quedo atrapado".
// Cada vez que te quedas quieto sale el SIGUIENTE; `brilla` es el control
// del que habla, que late mientras el consejo está abierto (GotaAyuda).
// 12 s y no 20: había demasiado tiempo muerto entre consejos (reportado).
// Todos van en un carrusel (GotaAyuda): sale abierto en el siguiente y se
// recorren con flechas.
const CONSEJO_INACTIVO_MS = 12000;
// `gesto`: la mano lo hace sobre el mapa mientras ese consejo está a la vista
// (GotaAyuda → ManoGuia). Pedido: "pistas animadas cuando de plano se queda
// mucho tiempo sin ver qué hacer".
const consejosDelMapa = (hayParcelas, tactil) => [
    { id: 'marcar', texto: 'Toca «Marcar parcela», arriba, y luego toca el mapa donde va cada esquina de tu terreno para dibujar tu parcela.', brilla: '.map-accion-crear' },
    { id: 'mas', texto: 'También puedes empezar una parcela nueva con el botón «+» del menú, desde cualquier pantalla.', brilla: '.bits-dock__item--destacado' },
    { id: 'mover', texto: tactil ? 'Arrastra el mapa con un dedo para moverte por él.' : 'Arrastra el mapa con el ratón para moverte por él.', brilla: null, gesto: 'arrastrar' },
    { id: 'acercar', texto: tactil ? 'Junta o separa dos dedos sobre el mapa para alejarte o acercarte; gíralos para girar el mapa.' : 'Usa la rueda del ratón para acercarte o alejarte, y el botón derecho para girar el mapa.', brilla: null, gesto: 'acercar' },
    { id: 'punto', texto: 'Toca cualquier punto del mapa para ver su elevación, la vegetación y sus coordenadas.', brilla: null, gesto: 'tocar' },
    { id: 'capas', texto: 'Con el botón de capas puedes ver la lluvia, el sol o la aptitud del suelo pintados en el mapa. Toca el mapa para dejar una banderita con el valor de ese punto.', brilla: '.raster-ctrl' },
    ...(hayParcelas ? [{ id: 'parcelas', texto: 'Toca una de tus parcelas, o el número que las agrupa, para acercarte y ver su detalle.', brilla: '.parcelas-ctrl' }] : []),
];

const YUCATAN_CENTER = [-89.624, 20.967];
const YUCATAN_BOUNDS = [[-90.9, 19.2], [-87.0, 22.1]]; 
const MapPage = () => {
    const presentToast = presentarAviso; // ver utils/avisos.js
    // El invitado no puede marcar parcelas: Mis Parcelas está detrás de
    // "Necesitas una cuenta", así que si pudiera trazar guardaría algo en una
    // pantalla que no puede abrir. Se sigue el mismo criterio que con
    // Administración — no se carga lo que no se puede usar, en vez de
    // enseñarlo y bloquearlo después.
    // `perfilSesion` y no `perfil`: aquí solo se usa para la ubicación y
    // para dónde abrir el mapa, que también valen para el invitado.
    const { esInvitado, invitadoPuedeDimensionar, perfilSesion: perfil, actualizarPerfil } = useAuth();
    // Dónde está de verdad, si lo compartió ([lng, lat], en su cuenta): el
    // mapa abre ahí en cualquiera de sus aparatos, antes que en el centro de
    // su municipio.
    const ubicacionGuardada = Array.isArray(perfil?.ubicacion) && perfil.ubicacion.length === 2
        ? perfil.ubicacion : null;

    // ── Mantener la ubicación de la cuenta al día, sin preguntar ──────────
    // Solo si ya la compartió o nunca dijo que no (un "No, gracias" se
    // respeta aunque el navegador tenga el permiso dado), y solo si se movió
    // de verdad (>300 m): no es seguimiento, es "dónde abrir el mapa".
    const perfilRef = useRef(perfil);
    useEffect(() => { perfilRef.current = perfil; }, [perfil]);
    // Guardar sin interrumpir, pero sin callar: reportado "no se cargó y no
    // me dijo nada". Si el municipio cambia se dice en un aviso discreto; si
    // falla, UNA vez por visita, con "Reintentar" (o se ignora y ya: la
    // próxima vez que se abra el mapa se vuelve a intentar solo).
    const falloAvisadoRef = useRef(false);
    const guardarEnSilencio = useCallback(function guardar(punto) {
        const antes = perfilRef.current?.municipio ?? null;
        guardarUbicacion(punto).then((u) => {
            if (u) {
                actualizarPerfil(u);
                if (u.municipio && u.municipio !== antes) avisoInfo(`Tu municipio es ${u.municipio}.`);
                return;
            }
            if (falloAvisadoRef.current) return;
            falloAvisadoRef.current = true;
            avisoError(NO_SE_GUARDO, undefined, { texto: 'Reintentar', onClick: () => guardar(punto) });
        });
    }, [actualizarPerfil]);
    const quizaGuardarUbicacion = useCallback((punto) => {
        const p = perfilRef.current;
        if (!p || p.ubicacion_decision === 'rechazada' || !punto) return;
        if (Array.isArray(p.ubicacion) && metrosEntre(p.ubicacion, punto) < 300) return;
        guardarEnSilencio(punto);
    }, [guardarEnSilencio]);
    const perfilId = perfil?.id;
    useEffect(() => {
        if (!perfilId) return undefined;
        let vivo = true;
        ubicacionSiYaHayPermiso().then((punto) => { if (vivo) quizaGuardarUbicacion(punto); });
        return () => { vivo = false; };
    }, [perfilId, quizaGuardarUbicacion]);
    // El botón de ubicación del mapa: tocarlo ES consentir, así que cuenta
    // aunque antes hubiera dicho que no.
    const alGeolocalizar = useCallback((punto) => {
        const p = perfilRef.current;
        if (!p) return;
        if (p.ubicacion_decision === 'rechazada' || !Array.isArray(p.ubicacion) || metrosEntre(p.ubicacion, punto) >= 300) {
            guardarEnSilencio(punto);
        }
    }, [guardarEnSilencio]);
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
    const [readout, setReadout] = useState(null);
    // Las chinchetas que deja cada toque (MapView: `chinchetasRef`).
    const chinchetasRef = useRef(null);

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
    // Para llevar a dimensionar desde el aviso de "parcela guardada".
    const router = useIonRouter();

    // Cada visita al mapa es una carga NUEVA: los avisos de capa caída de la
    // visita anterior no cuentan (ver utils/avisoCapaCaida.js).
    useEffect(() => { reiniciarAvisosCapaCaida(); }, []);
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
    // `refrescarVista` (más abajo), para la entrada a la pestaña.
    const refrescarVistaRef = useRef(null);
    // Si esta pestaña está a la vista (ver `mapaSoltado`, más abajo).
    const [enVista, setEnVista] = useState(true);
    useIonViewWillEnter(() => {
        marcarMapaAbierto('map-page');
        setEnVista(true);
        // Volviendo de otra sección lejos de la parcela: se suelta (pedido:
        // "sigue cargando a la distancia donde debería haber chincheta").
        if (mapaRef.current) refrescarVistaRef.current?.(mapaRef.current);
    });
    useIonViewWillLeave(() => { marcarMapaCerrado('map-page'); setEnVista(false); });
    // Y también al MONTAR, ANTES de pintar: `ionViewWillEnter` llega después
    // del primer render, y para entonces MapView ya arrancó y pudo emitir un
    // aviso — que nacía con el contexto de "fuera del mapa" y salía arriba.
    // `useLayoutEffect` corre antes de que el navegador pinte y antes que
    // los efectos de los hijos, así que el primer aviso ya ve el mapa.
    // La limpieza es la red de seguridad de siempre: si esta página SÍ llega
    // a desmontarse de verdad, que no se quede la marca puesta.
    useLayoutEffect(() => {
        marcarMapaAbierto('map-page');
        return () => marcarMapaCerrado('map-page');
    }, []);
    // Cuántas veces se ha vuelto a montar el mapa desde cero. Es la `key` del
    // <MapView>: cambiarla lo desmonta y lo monta de nuevo de verdad, con
    // contexto WebGL nuevo y TODOS sus efectos corriendo otra vez —que es lo
    // que hace falta, porque las capas de datos (mecates, trazado, celdas) las
    // ponen efectos que ya corrieron y no volverían a correr sobre un mapa
    // rehecho por dentro. Ver `onReintentar` en MapView.jsx.
    const [generacionMapa, setGeneracionMapa] = useState(0);
    // ── Soltar el mapa en equipos justos de memoria ─────────────────────
    //
    // Con esta pestaña OCULTA y el detalle de una parcela abierto (que monta
    // su propio mapa), en un equipo sin RAM de sobra el mapa grande se
    // desmonta (ver `mantenerMapaOculto`). Al volver a esta pestaña se monta
    // de nuevo. Estado derivado en el render.
    const [detalleConMapa, setDetalleConMapa] = useState(false);
    useEffect(() => onCambioMapasAbiertos((s) => setDetalleConMapa(s.has('mecate-detalle'))), []);
    const [mapaSoltado, setMapaSoltado] = useState(false);
    // Solo cuando se abre OTRO mapa que maneja la persona (el del detalle).
    // Soltarlo en cada cambio de pestaña se probó y es peor: cada mapa que
    // se suelta fuerza la pérdida de su contexto (`map.remove()`), y el
    // navegador lleva un tope por página; pasado, deja de dar contextos y
    // ya no se puede dibujar ningún mapa (medido en el arnés: a la tercera
    // vuelta, "Failed to create WebGL2RenderingContext"). Ver
    // utils/webglDisponible.js, que ya se topó con lo mismo.
    if (!mapaSoltado && !enVista && detalleConMapa && !mantenerMapaOculto()) setMapaSoltado(true);
    if (mapaSoltado && enVista) setMapaSoltado(false);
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

    // Sin conexión: lo descargado en Preferencias → Datos sin conexión
    // (components/DescargasRelieveModal.jsx) sustituye al streaming.
    const conectado = useNetworkStatus();
    const [municipioLocalListo, setMunicipioLocalListo] = useState(false);
    useEffect(() => {
        // Registran en el protocolo pmtiles:// (relieveProtocol.js) lo que ya
        // se había descargado en una sesión anterior — el registro en MEMORIA
        // no sobrevive un refresh, aunque el archivo en disco sí.
        Promise.all([
            reactivarVegetacionLocal(),
            reactivarCiudad3DLocal(),
            reactivarEstadoLocal('negocios'),
        ]).finally(() => setMunicipioLocalListo(true));
    }, []);
    // Sin red Y ya se leyó del disco lo que había (ver
    // utils/relieveOffline.js::fuenteCapaSegunConexion). MapView lo aplica al
    // armar el estilo y en caliente si cambia (FUENTES_DESCARGABLES).
    const usarLocalCiudad3D = !conectado && municipioLocalListo;

    // ── Modo "marcar parcela" ───────────────────────────────────────────
    //
    // Es un MODO y no una acción suelta porque se apropia del toque del mapa,
    // que en reposo sirve para leer coordenadas. Mientras está activo, cada
    // toque pone una esquina; los chips de coordenadas se ocultan para que no
    // haya dos lecturas compitiendo por la misma pantalla.
    const [modoDibujo, setModoDibujo] = useState(false);
    // El tutorial guiado del trazo (components/TutorialTrazo.jsx): pedido con
    // su botón, o solo la primera vez (ver `tutorialActivo`, más abajo).
    const [tutorialPedido, setTutorialPedido] = useState(false);
    // La bienvenida de la primera vez (components/Bienvenida.jsx): la mascota
    // presenta la app y sus zonas; se repite desde los consejos del mapa.
    const [bienvenida, setBienvenida] = useState(() => !bienvenidaVista());
    const [tutorialVisto, setTutorialVisto] = useState(tutorialTrazoVisto);
    // `completo`: llegó al final (no lo saltó): la mano sigue guiando en el
    // asistente (reparto, riego, pozo; NuevaParcelaModal `guiado`).
    const [guiarAsistente, setGuiarAsistente] = useState(false);
    // Guardada la parcela con la guía puesta: la felicitación (su id, para
    // «Ver mis parcelas»).
    const [felicitar, setFelicitar] = useState(null);
    // Sin cuenta y en el tope de parcelas (409 `limite_parcelas`): la guía se
    // suspende y lo explica (TopeGuia). Guarda el tope.
    const [topeGuia, setTopeGuia] = useState(null);
    const terminarTutorial = (completo = false) => {
        marcarTutorialTrazoVisto();
        setTutorialVisto(true);
        setTutorialPedido(false);
        if (completo === true) setGuiarAsistente(true);
    };

    // ── Sugerir la ubicación al MARCAR una parcela ────────────────────────
    // La otra puerta a compartir la ubicación, además de la pregunta única
    // (PreguntaUbicacion): el momento en que de verdad sirve. Vas a marcar
    // tu parcela y el mapa no sabe dónde estás → una línea en el panel,
    // "Empieza sobre tu terreno", un toque. Nunca bloquea, una vez por sesión
    // si la descartas, y aunque antes hubieras dicho "No, gracias": aquí es
    // un atajo que pides tú, no una pregunta. No sale si ya hay ubicación
    // guardada ni si el permiso está bloqueado (no serviría de nada).
    const CLAVE_SIN_SUGERENCIA = 'simdes:sin-sugerencia-ubicacion';
    const [sugerir, setSugerir] = useState(false);
    const [ubicandoTrazo, setUbicandoTrazo] = useState(false);
    const tieneUbicacion = Array.isArray(perfil?.ubicacion);
    useEffect(() => {
        if (!modoDibujo || tieneUbicacion) return undefined;
        let vivo = true;
        let descartada = false;
        try { descartada = sessionStorage.getItem(CLAVE_SIN_SUGERENCIA) === '1'; } catch { /* sin almacenamiento */ }
        if (descartada) return undefined;
        consultarPermiso().then((e) => {
            if (vivo) setSugerir(e === ESTADO_PERMISO.PREGUNTAR || e === ESTADO_PERMISO.CONCEDIDO);
        });
        return () => { vivo = false; };
    }, [modoDibujo, tieneUbicacion]);
    const descartarSugerencia = () => {
        setSugerir(false);
        try { sessionStorage.setItem(CLAVE_SIN_SUGERENCIA, '1'); } catch { /* sin almacenamiento */ }
    };
    // Qué está pasando con la ubicación, EN VIVO (pedido: "no da estados de
    // buscando, localizado…"): la etapa mientras trabaja ('permiso' |
    // 'buscando' | 'guardando') y luego el resultado ({ ok, texto, en }).
    // Lo leen el botón del panel y la guía del trazo.
    const [etapaUbicacion, setEtapaUbicacion] = useState(null);
    const [resultadoUbicacion, setResultadoUbicacion] = useState(null);
    const usarUbicacionEnTrazo = async () => {
        setUbicandoTrazo(true);
        setResultadoUbicacion(null);
        let r;
        try {
            r = await ubicarYGuardarMunicipio({ alPaso: setEtapaUbicacion });
        } finally {
            setUbicandoTrazo(false);
            setEtapaUbicacion(null);
        }
        const m = mensajeDeUbicacion(r);
        // Con la guía, el error se queda hasta que se siga (la guía lo
        // resalta y lo explica; a los 6 s se iba y la guía hablaba de un
        // aviso que ya no estaba). La guía lo cierra al seguir.
        if (m.ok) avisoOk(m.texto);
        else avisoError(m.texto, undefined, null, { fijo: tutorialActivoRef.current });
        setResultadoUbicacion({ ok: m.ok, texto: m.texto, en: Date.now() });
        if (r.perfil) actualizarPerfil(r.perfil);
        if (r.punto) mapaRef.current?.flyTo({ center: r.punto, zoom: 18, duration: 900 });
        // Sin señal o sin respuesta se puede volver a intentar: el atajo se queda.
        if (r.estado !== ESTADO_PERMISO.SIN_SENAL && r.estado !== ESTADO_PERMISO.SIN_RESPUESTA) setSugerir(false);
    };
    const sugerenciaUbicacion = sugerir && modoDibujo && !tieneUbicacion
        ? { onUsar: usarUbicacionEnTrazo, onDescartar: descartarSugerencia, trabajando: ubicandoTrazo, etapa: etapaUbicacion }
        : null;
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
        // El tutorial guiado decide cuántos deshacer valen en su paso.
        if (!deshacerPermitido()) return;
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
        if (!rehacerPermitido()) return;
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

    // Consejos por inactividad (ver CONSEJO_INACTIVO_MS). `n`: cuál toca;
    // cualquier toque, rueda o tecla reinicia la cuenta y cierra el abierto.
    // No salen trazando, con una ventana abierta, con la lectura de un punto
    // a la vista (la tarjeta iría encima) ni en otra pestaña.
    const [consejoMapa, setConsejoMapa] = useState({ activo: false, n: 0 });
    const hayLectura = Boolean(readout);

    // ── Al trazar, el Dock se va (con animación) ─────────────────────────
    // Pedido en iOS: entrar a marcar —por "Marcar parcela" o por el botón
    // especial del Dock, que acaban los dos en `modoDibujo`— despeja la
    // pantalla entera para el mapa. Solo mientras ESTA pantalla está a la
    // vista: con IonTabs la página sigue montada al cambiar de pestaña, y el
    // Dock no puede quedarse escondido en otra.
    const [mapaALaVista, setMapaALaVista] = useState(true);
    useIonViewWillEnter(() => setMapaALaVista(true));
    useIonViewWillLeave(() => setMapaALaVista(false));
    useEffect(() => {
        const trazando = mapaALaVista && (modoDibujo || formAbierto);
        document.body.classList.toggle('trazando', trazando);
        return () => document.body.classList.remove('trazando');
    }, [mapaALaVista, modoDibujo, formAbierto]);

    useEffect(() => {
        if (!mapaALaVista || modoDibujo || formAbierto || hayLectura) return undefined;
        let t = 0;
        const armar = () => {
            clearTimeout(t);
            t = setTimeout(() => {
                // Con una ventana, hoja o alerta abierta, no: se vuelve a esperar.
                if (document.querySelector('ion-modal:not(.overlay-hidden), ion-alert:not(.overlay-hidden), ion-action-sheet:not(.overlay-hidden)')) { armar(); return; }
                setConsejoMapa((c) => ({ activo: true, n: c.activo ? c.n : c.n + 1 }));
            }, CONSEJO_INACTIVO_MS);
        };
        const alActuar = (e) => {
            // Recorrer los consejos (sus flechas, arrastrar el carrusel) no
            // es "hacer algo": no los cierra.
            if (e.target?.closest?.('.gota-ayuda')) return;
            setConsejoMapa((c) => (c.activo ? { ...c, activo: false } : c));
            armar();
        };
        armar();
        const eventos = ['pointerdown', 'wheel', 'keydown'];
        eventos.forEach((ev) => window.addEventListener(ev, alActuar, { passive: true, capture: true }));
        return () => {
            clearTimeout(t);
            eventos.forEach((ev) => window.removeEventListener(ev, alActuar, { capture: true }));
        };
    }, [mapaALaVista, modoDibujo, formAbierto, hayLectura]);
    // Con el asistente abierto, el panel del trazo ("217 mecates ·
    // Dimensionar") no se ve ni un cuadro: el modal entra con un fundido y lo
    // dejaba asomar justo al abrirse (al editar, medido). Antes de pintar.
    useLayoutEffect(() => {
        document.body.classList.toggle('asistente-abierto', formAbierto);
        return () => document.body.classList.remove('asistente-abierto');
    }, [formAbierto]);
    // Parcela que se está EDITANDO (viene de MecateCard.jsx vía
    // utils/parcelasGuardadas.js::pedirModoEdicion) — `null` en el alta
    // normal. Con esto puesto, `handleGuardarParcela` hace PATCH en vez de
    // POST y el trazo no se pide de nuevo: ya existe (`parcela.vertices`).
    const [parcelaEnEdicion, setParcelaEnEdicion] = useState(null);
    // ── La parcela que se está MIRANDO en el mapa grande ────────────────
    //
    // Distinta de `parcelaEnEdicion`: esto no abre el asistente ni el modo
    // dibujo, solo pinta la parcela guardada con todo lo suyo encima
    // (reparto de mecates, rejilla, tubería, pozo, bomba, paneles,
    // emisores). Llega por `pedirVerEnMapa` desde el menú de la tarjeta de
    // Mis Parcelas, y se va al tocar "Salir" del aviso.
    //
    // Pedido: "el cálculo y la parcela con todos los elementos según el
    // usuario también debe verse en el mapa grande […] para que él vea su
    // parcela en acción en el mapa".
    const [parcelaVista, setParcelaVista] = useState(null);
    // Cuándo ENCUADRAR la parcela vista (fitBounds instantáneo en MapView):
    // solo cuando se viene de otra pantalla con «Ver en el mapa». Antes se
    // encuadraba con CUALQUIER cambio de `parcelaVista`, y la vista cambia
    // al tocar una parcela o una chincheta: la cámara se "teletransportaba" a la parcela en
    // mitad del paneo, y al tocar la chincheta el `flyTo` se cortaba por el
    // salto. Reportado tal cual. Un contador y no un booleano: pedir ver la
    // MISMA parcela dos veces debe encuadrar las dos.
    const [encuadre, setEncuadre] = useState({ id: null, n: 0 });
    const parcelaVistaRef = useRef(parcelaVista);
    parcelaVistaRef.current = parcelaVista;
    // La TARJETA ("Ver más información") es aparte de la vista: la parcela se
    // dibuja sola desde la cámara, pero la tarjeta sale solo al TOCARLA y se
    // cierra con su tachita o tocando fuera. Reportado: "sale 'ver más
    // información' sin haberlo presionado; ahí sí tengo que presionar el
    // mecate para que salga dicho elemento, o cerrarlo".
    // Se guarda CON el id de la parcela: al cambiar de parcela la tarjeta de
    // la anterior no vale (un estado suelto obligaba a un efecto que lo
    // reseteara, y eso es un setState dentro de un efecto).
    const [tarjetaDe, setTarjetaDe] = useState(null);
    const tarjetaAbierta = tarjetaDe != null && tarjetaDe === parcelaVista?.id;
    const setTarjetaAbierta = useCallback((v) => {
        setTarjetaDe((prev) => {
            const abierta = prev != null && prev === parcelaVistaRef.current?.id;
            const siguiente = typeof v === 'function' ? v(abierta) : v;
            return siguiente ? parcelaVistaRef.current?.id ?? null : null;
        });
    }, []);
    const verticesVista = parcelaVista?.vertices ?? null;
    const anguloVista = parcelaVista?.rejilla_meta?.angulo ?? 0;
    // Los mismos dos helpers que usa el recuadro de "Ver más información"
    // (MecateDetalleModal.jsx), con los mismos argumentos: una parcela no
    // puede pintarse distinta según en qué mapa se mire.
    const celdasVista = useMemo(() => (verticesVista?.length >= 3
        ? mecatesPintados(verticesVista, parcelaVista?.celdas,
                          parcelaVista?.rejilla_meta?.expandidas,
                          colorDeCultivoId, anguloVista)
        : null), [verticesVista, parcelaVista, anguloVista]);
    const rejillaVista = useMemo(() => (verticesVista?.length >= 3
        ? segmentosRejilla(verticesVista, verticesVista[0], anguloVista)
        : null), [verticesVista, anguloVista]);
    // ── MIS parcelas, como chinchetas en el mapa ────────────────────────
    //
    // Reportado: "no veo ningún icono especial para ubicar mis parcelas que
    // están en el mapa grande [...] y no estoy seguro de si reflejan en
    // tiempo real su estado".
    //
    // La lista viene del mismo sitio que Mis Parcelas
    // (`utils/parcelasGuardadas.js`) y por su pub-sub, así que guardar,
    // calcular o borrar una se ve aquí en el acto sin recargar nada — el
    // "tiempo real" no hace falta inventarlo, ya existía y este mapa no
    // estaba suscrito.
    //
    // Se PIDE la lista al entrar (silenciosa: no voltea nada a esqueleto,
    // aquí no hay tarjetas que voltear), porque hasta ahora solo la traía
    // Mis Parcelas y entrar directo al mapa la dejaba vacía.
    const [misParcelasLista, setMisParcelasLista] = useState([]);
    const consejosMapa = consejosDelMapa(misParcelasLista.length > 0, esTactil());
    // El primero que sale es el 0 (`n` empieza en 0 y sube al salir el siguiente).
    const consejoIndice = Math.max(0, consejoMapa.n - 1) % consejosMapa.length;
    useEffect(() => onCambioParcelasTrazadas((lista) => setMisParcelasLista(lista ?? [])), []);
    // `parcelasCargadas`: ya se sabe si tiene parcelas (el tutorial del trazo
    // arranca solo la primera vez, sin ninguna; ver `tutorialActivo`).
    const [parcelasCargadas, setParcelasCargadas] = useState(false);
    useEffect(() => {
        recargarParcelasTrazadas(true)
            .then(() => setParcelasCargadas(true))
            .catch(() => { /* sin lista, sin chinchetas */ });
    }, []);
    // Solo la primera vez (sin parcelas registradas y sin haberlo visto);
    // si no, con su botón (pedido).
    const tutorialActivo = modoDibujo && !formAbierto && (tutorialPedido
        || (parcelasCargadas && misParcelasLista.length === 0 && !tutorialVisto));
    // Con la guía del trazo corriendo, «es agua / fuera de Yucatán» lo dice
    // la guía (con qué hacer en ESE paso), no el modal (pedido: "que no se
    // abra el modal en este caso, que lo diga la guía"). Ref: lo llaman
    // también los gestos de Mover/Rotar, armados una vez por modo.
    const tutorialActivoRef = useRef(tutorialActivo);
    useLayoutEffect(() => { tutorialActivoRef.current = tutorialActivo; });
    const [sitioMalo, setSitioMalo] = useState(null);
    const avisarSitio = (clave) => {
        if (tutorialActivoRef.current) setSitioMalo({ clave, en: Date.now() });
        else setAviso(clave);
    };
    // Cuántas veces se eligió un lugar en el buscador: la guía del trazo
    // avanza al ver que se usó.
    const [lugaresElegidos, setLugaresElegidos] = useState(0);
    // ¿Sirve este cuadro para una parcela? Lo pregunta la guía ANTES de
    // practicar las esquinas (si no, se gastaban en un sitio donde el
    // contorno no se puede unir). El detalle en palabras, o null si sirve.
    const revisarLugar = async (anillo) => {
        const m = mapaRef.current;
        if (anillo.some(([lng, lat]) => !pointInFeature(lng, lat, yucatanFrontera))) {
            return 'Esa zona queda fuera del estado de Yucatán';
        }
        if (m) {
            const tipos = anillo.map(([lng, lat]) => clasificarPunto(m, { lng, lat }, null, m.project([lng, lat])).tipo);
            const malo = tipos.find((t) => impideMarcar(t));
            if (malo) {
                return malo === 'manglar' ? 'Ahí hay manglar (suelo inundado y zona protegida)'
                    : malo === 'cienaga' ? 'Ahí hay humedal (el suelo se inunda)' : 'Ahí hay agua';
            }
        }
        const encima = parcelaEncimada(anillo, misParcelasLista, idEnEdicion);
        if (encima) return `Pisa tu parcela «${encima.nombre}»`;
        const suelo = await sueloDelTrazo(anillo);
        return suelo?.texto ?? null;
    };

    // En modo dibujo no: las chinchetas competirían con los vértices que se
    // están poniendo, justo encima y del mismo tamaño. Y la que ya se está
    // viendo tampoco lleva la suya — su propio contorno ya la señala.
    const idParcelaVista = parcelaVista?.id != null
        ? Number(String(parcelaVista.id).replace(/^PRC-/, ''))
        : null;
    const misParcelasGeo = useMemo(
        () => (modoDibujo ? null : coleccionDeParcelas(misParcelasLista, idParcelaVista)),
        [misParcelasLista, idParcelaVista, modoDibujo],
    );
    // Los contornos de TODAS, siempre (la que se mira va aparte, entera).
    //
    // TAMBIÉN trazando: se ocultaban en modo dibujo, y así se podía marcar
    // una parcela nueva encima de otra sin verla. Reportado: "al trazar,
    // asegúrate de que las parcelas se vean entre ellas". Trazando se omite
    // solo la que se está editando (su contorno es el trazo mismo).
    const idEnEdicion = parcelaEnEdicion?.id != null
        ? Number(String(parcelaEnEdicion.id).replace(/^PRC-/, ''))
        : null;
    const contornosGeo = useMemo(
        () => contornosDeParcelas(misParcelasLista, modoDibujo ? idEnEdicion : idParcelaVista),
        [misParcelasLista, idParcelaVista, modoDibujo, idEnEdicion],
    );

    // ── La parcela a la vista es la que se TOCA ─────────────────────────
    //
    // Se elegía sola desde la cámara en cada `moveend` (la más cercana al
    // centro). Reportado: con parcelas juntas, girar o acercar rápido la
    // cambiaba o la soltaba a media carga. Pedido: que se cargue al
    // PRESIONARLA (ver `handleClick`) y que, mientras, su contorno gris diga
    // "aquí hay algo". La cámara ya solo la SUELTA al alejarse a escala de
    // chincheta. La lista vive en una ref para que el escucha no se rehaga
    // con cada recarga.
    const misParcelasRef = useRef(misParcelasLista);
    misParcelasRef.current = misParcelasLista;
    const refrescarVista = useCallback((map) => {
        const actual = parcelaVistaRef.current;
        if (!actual) return;
        // Se suelta cuando se ve CHICA (su tamaño en pantalla, no un zoom
        // fijo: ver `PX_SOLTAR_VISTA`), o a escala de chincheta.
        if (map && mapaVivo(map) && (map.getZoom() < ZOOM_SOLTAR_VISTA - 2
            || ladoEnPantalla(map, actual.vertices) < PX_SOLTAR_VISTA)) { setParcelaVista(null); return; }
        const id = Number(String(actual.id).replace(/^PRC-/, ''));
        const nueva = misParcelasRef.current.find((p) => Number(String(p.id).replace(/^PRC-/, '')) === id) ?? null;
        // Se borró (o ya no es de esta cuenta): no queda nada que mirar.
        if (!nueva) { setParcelaVista(null); return; }
        // ── La MISMA parcela, con contenido nuevo ────────────────────────
        //
        // Reportado: "en el mapa grande no se actualiza en tiempo real; solo
        // hasta que doy explícitamente guardar, no cuando se pre-guarda".
        // El precálculo SÍ recarga la lista (useCalculoParcela → recargar
        // silencioso), pero el id es el mismo: se compara la FIRMA (la misma
        // de la miniatura) y solo si cambió se sustituye — un objeto nuevo con
        // lo mismo dentro rehacía capas para nada.
        if (nueva !== actual && firmaDeParcela(nueva) !== firmaDeParcela(actual)) setParcelaVista(nueva);
    }, []);
    useEffect(() => {
        const map = mapaRef.current;
        if (!modoDibujo) refrescarVista(map);
    }, [misParcelasLista, modoDibujo, refrescarVista]);
    useEffect(() => { refrescarVistaRef.current = refrescarVista; }, [refrescarVista]);

    // Tocar una chincheta enseña ESA parcela con todo lo suyo, igual que
    // "Ver en el mapa" desde su tarjeta: mismo estado (`parcelaVista`), así
    // que no hay dos caminos que puedan divergir.
    // ── Lejos, primero ACERCAR; cerca, cargar ───────────────────────────
    // Tocar una parcela (su chincheta, su área o la lista) desde lejos la
    // cargaba EN PLENO VUELO: mecates, esqueleto y equipo llegando mientras
    // la cámara bajaba, con parpadeos y, en el iPhone, la pestaña muerta por
    // memoria al repetirlo (reportado: "debería únicamente acercarme y darle
    // otra vez para que cargue"). Ahora desde lejos solo se acerca y se dice
    // que se toque otra vez; ya cerca, el toque la carga.
    const acercarANada = useCallback((p) => {
        const mapa = mapaRef.current;
        if (!mapa || !mapaVivo(mapa) || !Array.isArray(p?.coords)) return false;
        // Ya se ve con holgura: el toque la carga.
        if (ladoEnPantalla(mapa, p.vertices) >= PX_CARGAR_VISTA) return false;
        // Si no, se ENCUADRA (no un zoom fijo): una chica queda tan cerca
        // como haga falta para leerse y una grande no se acerca de más.
        const v = p.vertices;
        if (Array.isArray(v) && v.length >= 3) {
            const lngs = v.map((x) => x[0]); const lats = v.map((x) => x[1]);
            mapa.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
                { padding: 110, maxZoom: 19, duration: 700 });
        } else {
            mapa.flyTo({ center: p.coords, zoom: 16.5, duration: 700 });
        }
        avisoInfo(`Toca ${p.nombre ?? 'la parcela'} otra vez para verla.`);
        return true;
    }, []);
    const verParcelaEnMapa = useCallback((id) => {
        const p = misParcelasLista.find((x) => Number(String(x.id).replace(/^PRC-/, '')) === Number(id));
        if (!p) return;
        // La chincheta y la lista NUNCA cargan de lejos: acercan, y el
        // siguiente toque (ya de cerca) es la confirmación.
        if (acercarANada(p)) return;
        setParcelaVista(p);
        const centro = p.coords;
        const mapa = mapaRef.current;
        if (mapa && mapaVivo(mapa) && Array.isArray(centro)) {
            mapa.easeTo({ center: centro, duration: 500 });
        }
    }, [misParcelasLista, acercarANada]);

    // ── "Llévame a mis parcelas" ────────────────────────────────────────
    //
    // Reportado: "debe ser ubicable, o sea que si me alejo, una opción que me
    // mande de nuevo a las N parcelas que tengo dimensionadas (recuerda que
    // uno puede estar en Mérida y otra en Progreso, por lo tanto se requiere
    // un mejor sistema)".
    //
    // Y ese "por lo tanto" es la clave: un botón de "centrar en mis parcelas"
    // a secas encuadraría Mérida Y Progreso, o sea medio estado, con las dos
    // parcelas convertidas en dos puntos. Así que lo que se ofrece es una
    // LISTA por cercanía —"la de aquí al lado" primero, con su distancia— y
    // el encuadre de todas como una opción más, no como la única.
    const [hojaParcelas] = useIonActionSheet();
    const irAMisParcelas = useCallback(() => {
        const mapa = mapaRef.current;
        if (!mapa || !mapaVivo(mapa)) return;
        const centro = mapa.getCenter();
        const cerca = parcelasPorCercania(misParcelasLista, [centro.lng, centro.lat]);
        if (!cerca.length) {
            avisoInfo('Todavía no has marcado ninguna parcela.');
            return;
        }
        const todas = encuadreDeParcelas(coleccionDeParcelas(misParcelasLista));
        hojaParcelas({
            header: cerca.length === 1 ? 'Tu parcela' : `Tus ${cerca.length} parcelas`,
            buttons: [
                ...cerca.slice(0, 8).map((p) => ({
                    // "La milpa · Progreso · a 35 km" — el municipio y la
                    // distancia son lo que distingue dos parcelas con
                    // nombres parecidos.
                    text: [p.nombre, p.municipio, distanciaLegible(p.metros)]
                        .filter(Boolean).join(' · '),
                    handler: () => verParcelaEnMapa(Number(String(p.id).replace(/^PRC-/, ''))),
                })),
                // Solo con más de una: con una sola, "ver todas" es el mismo
                // sitio que acaba de aparecer en la lista.
                ...(cerca.length > 1 && todas ? [{
                    text: 'Ver todas en el mapa',
                    handler: () => mapa.fitBounds(todas, { padding: 80, maxZoom: 15, duration: 700 }),
                }] : []),
                { text: 'Cancelar', role: 'cancel' },
            ],
        });
    }, [misParcelasLista, hojaParcelas, verParcelaEnMapa]);


    // Puesto solo cuando se entra por "Mover el pozo y la bomba" (menú de
    // tres puntos) — le dice a NuevaParcelaModal que salte directo al paso
    // 4, en esta zona. `null` el resto de las veces (comportamiento normal:
    // Editar entra en el paso de reparto).
    const [pozoAMover, setPozoAMover] = useState(null);
    // Paso en que se abre el asistente al EDITAR (ver `pedirModoEdicion`):
    // "Riego por cultivo" del detalle manda al 3. `null` = el de siempre.
    const [pasoEdicion, setPasoEdicion] = useState(null);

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
    // Encima de otra parcela ya trazada: no se puede cerrar ni guardar. El
    // backend lo rechaza igual (gis/traslape.py, 409); esto lo dice en vivo,
    // en rojo, mientras se marcan las esquinas.
    const trazadoEncimado = useMemo(
        () => (modoDibujo && vertices.length >= 3
            ? parcelaEncimada(vertices, misParcelasLista, idEnEdicion) : null),
        [modoDibujo, vertices, misParcelasLista, idEnEdicion],
    );
    // Sobre la ciudad (calles, edificios, infraestructura, zona urbana): se
    // le pregunta al MISMO validador del backend (utils/sueloParcela.js), con
    // medio segundo de respiro para no consultar a cada arrastre, y la
    // consulta vieja se cancela. Mientras llega la nueva se conserva la
    // anterior: mejor un aviso de más medio segundo que dejar cerrar un trazo
    // que el guardado va a rechazar (409, gis/suelo_urbano.py).
    const claveSuelo = modoDibujo && vertices.length >= 3 && !trazadoInvalido && !trazadoEnorme
        ? JSON.stringify(vertices) : null;
    // Con la clave del trazo al que responde: el tutorial necesita saber si
    // lo que dice es de ESTE trazo o del anterior (aún revisando).
    const [suelo, setSuelo] = useState({ clave: null, valor: null, avisos: [] });
    useEffect(() => {
        if (!claveSuelo) return undefined;
        const control = new AbortController();
        const espera = setTimeout(async () => {
            const { bloqueo, avisos } = await sitioDelTrazo(JSON.parse(claveSuelo), { signal: control.signal });
            if (!control.signal.aborted) setSuelo({ clave: claveSuelo, valor: bloqueo, avisos });
        }, 450);
        return () => { clearTimeout(espera); control.abort(); };
    }, [claveSuelo]);
    const trazadoSobreCiudad = claveSuelo ? suelo.valor : null;
    const sueloRevisando = Boolean(claveSuelo) && suelo.clave !== claveSuelo;
    // Sugerencias del sitio (no impiden nada): las de ESTE trazo, no las del anterior.
    const avisosSitio = claveSuelo && suelo.clave === claveSuelo ? suelo.avisos : [];

    // "Nueva parcela" desde Mis Parcelas deja una bandera (ver
    // utils/parcelasGuardadas.js) y navega aquí.
    //
    // Se consume en `useIonViewWillEnter` y NO al montar: con IonTabs, esta
    // página se queda montada tras la primera visita, así que un inicializador
    // de estado o un efecto con [] solo correrían la primera vez y de la
    // segunda en adelante el botón no haría nada. `useIonViewWillEnter` es el
    // gancho de Ionic que sí se dispara cada vez que la pestaña pasa a estar
    // activa, incluida la primera.
    const atenderPedidos = () => {
        // Las dos banderas se consumen igualmente aunque sea invitado: si no,
        // se quedarían puestas y arrancarían el modo correspondiente al
        // entrar más tarde con una cuenta de verdad, sin que nadie lo hubiera
        // pedido. `consumirModoEdicion()` se revisa primero: son excluyentes
        // (nunca se piden los dos a la vez), pero si algún día lo fueran,
        // editar una parcela concreta gana sobre "empezar una nueva".
        // ── MIRAR una parcela guardada ─────────────────────────────────
        //
        // Va PRIMERO porque no compite con nada: no entra en modo dibujo,
        // no abre el asistente y no toca `vertices`. Y no se filtra por
        // invitado: mirar lo que ya es tuyo no crea nada.
        const aVer = consumirVerEnMapa();
        if (aVer) {
            setReadout(null);
            setMarker(null);
            setModoDibujo(false);
            setVertices([]);
            setDibujoCerrado(false);
            setParcelaEnEdicion(null);
            setPozoAMover(null);
            setParcelaVista(aVer);
            setEncuadre((e) => ({ id: aVer.id, n: e.n + 1 }));
            return;
        }

        const redibujar = eraRedimensionar();
        const pasoPedido = pasoDeEdicion();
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
            setPasoEdicion(pasoPedido);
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
    };
    useIonViewWillEnter(atenderPedidos);
    // Y también cuando el pedido llega estando YA en el mapa (el «+» del
    // Dock con el mapa abierto): ahí no hay "entrar a la vista" que lo
    // dispare. La ref lleva siempre la versión con el estado actual.
    const atenderRef = useRef(atenderPedidos);
    useLayoutEffect(() => { atenderRef.current = atenderPedidos; });
    useEffect(() => onPedidoDibujo(() => atenderRef.current()), []);

    const salirDeDibujo = () => {
        setModoDibujo(false);
        setTutorialPedido(false);
        setGuiarAsistente(false);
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
        // Y se deja de mirar la parcela guardada: su reparto y su riego
        // encima del trazo nuevo darían a entender que el terreno nuevo ya
        // viene sembrado y con tubería.
        setParcelaVista(null);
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
    //
    // ── SINCRONIZA, no crea a ciegas ────────────────────────────────────
    //
    // Hacía POST a `/zonas` por cada entrada de `zonasExtra`, siempre. Al
    // EDITAR, `NuevaParcelaModal` hidrata `zonasExtra` con las zonas que ya
    // existen en la base, así que guardar sin tocar nada las volvía a
    // crear, y `crear_zona` numera con `max + 1`: cada guardado duplicaba
    // el juego entero (1,2 → 1,2,3 → 1..5 → 1..9). Reportado tal cual: "se
    // crea como zona nueva y si trato de editar se va achocando hasta crear
    // infinitas zonas nuevas".
    //
    // El reparto de las tres llamadas vive en `utils/planZonas.js`, puro y
    // con prueba de mesa (`__pruebas__/plan_zonas.check.mjs`): el error era
    // de lógica, no de red.
    //
    // Y de paso el pozo SÍ viaja en el PATCH. Antes solo se mandaban
    // `orientacion` y `redConduccion`, así que mover el pozo de una zona
    // extra no se guardaba nunca.
    const _sincronizarZonasExtra = async (parcelaId, zonasExtra, zonasEnBase = []) => {
        const { crear, actualizar, borrar } = planZonas(zonasExtra, zonasEnBase);
        if (!crear.length && !actualizar.length && !borrar.length) return true;
        try {
            for (const numero of borrar) {
                await eliminarZona(parcelaId, numero);
            }
            for (const z of actualizar) {
                await actualizarZona(parcelaId, z.numero, {
                    puntoEquipo: z.puntoEquipo ?? null,
                    orientacion: z.orientacion ?? null,
                    redConduccion: z.redConduccion ?? null,
                    pozoExistente: z.pozoExistente ?? null,
                });
            }
            for (const z of crear) {
                const creada = await crearZona(parcelaId, z.puntoEquipo);
                const numeroReal = creada.zonas?.at(-1)?.numero;
                if (numeroReal && (z.orientacion != null || z.redConduccion != null || z.pozoExistente != null)) {
                    await actualizarZona(parcelaId, numeroReal, {
                        orientacion: z.orientacion, redConduccion: z.redConduccion,
                        pozoExistente: z.pozoExistente ?? null,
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
                // Las que la parcela YA tiene en la base: sin esta lista, las
                // existentes se volverían a crear (ver `_sincronizarZonasExtra`).
                const zonasOk = await _sincronizarZonasExtra(
                    idNumerico, datos.zonas_extra,
                    (parcelaEnEdicion.zonas ?? []).map((z) => z.numero),
                );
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
                    // Parcela recién creada: no hay zonas en la base todavía,
                    // así que todo el juego es creación.
                    ? await _sincronizarZonasExtra(idCreada, datos.zonas_extra, []) : true;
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
                    // Sin cuenta no está "guardada": vive mientras dure la
                    // sesión (guardarla pide cuenta, y eso se dice en su
                    // tarjeta). Decir "guardada" aquí era la contradicción.
                    message: esInvitado ? `${datos.nombre} está en Mis Parcelas` : `${datos.nombre} guardada en Mis Parcelas`,
                    // Con la guía, fijo (la felicitación lo señala y en 6 s
                    // se iba mientras se leía); se cierra con su ×.
                    duration: guiarAsistente ? 0 : idCreada ? 6000 : 2600,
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
                                    // Y la felicitación de la guía se va con él;
                                    // la guía sigue en el detalle (GuiaDetalle).
                                    setFelicitar(null);
                                    if (guiarAsistente) pedirGuiaDetalle(idCreada);
                                    pedirAbrirDetalle(idCreada);
                                    router.push('/Parcelas', 'forward');
                                },
                            }]
                            : []),
                        { text: 'Cerrar', role: 'cancel' },
                    ],
                });
                if (guiarAsistente) setFelicitar({ id: idCreada });
            }
            // Le dice a NuevaParcelaModal.jsx que este guardado sí cuajó —
            // lo usa para no preguntar "¿Descartar esta parcela?" cuando
            // `salirDeDibujo()` (arriba) cierra el modal a continuación.
            return true;
        } catch (err) {
            // No se sale del modo dibujo: el usuario sigue viendo su
            // trazado y el formulario, y puede reintentar sin perder nada.
            // Sin cuenta, una invitación (con «Crear cuenta»), no un error
            // rojo; y en el tope de parcelas con la guía puesta, la guía se
            // detiene y lo explica.
            if (err?.data?.necesita_cuenta) {
                const conGuia = Boolean(err.data.limite_parcelas && (guiarAsistente || tutorialActivo));
                // Con la guía señalándolo, el aviso se queda (se iba en 6 s).
                avisoError(err, undefined, null, { fijo: conGuia });
                if (conGuia) {
                    setGuiarAsistente(false);
                    setTutorialPedido(false);
                    setTopeGuia(err.data.limite_parcelas);
                }
                return false;
            }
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
    // El mapa en cuanto EXISTE (antes de 'load'): la bombilla de consejos se
    // cuelga de su columna ya, no segundos después junto con las teselas
    // (reportado: "tarda mucho en aparecer").
    const [mapaCreado, setMapaCreado] = useState(null);
    // Cuánto mide la columna (o fila, tumbado) de controles de la derecha,
    // en `--hub-ancho` de la página: las leyendas, tumbado, comparten esa fila
    // de abajo y se metían bajo los botones (reportado). Medido, no
    // calculado: cambia con los controles que haya.
    useEffect(() => {
        const mapa = mapaListo || mapaCreado;
        const esquina = mapa?.getContainer().querySelector('.maplibregl-ctrl-bottom-right');
        const pagina = mapa?.getContainer().closest('.ion-page');
        if (!esquina || !pagina) return undefined;
        const ro = new ResizeObserver(() => pagina.style.setProperty('--hub-ancho', `${esquina.offsetWidth}px`));
        ro.observe(esquina);
        return () => { ro.disconnect(); pagina.style.removeProperty('--hub-ancho'); };
    }, [mapaListo, mapaCreado]);
    // Cámara al ras con colisión y arrastre acotado (utils/camaraSuelo.js).
    // TAMBIÉN al trazar: con la cámara inclinada, marcar esquinas con el
    // arrastre nativo volvía a los saltos de kilómetros. Convive con los
    // gestos del trazo: no corta clics y se aparta cuando un modo (mover,
    // girar, ajustar rejilla) apaga el `dragPan` del mapa.
    useEffect(() => {
        if (!mapaListo || MODO_A_PIE) return undefined;
        const camara = crearCamaraSuelo(mapaListo);
        return () => camara.destruir();
    }, [mapaListo]);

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

    // La devolución (cámara, capa base, capas del pintor) va UN CUADRO
    // después de soltar el lienzo, y se CANCELA si otro paso lo pide en ese
    // mismo cuadro: al pasar de "Cómo riegas" a "Marca tu pozo" el lienzo
    // cambia de dueño en un solo render, y restaurar ahí enseñaba la cámara
    // del mapa grande y luego el reencuadre del pozo (medido: un salto y
    // ~650 ms de pantalla en blanco). El rango de zoom e inclinación se
    // devuelve aquí mismo antes del `jumpTo`, así el orden de las limpiezas
    // de los pasos (ver PintorMecates.jsx) ya no importa.
    const devolucionPendienteRef = useRef(0);
    const handlePintorMontado = (nodo) => {
        const map = mapaRef.current;
        if (devolucionPendienteRef.current) {
            // Otro paso toma el lienzo: se sigue con lo que había ANTES del
            // asistente, no con la cámara del paso anterior.
            cancelAnimationFrame(devolucionPendienteRef.current);
            devolucionPendienteRef.current = 0;
        } else if (map) {
            estadoAntesDePintorRef.current = {
                center: map.getCenter(),
                zoom: map.getZoom(),
                bearing: map.getBearing(),
                pitch: map.getPitch(),
                minZoom: map.getMinZoom(),
                maxZoom: map.getMaxZoom(),
                maxPitch: map.getMaxPitch(),
                baseLayer,
            };
        }
        setDestinoPintor(nodo);
    };

    const handlePintorDesmontado = () => {
        setDestinoPintor(null);
        cancelAnimationFrame(devolucionPendienteRef.current);
        devolucionPendienteRef.current = requestAnimationFrame(() => {
            devolucionPendienteRef.current = 0;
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
                    map.setMinZoom(previo.minZoom);
                    map.setMaxZoom(previo.maxZoom);
                    map.setMaxPitch(previo.maxPitch);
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
        });
    };
    useEffect(() => () => cancelAnimationFrame(devolucionPendienteRef.current), []);
    // Mapa soltado (ver `mapaSoltado`): nadie debe hablarle a un mapa ya
    // destruido. Al volver a montarse, `handleReady` lo pone otra vez.
    useEffect(() => {
        if (!mapaSoltado) return;
        mapaRef.current = null;
        Promise.resolve().then(() => { setMapaListo(null); setMapaCreado(null); });
    }, [mapaSoltado]);

    const handleReady = (map) => {
        mapaRef.current = map;
        setMapaListo(map);

        // Recordar el encuadre para la próxima vez que se entre al mapa. En
        // 'moveend' —cuando el gesto TERMINÓ— y no en 'move': durante un
        // arrastre eso serían decenas de escrituras a sessionStorage por
        // segundo, y solo interesa dónde se quedó.
        map.on('moveend', () => guardarVista(map));
        // Alejarse a escala de chincheta suelta la parcela a la vista (ver
        // `refrescarVista`); elegirla es cosa de tocarla.
        map.on('moveend', () => refrescarVista(map));
        // Y DURANTE el zoom (una vez por cuadro como mucho): solo al terminar
        // el gesto, al alejar con los dedos la parcela seguía cargada —con su
        // infraestructura y SIN su chincheta, que se omite mientras se mira—
        // hasta soltar (reportado: "las cosas no terminan de morir").
        let cuadroZoom = 0;
        map.on('zoom', () => {
            if (cuadroZoom) return;
            cuadroZoom = requestAnimationFrame(() => { cuadroZoom = 0; if (mapaVivo(map)) refrescarVista(map); });
        });
        // Y al montarse (p. ej. rehecho tras soltarlo en un equipo justo de
        // memoria): la cámara puede estar lejos y la parcela seguía cargada.
        refrescarVista(map);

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
    };

    // Lo que hay en un punto, en la tarjeta de arriba (coordenadas, altura,
    // dosel, capas, lugar).
    const leerPunto = (lng, lat) => {
        setReadout({ x: lng, y: lat, elev: undefined, dosel: undefined, lugar: undefined, raster: undefined });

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
        // Con VARIAS capas elegidas, un dato por cada una (en su orden).
        const rasterCapa = obtenerRasterCapa();
        if (rasterCapa.activo) {
            Promise.all(rasterCapa.dimensiones.map((dim) => obtenerCapaRaster(dim).then((capa) => ({
                valor: capa?.grid ? muestraGrilla(capa.grid, lng, lat) : null,
                dim: dimensionPorId(dim),
            })))).then((rasters) => {
                if (toqueIdRef.current !== idToque) return;
                setReadout((r) => (r ? { ...r, raster: rasters } : r));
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

    const handleClick = (e, map) => {
        const { lng, lat } = e.lngLat;
        // El tutorial guiado decide qué toques valen en su paso (ver
        // utils/tutorialGuiado.js): en los que no piden tocar el mapa, nada.
        const reglaTutorial = modoDibujo ? toquesTutorial() : null;
        if (reglaTutorial === 'nada') return;

        // Un toque en una pieza del riego abre su globo (MapView.jsx) y nada
        // más. Antes también abría o cerraba la tarjeta de la parcela, así
        // que cada pieza que se tocaba hacía aparecer o desaparecer la
        // tarjeta de abajo (reportado).
        if (!modoDibujo && e.pieza) return;

        // Un toque sobre una chincheta o un racimo de "Mis parcelas" ya lo
        // atendió MapView (abre la parcela / acerca el racimo): aquí no se
        // valida el punto. Se validaba, y una parcela pegada a la costa —
        // cuya chincheta cae fuera de la frontera de INEGI por metros —
        // contestaba "Fuera de Yucatán" al tocarla. Reportado con captura.
        if (map?.getLayer?.('mis-parcelas-icono') && map.queryRenderedFeatures(e.point, {
            layers: ['mis-parcelas-icono', 'mis-parcelas-uno', 'mis-parcelas-uno-n', 'mis-parcelas-racimo', 'mis-parcelas-racimo-n', 'mis-parcelas-rotulo']
                .filter((id) => map.getLayer(id)),
        }).length) return;

        // Tocar una parcela la CARGA (mecates, riego, equipo; mientras, el
        // mapa pinta su esqueleto — ver `esqueleto` en MapView.jsx). Tocar la
        // que ya se mira abre o cierra su tarjeta; tocar fuera la cierra y
        // sigue con la lectura del punto. Solo mirando, no trazando.
        if (!modoDibujo) {
            const tocada = parcelaEnPunto(misParcelasLista, [lng, lat]);
            if (tocada) {
                const idTocada = Number(String(tocada.id).replace(/^PRC-/, ''));
                if (idTocada === idParcelaVista) {
                    setTarjetaAbierta((v) => !v);
                } else if (!acercarANada(tocada)) {
                    // Ya de cerca: se carga (de lejos solo se acercó, ver
                    // `acercarANada`).
                    setParcelaVista(tocada);
                }
                return;
            }
            setTarjetaAbierta(false);
        }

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
        // "Fuera de Yucatán" sale SIEMPRE (pedido). Los de agua, manglar y
        // humedal (abajo) solo trazando: fuera del trazo, tocar el mar es ver
        // un dato o plantar una banderita, y ese aviso solo estorbaba.
        // Fuera de la frontera, NUNCA (ni en el mar abierto: ahí se ponían
        // chinchetas; reportado con captura).
        if (!pointInFeature(lng, lat, yucatanFrontera)) {
            avisarSitio('fueraDeYucatan');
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
        // bloqueo en información sobre el terreno. Solo TRAZANDO: mirando, en
        // una ciénaga, laguna o la costa del estado se lee el punto y queda
        // su chincheta (pedido: "ese bloqueo solo es para dimensionar").
        // `e.point` es el píxel real que se tocó; ver la nota en aguaEnMapa.js
        // sobre por qué con el mapa inclinado no vale reproyectar la coordenada.
        const { tipo } = clasificarPunto(map, e.lngLat, elevation, e.point);
        if (modoDibujo && impideMarcar(tipo)) {
            avisarSitio(tipo === 'manglar' ? 'manglar'
                : tipo === 'cienaga' ? 'cienaga'
                    : 'agua');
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
                if (reglaTutorial && reglaTutorial !== 'colocar') return;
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
            if (vertices.length >= 3 && !trazadoEnorme && !trazadoInvalido && !trazadoEncimado && !trazadoSobreCiudad) {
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

            // Una esquina NUEVA: solo si el paso del tutorial la pide.
            if (reglaTutorial && reglaTutorial !== 'esquinas') return;
            registrarEstadoAnteriorTrazo();
            setVertices((v) => [...v, [lng, lat]]);
            return;
        }

        // Cada toque deja una CHINCHETA en el punto (MapView) y la tarjeta de
        // arriba enseña lo que hay ahí. Tocar una chincheta de antes vuelve a
        // enseñar la suya (`leerPunto`, pedido: "si tengo 3 chinchetas y
        // selecciono la primera, los datos cambian a ese valor"). Antes no
        // había marca ("intentaban apretarla y no sabían qué hacer"): ahora
        // apretarla hace justo eso.
        leerPunto(lng, lat);
        chinchetasRef.current?.plantar(e.lngLat, e.point);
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
        if (!pointInFeature(lng, lat, yucatanFrontera)) { avisarSitio('fueraDeYucatan'); return; }
        const punto = map.project([lng, lat]);
        const { tipo } = clasificarPunto(map, { lng, lat }, null, punto);
        avisarSitio(tipo === 'manglar' ? 'manglar' : tipo === 'cienaga' ? 'cienaga' : 'agua');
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
                const valido = verticesValidos(mapa, candidato, { completo });
                // Arrancó en un lugar inválido: se deja moverlo libre hasta
                // que quede en uno válido (si no, cualquier posición vecina
                // también era inválida y el trazo se quedaba clavado sin
                // poder salir; reportado: "paso por una zona ilegal y ya no
                // puedo mover").
                if (valido && completo) gesto.libre = false;
                if (valido || gesto.libre) {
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
                    if (completo && valido) gesto.ultimoConfirmado = candidato;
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
            // ── Un segundo dedo es la CÁMARA, no el trazo ─────────────────
            // Reportado: al girar la cámara con dos dedos el trazo se movía
            // con ella. El primer dedo, dentro del área, ya había agarrado el
            // trazo, y como su píxel apunta a otro sitio del suelo mientras
            // el mapa gira (o se acerca), el trazo lo seguía. Si llega otro
            // dedo, el trazo vuelve a donde estaba y el gesto es de la
            // cámara; y un toque que no es el primero, o un botón que no es
            // el principal (el derecho gira la cámara), nunca lo agarra.
            if (gesto) {
                if (ev.pointerId === gesto.pointerId) return;
                lienzo.releasePointerCapture?.(gesto.pointerId);
                setVertices(gesto.verticesBase);
                setPilaDeshacerTrazo((p) => p.slice(0, -1));
                gesto = null;
                setArrastrandoTrazo(false);
                return;
            }
            if (!ev.isPrimary || ev.button !== 0) return;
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
                // Ya estaba en un lugar inválido: libre hasta salir de él.
                libre: !verticesValidos(mapa, verticesRef.current, { completo: true }),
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
            if (gesto.aplicado && !gesto.libre && !verticesValidos(mapa, gesto.aplicado, { completo: true })) {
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
                const valido = verticesValidos(mapa, candidato, { completo });
                if (valido && completo) gesto.libre = false;
                if (valido || gesto.libre) {
                    gesto.bloqueado = false;
                    setVertices(candidato);
                    // La rejilla gira con el MISMO delta, para que quede como
                    // una sola pieza rígida con el contorno — ver el
                    // comentario junto a `anguloRejillaTrazo`.
                    setAnguloRejillaTrazo(gesto.anguloRejillaBase + deltaAngulo);
                    // Lo que está PUESTO ahora — lo comprueba completo el cierre
                    // del gesto (`alSoltar`), igual que en "Mover".
                    gesto.aplicado = candidato;
                    if (completo && valido) {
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
            // Segundo dedo = cámara: el trazo vuelve a donde estaba (ver el
            // porqué en "Mover").
            if (gesto) {
                if (ev.pointerId === gesto.pointerId) return;
                lienzo.releasePointerCapture?.(gesto.pointerId);
                setVertices(gesto.verticesBase);
                setAnguloRejillaTrazo(gesto.anguloRejillaBase);
                setPilaDeshacerTrazo((p) => p.slice(0, -1));
                gesto = null;
                setArrastrandoTrazo(false);
                return;
            }
            if (!ev.isPrimary || ev.button !== 0) return;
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
                // Mismo criterio que "Mover": inválido de entrada, libre.
                libre: !verticesValidos(mapa, verticesRef.current, { completo: true }),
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
            if (gesto.aplicado && !gesto.libre && !verticesValidos(mapa, gesto.aplicado, { completo: true })) {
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
            // Segundo dedo = cámara: la rejilla vuelve a su ángulo (ver el
            // porqué en "Mover").
            if (gesto) {
                if (ev.pointerId === gesto.pointerId) return;
                lienzo.releasePointerCapture?.(gesto.pointerId);
                setAnguloRejillaTrazo(gesto.anguloBase);
                quitarChip();
                setPilaDeshacerTrazo((p) => p.slice(0, -1));
                gesto = null;
                setArrastrandoTrazo(false);
                return;
            }
            if (!ev.isPrimary || ev.button !== 0) return;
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
    // ── La lectura y el alfiler de lo buscado, que no estorben ───────────
    // La ✕ de la lectura quita las dos cosas. El alfiler, además, se va solo
    // al salir de la vista: moverse lejos lo dejaba colgado en un sitio que
    // ya no se estaba mirando.
    // La × de la tarjeta solo la CIERRA: su chincheta se queda (pedido: "la
    // tacha de la tarjeta solo la cierra; el punto se borra con SU tacha o
    // quitando todas").
    const quitarPunto = () => { setReadout(null); setMarker(null); };
    useEffect(() => {
        const map = mapaListo;
        if (!map || !marker) return undefined;
        const alParar = () => {
            const p = map.project(marker);
            const lienzo = map.getCanvas();
            const margen = 24;
            const w = lienzo.clientWidth; const h = lienzo.clientHeight;
            if (p.x < -margen || p.y < -margen || p.x > w + margen || p.y > h + margen) setMarker(null);
        };
        map.on('moveend', alParar);
        return () => map.off('moveend', alParar);
    }, [mapaListo, marker]);

    // El texto del punto, el mismo para Copiar y Compartir: cada dato con su
    // nombre (antes eran números sueltos que quien los recibía no sabía leer)
    // y el enlace para abrirlo en un mapa.
    const enlaceDelPunto = (r) => `https://www.google.com/maps?q=${r.y.toFixed(6)},${r.x.toFixed(6)}`;
    const textoDelPunto = (r) => {
        const lineas = [r.lugar ? `Punto cerca de ${r.lugar}` : 'Punto en el mapa'];
        lineas.push(`Coordenadas: ${r.y.toFixed(6)}, ${r.x.toFixed(6)}`);
        if (r.elev != null) lineas.push(`Elevación: ${r.elev.toFixed(2)} m sobre el nivel del mar`);
        // `false` = capa apagada, no un dato real — no suma línea, igual
        // que `undefined`/`null` (ver el porqué junto a `dosel: false` más
        // arriba).
        if (typeof r.dosel === 'number') {
            lineas.push(r.dosel > 0 ? `Vegetación: árboles de ${r.dosel.toFixed(1)} m de alto` : 'Vegetación: sin árboles en el punto');
        }
        for (const ra of Array.isArray(r.raster) ? r.raster : []) {
            if (ra.valor != null) lineas.push(`${ra.dim.label}: ${ra.valor.toFixed(1)} ${ra.dim.unidad}`);
        }
        return lineas.join('\n');
    };

    const handleCopiar = async () => {
        if (!readout) return;
        const texto = `${textoDelPunto(readout)}\nVer en el mapa: ${enlaceDelPunto(readout)}`;
        try {
            await navigator.clipboard.writeText(texto);
            presentToast({ message: 'Datos del punto copiados, con su enlace al mapa', duration: 1800, position: 'top', color: 'success', ...AVISO_DESCARTABLE });
        } catch {
            // Clipboard API puede fallar por permisos (sobre todo en iOS
            // fuera de un gesto directo del usuario, o en http sin TLS) —
            // se avisa en vez de fallar en silencio, el usuario puede
            // copiarlos a mano de los chips.
            presentToast({ message: 'No se pudo copiar. Anota los datos de los chips.', duration: 2600, position: 'top', color: 'warning', ...AVISO_DESCARTABLE });
        }
    };

    // "Compartir": la hoja nativa del sistema donde hay Web Share; donde no
    // (escritorio), copia el mismo texto con su enlace, listo para pegar. El
    // enlace de Google Maps hace que quien lo reciba pueda abrirlo directo.
    const handleCompartir = async () => {
        if (!readout) return;
        if (!navigator.share) { handleCopiar(); return; }
        try {
            await navigator.share({ title: 'Punto en el mapa', text: textoDelPunto(readout), url: enlaceDelPunto(readout) });
        } catch {
            // AbortError si el usuario cierra la hoja de compartir sin
            // elegir nada — no es un error real, no hace falta avisar.
        }
    };

    // Menú de capas de datos: una HOJA que se queda abierta (CapasDatosHoja),
    // ya no el action sheet nativo. Ese se cerraba en cada toque y la
    // opacidad iba a escalones con dos botones; ahora se eligen varias capas
    // y la opacidad va con el deslizador de ola, sin cerrarse (pedido).
    const [capasAbierta, setCapasAbierta] = useState(false);
    const abrirCapasDatos = () => setCapasAbierta(true);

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
    // Un negocio se busca para llegar a SU puerta: z 17.5, donde ya se lee
    // su nombre en el mapa (los rótulos del DENUE salen desde z 16).
    // Y el alfiler en el punto exacto de lo que se buscó: entre cientos de
    // negocios su rótulo puede perder la colisión con los vecinos y no verse
    // (visto con «Car Wash Anita» en Progreso). Se quita con la ✕ de la
    // lectura o al salir de la vista.
    const handleSeleccionarLugar = ({ lng, lat, tipo }) => {
        mapaRef.current?.flyTo({ center: [lng, lat], zoom: tipo === 'negocio' ? 17.5 : 14, essential: true });
        setMarker([lng, lat]);
        setLugaresElegidos((n) => n + 1);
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
            {!mapaSoltado && <MapView
                key={generacionMapa}
                onReintentar={() => {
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
                    ?? ubicacionGuardada ?? centroDelPerfil ?? YUCATAN_CENTER}
                // El zoom va con lo que se está mirando: tu punto exacto
                // pide ver el terreno (16), y un municipio entero pide
                // verlo entero (12) — con 11 se quedaba en una escala que
                // no era ni una cosa ni la otra.
                zoom={vistaGuardada && !puntoPendiente
                    ? vistaGuardada.zoom
                    : (puntoPendiente ? 16 : ubicacionGuardada ? 15 : (centroDelPerfil ? 12 : 8))}
                minZoom={7}
                pitch={vistaGuardada?.pitch ?? 55}
                bearing={vistaGuardada?.bearing ?? -18}
                maxBounds={YUCATAN_BOUNDS}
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
                onGeolocalizado={alGeolocalizar}
                onAbrirBuscador={() => setBuscadorAbierto(true)}
                ocultarControlesExtra={limpiarEnDibujo}
                enDibujo={modoDibujo}
                // Sin esquinas todavía no hay nada que perder: el buscador
                // sirve para llegar al terreno (la guía lo enseña).
                buscadorEnDibujo={modoDibujo && vertices.length === 0}
                topeTrazado={topeParaControles}
                marker={marker}
                chinchetasRef={chinchetasRef}
                puntoActual={readout ? [readout.x, readout.y] : null}
                onElegirPunto={(ll) => leerPunto(ll.lng, ll.lat)}
                // Trazando: el polígono en curso. MIRANDO una parcela
                // guardada: su contorno, ya cerrado y como ÁREA (sin las
                // esquinas numeradas ni sus rótulos — esos son andamio de
                // captura, y aquí la parcela ya existe).
                dibujo={modoDibujo || vertices.length ? vertices : verticesVista}
                dibujoCerrado={dibujoCerrado || Boolean(verticesVista)}
                // Con el asistente abierto la parcela YA está trazada: los
                // rótulos de captura ("1 Aquí empecé", números, largos de
                // lado) se encimaban con la rejilla y el equipo en el mapa
                // chico del móvil (medido: 11 rótulos encimados).
                dibujoSoloArea={(!modoDibujo && Boolean(verticesVista)) || formAbierto}
                dibujoSinRotulos={formAbierto}
                callarPuntosDeInteres={formAbierto}
                // Encuadrar a la parcela que se viene a mirar. `encuadrarA`
                // se aplica una sola vez, cuando la caja ya tiene tamaño de
                // verdad (ver MapView.jsx), así que no pelea con el paneo
                // del usuario después.
                encuadrarA={!modoDibujo && encuadre.id === parcelaVista?.id ? verticesVista : null}
                encuadreClave={encuadre.n}
                encuadreMargen={0.35}
                encuadreZoomMax={19}
                // Todo lo calculado de esa parcela, encima: tubería, pozo,
                // bomba, controlador, paneles, emisores. Es el MISMO
                // `trazado` que la lista ya trae normalizado (y que con
                // varias zonas el backend funde en una sola colección, ver
                // gis/routes.py::_trazado_de_zonas), así que no hace falta
                // otra petición.
                trazadoRiego={!modoDibujo ? (parcelaVista?.trazadoVigente ?? parcelaVista?.trazadoPrevio ?? null) : null}
                misParcelas={misParcelasGeo}
                contornosParcelas={contornosGeo}
                parcelaVistaId={!modoDibujo ? idParcelaVista : null}
                parcelaVistaNombre={parcelaVista?.nombre ?? ''}
                // "Mis parcelas" va en la columna DERECHA del mapa (con
                // ubicación, capas, vegetación), no en el hub de abajo a la
                // izquierda, que es solo para créditos. Solo si hay alguna y
                // no se está trazando: saltar a mitad de un trazo lo tiraría.
                onIrAMisParcelas={!modoDibujo && misParcelasLista.length > 0 ? irAMisParcelas : null}
                onParcelaTocada={verParcelaEnMapa}
                dibujoInvalido={trazadoInvalido || trazadoEnorme || Boolean(trazadoEncimado) || Boolean(trazadoSobreCiudad)}
                dibujoCerrable={vertices.length >= 3 && !trazadoInvalido && !trazadoEnorme && !trazadoEncimado && !trazadoSobreCiudad}
                zonasConflicto={trazadoSobreCiudad?.zonas ?? null}
                onReady={handleReady}
                onCreado={setMapaCreado}
                onClick={handleClick}
                style={{ position: 'absolute', inset: 0 }}
                portalDestino={destinoPintor}
                // Mientras el pintor está activo (`destinoPintor` no nulo),
                // estos cuatro vienen de lo último que PintorMecates.jsx
                // reportó (`onCapasCambian`, ver más arriba) — fuera de ahí,
                // el mapa normal no tiene reparto de mecates que pintar.
                // Con el pintor activo mandan sus capas; mirando una
                // parcela guardada, las de ella; fuera de los dos casos, el
                // mapa grande no tiene reparto que pintar.
                // El `!modoDibujo` importa: entre entrar en modo dibujo y
                // que el pintor monte sus capas, `destinoPintor` todavía es
                // null — sin el guardia, en ese hueco se colaban los
                // mecates de la parcela que se estaba MIRANDO encima del
                // trazo nuevo.
                celdasPintadas={destinoPintor
                    ? (capasPintor?.celdasPintadas ?? null)
                    : (modoDibujo ? null : celdasVista)}
                rejilla={destinoPintor
                    ? (capasPintor?.rejilla ?? null)
                    : (modoDibujo ? null : rejillaVista)}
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
            />}

            {/* Los chips y el panel de trazado ocupan la MISMA franja
                inferior, así que se excluyen: en modo dibujo manda el panel. */}
            {/* La franja de ARRIBA: la lectura y "Marcar parcela" en la MISMA
                fila; si la lectura no cabe entera al lado, el botón baja a la
                segunda fila (la del buscador), a la derecha (MapPage.css). */}
            {!modoDibujo && (
            <FranjaMapa>
                <CoordinateChips
                    readout={readout}
                    onCopiar={handleCopiar}
                    onCompartir={handleCompartir}
                    onCerrar={quitarPunto}
                />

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
            {/* "Marcar parcela" se queda aunque haya una parcela a la vista:
                esconderlo dejaría sin poder trazar la parcela de al lado. La
                barra de la que se mira va centrada arriba, no en este rincón. */}
                <PiezaFranja className="map-accion-crear-caja">
                    <Boton
                        className="map-accion-crear"
                        tam="sm"
                        icono={createOutline}
                        data-chispa
                        onClick={entrarEnDibujo}
                        aria-label="Marcar parcela"
                    >
                        Marcar<span className="map-accion-crear__resto"> parcela</span>
                    </Boton>
                </PiezaFranja>
            </FranjaMapa>
            )}

            {/* ── La parcela que se está mirando ─────────────────────────
                Dice CUÁL es (en el mapa del estado, una mancha de mecates
                sin nombre no se sabe de quién es) y da las dos salidas:
                volver a su detalle, o dejar el mapa limpio.

                "Ver más información" y no "Ver detalles": es el mismo
                nombre que lleva el botón de la tarjeta en Mis Parcelas
                —pedido explícito— así que los dos caminos al mismo sitio
                se llaman igual. */}
            {!modoDibujo && parcelaVista && tarjetaAbierta && (
                <div className="map-parcela-vista">
                    <div className="map-parcela-vista__nombre">
                        <IonIcon icon={mapOutline} aria-hidden="true" />
                        <span>{parcelaVista.nombre}</span>
                        <Boton
                            className="map-parcela-vista__cerrar"
                            variante="claro"
                            tam="sm"
                            icono={closeOutline}
                            aria-label="Cerrar"
                            onClick={() => setTarjetaAbierta(false)}
                        />
                    </div>
                    {/* ── Y si no hay nada que dibujar, decirlo ──────────
                        Reportado: "sale puntos, pero no sale geometría, o sea
                        tuberías, cálculo, etc.". En la parcela de la captura
                        era CIERTO y no era un fallo del mapa: comprobado en la
                        base, ese borrador no tiene ni una celda ni proyecto —
                        no hay tubería que pintar porque no se ha calculado.
                        Pero el mapa no lo decía: enseñaba el contorno y ya, y
                        desde fuera eso se lee como "se perdió el dibujo".
                        Así que se distingue "no hay" de "falló". */}
                    {!parcelaVista.trazadoVigente && (
                        <p className="map-parcela-vista__nota">
                            {parcelaVista.trazadoPrevio
                                ? 'Sin calcular: se ven tu pozo y la tubería que marcaste; la bomba, los paneles y los emisores salen al calcular.'
                                : parcelaVista.celdas && Object.keys(parcelaVista.celdas).length
                                ? 'Sin calcular: por eso no se ven tuberías ni equipo.'
                                : 'Solo el trazo: aún no se reparten mecates ni se calcula.'}
                        </p>
                    )}
                    <div className="map-parcela-vista__acciones">
                        <Boton
                            tam="sm"
                            iconoFin={chevronForwardOutline}
                            onClick={() => {
                                pedirAbrirDetalle(String(parcelaVista.id).split('-').pop());
                                router.push('/Parcelas', 'back');
                            }}
                        >
                            Ver más información
                        </Boton>
                    </div>
                </div>
            )}

            {bienvenida && mapaListo && mapaALaVista && !modoDibujo && !formAbierto && (
                <Bienvenida
                    onTerminar={() => setBienvenida(false)}
                    onEmpezar={() => { setBienvenida(false); entrarEnDibujo(); setTutorialPedido(true); }}
                />
            )}

            {/* Consejos si te quedas sin hacer nada (CONSEJO_INACTIVO_MS). */}
            {/* Nunca a la vez que la del trazo ni con el asistente abierto:
                comparten la animación de gota y dos montadas daban dos
                tarjetas y un salto raro (reportado). */}
            {!modoDibujo && !formAbierto && (mapaListo || mapaCreado) && (
                <GotaAyuda
                    mapa={mapaListo || mapaCreado}
                    // Estilo de consejo (bombilla, neutro), no de alerta.
                    modo={consejoMapa.activo ? 'consejo' : null}
                    clave={`mapa-${consejoMapa.n}`}
                    titulo="¿Por dónde empiezo?"
                    tituloConsejo="Consejos"
                    etiqueta="Ver consejos para empezar"
                    bajoHud
                    carrusel={consejosMapa}
                    inicioCarrusel={consejoIndice}
                    // Repetir la bienvenida (la mascota y las zonas).
                    onGuia={() => setBienvenida(true)}
                />
            )}

            {/* El tutorial guiado del trazo (la mano), o su botón para
                repetirlo. */}
            {topeGuia && (
                <TopeGuia
                    limite={topeGuia}
                    onCerrar={() => { cerrarAvisosFijos(); setTopeGuia(null); }}
                    onVer={() => {
                        cerrarAvisosFijos();
                        setTopeGuia(null);
                        salirDeDibujo();
                        router.push('/Parcelas', 'forward');
                    }}
                />
            )}
            {felicitar && (
                <FelicitacionGuia
                    onCerrar={() => { cerrarAvisosFijos(); setFelicitar(null); }}
                    onVer={() => {
                        cerrarAvisosFijos();
                        if (felicitar.id) {
                            // La guía sigue en el detalle: calcular y su resultado.
                            pedirGuiaDetalle(felicitar.id);
                            pedirAbrirDetalle(felicitar.id);
                        }
                        setFelicitar(null);
                        router.push('/Parcelas', 'forward');
                    }}
                />
            )}
            {modoDibujo && mapaListo && !formAbierto && (tutorialActivo
                ? (
                    <TutorialTrazo
                        mapa={mapaListo}
                        vertices={vertices}
                        cerrado={dibujoCerrado}
                        presetElegido={presetElegido}
                        moviendo={moviendoTrazo}
                        rotando={rotandoTrazo}
                        sitioMalo={sitioMalo}
                        etapaUbicacion={etapaUbicacion}
                        resultadoUbicacion={resultadoUbicacion}
                        lugaresElegidos={lugaresElegidos}
                        revisarLugar={revisarLugar}
                        vistaEstado={{ center: YUCATAN_CENTER, zoom: 8 }}
                        onBuscar={() => setBuscadorAbierto(true)}
                        invalido={trazadoInvalido}
                        enorme={trazadoEnorme}
                        encimaDe={trazadoEncimado?.nombre ?? null}
                        sobreCiudad={trazadoSobreCiudad?.texto ?? null}
                        revisando={sueloRevisando}
                        onTerminar={terminarTutorial}
                        // Empezar limpio: el trazo de antes queda en la pila
                        // de deshacer (se recupera después con Deshacer).
                        onLimpiar={() => {
                            registrarEstadoAnteriorTrazo();
                            setVertices([]);
                            setDibujoCerrado(false);
                            setPresetElegido(null);
                            setMoviendoTrazo(false);
                            setRotandoTrazo(false);
                            setAjustandoRejilla(false);
                        }}
                    />
                )
                : <BotonTutorial mapa={mapaListo} onIniciar={() => setTutorialPedido(true)} />)}

            {modoDibujo && (
                <TrazadoPanel
                    mapa={mapaListo}
                    vertices={vertices}
                    sugerenciaUbicacion={sugerenciaUbicacion}
                    cerrado={dibujoCerrado}
                    invalido={trazadoInvalido}
                    encimaDe={trazadoEncimado?.nombre ?? null}
                    sobreCiudad={trazadoSobreCiudad?.texto ?? null}
                    avisosSitio={avisosSitio}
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
                        // Llegar a «Dimensionar» es acabar el tutorial.
                        if (tutorialActivo) terminarTutorial(true);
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
                    onGuiar={() => setTutorialPedido(true)}
                />
            )}

            <NuevaParcelaModal
                isOpen={formAbierto}
                vertices={vertices}
                anguloRejilla={anguloRejillaTrazo}
                parcelaExistente={parcelaEnEdicion}
                pasoInicial={pozoAMover ? 4 : pasoEdicion}
                zonaInicial={pozoAMover?.numeroZona ?? 1}
                onGuardar={handleGuardarParcela}
                // Cancelar el formulario NO tira el trazado: se vuelve al mapa
                // con el polígono puesto para poder ajustarlo. Perder el dibujo
                // por cerrar un modal sería un castigo desproporcionado.
                onCancelar={() => setFormAbierto(false)}
                // La X del asistente: cerrarlo Y salir del trazado de una
                // vez, de vuelta al mapa (pedido: "cerrarlos completamente
                // sin tener que pasar por el modal").
                onSalirDelTodo={() => { setFormAbierto(false); salirDeDibujo(); }}
                // Espejo real del mapa principal para PintorMecates.jsx — ver
                // el comentario grande junto a `destinoPintor` más arriba.
                mapa={mapaListo}
                guiado={guiarAsistente}
                onSaltarGuia={() => setGuiarAsistente(false)}
                onGuiar={() => setGuiarAsistente(true)}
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
            {/* 2026-10-02: se OCULTA al trazar y con el asistente abierto
                (pedido: "solo cuando el mapa está en modo ver"). La
                atribución sigue a un toque en cuanto se sale del trazado,
                que es un modo pasajero; por CSS, sin desmontar el IonFab. */}
            <IonFab
                ref={creditosFabRef}
                vertical="bottom"
                horizontal="start"
                slot="fixed"
                className={`map-fab-stack${modoDibujo || formAbierto ? ' map-creditos--oculto' : ''}`}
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
            {/* Qué está trayendo el mapa, abajo a la izquierda. Va AQUÍ y no
                en un portal como los avisos: así se coloca contra el mapa
                —raíl de escritorio y barras ya descontados— y no existe
                fuera de esta pantalla. Ver components/EstadoCargaMapa.jsx.
                Se monta siempre (él decide si hay algo que decir): montarlo
                solo cuando ya hay carga llegaría tarde a enterarse. */}
            <EstadoCargaMapa />
            {/* Modo a pie (utils/modoSuelo.js): DESACTIVADO, ver MODO_A_PIE. */}
            {MODO_A_PIE && <ControlesSuelo mapa={mapaListo} habilitado={!modoDibujo} />}
            <div className="leyendas-mapa">
                {/* Autocontrolada: se suscribe directo a rasterCapaEstilo.js
                    y decide sola si mostrarse, salvo en modo dibujo. */}
                {/* Un grupo: cuando una se pliega, la otra se entera y viaja a
                    su nuevo sitio en vez de saltar. */}
                <LayoutGroup id="leyendas">
                    {!modoDibujo && <LeyendaRaster />}
                    {/* Vegetación y suelo (rayas y puntos) a la vez: una tarjeta con las dos. */}
                    {(mostrarDosel || baseLayer !== BASE_LAYERS.SATELITE) && !modoDibujo && (
                        <LeyendaVegetacion conVegetacion={Boolean(mostrarDosel)} conSuelo={baseLayer !== BASE_LAYERS.SATELITE} />
                    )}
                </LayoutGroup>
            </div>
            <CreditosMapaModal
                isOpen={creditos}
                onDidDismiss={() => setCreditos(false)}
                baseLayer={baseLayer}
            />
            <MapaBuscadorModal
                isOpen={buscadorAbierto}
                onDidDismiss={() => setBuscadorAbierto(false)}
                guiado={tutorialActivo}
                onSeleccionar={handleSeleccionarLugar}
                centro={() => mapaRef.current?.getCenter()}
            />

            {aviso && <AvisoModal isOpen onDidDismiss={() => setAviso(null)} {...AVISOS[aviso]} />}
            <CapasDatosHoja abierta={capasAbierta} onCerrar={() => setCapasAbierta(false)} />

            {/* (la sugerencia de ubicación del trazado vive en TrazadoPanel) */}
            {/* La pregunta de la ubicación: aquí, una vez, y sin volver si
                dice que no (components/PreguntaUbicacion.jsx). */}
            <PreguntaUbicacion
                mapaListo={Boolean(mapaListo)}
                onPunto={(p) => mapaListo?.flyTo({ center: p, zoom: 16, duration: 900 })}
            />
        </AppLayout>
    );
};

export default MapPage;
