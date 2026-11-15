import { useRouter } from '../utils/enrutador';
import { useRef, useState } from 'react';
import { IonIcon, useIonActionSheet, useIonAlert } from '@ionic/react';
import Boton from './bits/Boton';
import CountUp from './bits/CountUp';
import WarmTooltip from './bits/WarmTooltip';
import './MecateCard.css';
import SpringCheck from './bits/SpringCheck';
import SpotlightCard from './bits/SpotlightCard';
import BorderGlow from './bits/BorderGlow';
import {
    waterOutline,
    chevronForwardOutline,
    sunnyOutline,
    gridOutline,
    expandOutline,
    squareOutline,
    locationOutline,
    ellipsisVertical,
    cashOutline,
    alertCircleOutline,
    informationCircleOutline,
    layersOutline,
    createOutline,
    resizeOutline,
    trashOutline,
    calculatorOutline,
    navigateOutline,
    mapOutline,
    personAddOutline,
    arrowForward,
} from 'ionicons/icons';
import useVisibleEnPantalla from '../hooks/useVisibleEnPantalla';
import { useSitioParcela } from '../utils/sitioParcela';
import CroquisParcela from './CroquisParcela';
import { colorDeCultivoId } from '../utils/cultivos';
import MecateDetalleModal from './MecateDetalleModal';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { mecatesDe } from '../utils/mecates';
import { puedeDimensionar } from '../utils/dimensionamiento';
import { obtenerCatalogos } from '../utils/catalogos';
import {
    pedirModoEdicion, pedirModoRedimensionar, pedirModoPozo, pedirVerEnMapa, borrarParcelaTrazada,
    restaurarParcelaTrazada, recargarParcelasTrazadas,
} from '../utils/parcelasGuardadas';
import { avisoOk, avisoError } from '../utils/avisos';
import { preguntarPorElPar, fraseDeResultado } from '../utils/confirmarBorradoPar';
import { vistaDeProyecto } from '../utils/parcelasGuardadas';
import { useAuth } from '../context/AuthContext';
import { pedirRegistro } from '../utils/accesoInicial';
import { useEscenario } from '../context/EscenarioContext.jsx';
import { ETIQUETA_ESCENARIO } from '../utils/escenarios';
import IconoCultivo from './IconoCultivo';
import Pastilla from './bits/Pastilla';

// Mecates como en `textoMecates`: con un decimal hasta 10, redondos después.
const redondearMecates = (m2) => {
    const n = mecatesDe(Number(m2) || 0);
    if (!(n > 0)) return null;
    return n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
};

// Hectáreas con los decimales que dicen algo: 0.044 ha, 2.4 ha, 8.68 ha.
const redondearHa = (m2) => {
    const ha = Number(m2) / 10000;
    if (!Number.isFinite(ha) || ha <= 0) return null;
    return Math.round(ha * (ha < 0.1 ? 1000 : 100)) / (ha < 0.1 ? 1000 : 100);
};

const chipsWrap = {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: 4,
    // Encima del degradado de la miniatura (.mc-miniatura::after).
    zIndex: 2,
    display: 'flex',
    flexWrap: 'nowrap',
    gap: 4,
    overflowX: 'auto',
    scrollbarWidth: 'none',
    // Desvanece el último chip contra el borde en vez de cortarlo en seco.
    // Un chip cortado a la mitad parece un fallo de maquetación; uno que se
    // desvanece dice "hay más, desplaza".
    maskImage: 'linear-gradient(to right, #000 calc(100% - 24px), transparent)',
    WebkitMaskImage: 'linear-gradient(to right, #000 calc(100% - 24px), transparent)',
};

// Chip sólido con el color de dominio/estado del proyecto. El texto usa el
// contraste declarado por cada color (blanco fijo se vuelve ilegible sobre los
// tonos claros de la paleta oscura). Ver theme/variables.css.
const solidChip = (color) => ({
    flexShrink: 0,
    '--background': `var(--ion-color-${color})`,
    '--color': `var(--ion-color-${color}-contrast)`,
});

const MecateCard = ({
    parcela,
    // Selección masiva (ver MiParcelasPage.jsx): con `seleccionActiva` la
    // tarjeta enseña su casilla sobre la miniatura, en vez de otra fila de
    // botones que solo haría falta en este modo.
    seleccionActiva = false, seleccionada = false, onAlternarSeleccion,
    // Abrir el detalle de entrada: lo decide la página, no la tarjeta.
    abrirDetalle = false,
    onDetalleCerrado,
}) => {
    // Abierta por el usuario, o porque se pidió desde otra pantalla.
    //
    // La petición NO se lee aquí: la resuelve MiParcelasPage y llega por
    // `abrirDetalle`. La lista se recarga nada más montar la pantalla, así
    // que esta tarjeta se vuelve a crear y cualquier estado suyo se pierde —
    // con la petición dentro, el detalle se abría y se cerraba solo un
    // instante después.
    const [abiertaPorMi, setAbiertaPorMi] = useState(false);
    // Si esta tarjeta llegó a abrir su detalle alguna vez. Ver la guarda del
    // modal, más abajo.
    const [yaSeAbrio, setYaSeAbrio] = useState(false);
    const detalleAbierto = abiertaPorMi || abrirDetalle;
    const setDetalleAbierto = (v) => {
        if (v) setYaSeAbrio(true);
        setAbiertaPorMi(v);
        // Y se avisa arriba para que la petición no vuelva a abrirla en el
        // siguiente render.
        if (!v) onDetalleCerrado?.();
    };
    // El atajo "Calcular" del menú: recalcula sin pasar por Editar/
    // Redimensionar (que llevan al mapa) — se prende justo antes de abrir
    // el detalle y el propio modal lo consume una vez (ver `autoCalcular`
    // en MecateDetalleModal.jsx) para disparar el cálculo apenas abre.
    const [autoCalcular, setAutoCalcular] = useState(false);
    // Abrir el detalle ENFOCADO: en la sección de lo que se tocó (una cifra)
    // o con solo ese cultivo (su chip). Pedido: "si se presiona el chip no
    // abre el modal con la calabaza y su filtro… cards de potencia no lo
    // enfoca en el modal".
    const [enfoque, setEnfoque] = useState(null);
    const abrirEn = (e, enfocar) => {
        e?.stopPropagation?.();
        if (seleccionActiva) return;
        setEnfoque((previo) => ({ ...enfocar, n: (previo?.n ?? 0) + 1 }));
        setDetalleAbierto(true);
    };
    const calcularAhora = () => {
        setAutoCalcular(true);
        setDetalleAbierto(true);
    };
    const [presentActionSheet] = useIonActionSheet();
    // Una SEGUNDA instancia para la hoja de "¿cuál bomba?". Abrirla desde el
    // manejador de la primera, con el mismo hook y mientras la primera se
    // está cerrando, no enseñaba nada: la segunda hoja nunca llegaba al DOM
    // y "Mover el pozo y la bomba" no hacía nada en una parcela de dos
    // zonas (reproducido en navegador). Ahora la acción elegida se guarda
    // y corre cuando la primera hoja TERMINÓ de cerrarse.
    const [presentHojaZonas] = useIonActionSheet();
    const accionPendienteRef = useRef(null);
    const [presentAlert] = useIonAlert();
    const router = useRouter();
    // Puede no existir: las parcelas trazadas en el mapa nacen sin dimensionar.
    const { propuesta } = parcela;
    // ── Una propuesta que dejó de valer NO enseña sus cifras ────────────
    //
    // Antes se enseñaban igual, con un aviso encima ("son lo último que
    // hubo"). Pedido explícito, y con razón: "al momento de editar los
    // pozos los cálculos anteriores se invalidan y ya no deben mostrarse,
    // hasta que ya nuevamente calcule". Una bomba, un CDT y un costo
    // calculados con el pozo en otro sitio no son "lo último que hubo":
    // son un número que ya no describe nada, y puesto en una tarjeta se
    // lee como el presupuesto de la parcela.
    const propuestaVigente = Boolean(propuesta && !propuesta.obsoleta);
    // Qué cambió, para poder decirlo. `entradasCambiaron` cubre pozo,
    // orientación, tubería, zonas, reparto de mecates y cultivos; si no es
    // eso, fue el trazo (lo único que marcaba obsoleto antes).
    const porQueDejoDeValer = propuesta?.entradasCambiaron
        ? 'Cambiaste el pozo, la tubería o el reparto después de este cálculo.'
        : 'El trazo cambió después de este cálculo.';
    // Los números CAMBIAN con la vista (neutro/optimista, preferencia
    // global) — lo estructural de `propuesta` (si existe, si está obsoleta)
    // no. `null` si esta parcela no tiene guardado el escenario que se
    // está pidiendo ver (guardada antes de este cambio, o sin pedirlo).
    const { escenario: vistaEscenario } = useEscenario() ?? {};
    const vista = vistaDeProyecto(propuesta, vistaEscenario);
    // ── Un cálculo hecho y SIN GUARDAR manda sobre lo guardado ─────────
    //
    // Es el más nuevo (guardar lo descarta) y es lo que enseñan el detalle
    // y el mapa grande. La tarjeta decía "Falta calcular" junto a "Tienes
    // un cálculo sin guardar": las dos cosas a la vez, y la primera falsa.
    // Y al invitado le pedía "ábrelo para guardarlo", algo que no puede
    // hacer sin cuenta (reportado con captura).
    const pre = parcela.precalculo;
    const { esInvitado } = useAuth() ?? {};
    const fechaPre = pre?.calculadoEn
        ? new Date(pre.calculadoEn).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })
        : null;

    // Mismo mecanismo que "Marcar parcela" (utils/parcelasGuardadas.js): deja
    // la parcela en una bandera de un solo uso y navega al Mapa, que la
    // consume al entrar y abre el asistente directo en el paso de reparto
    // (el trazo ya existe, no hay nada que dibujar — ver MapPage.jsx).
    // `paso`: en cuál abrir el asistente. El de siempre es el 2 (reparto);
    // "Riego por cultivo" del detalle pide el 3 ("Cómo riegas"), que es
    // donde SÍ se cambia el método — ver MetodoPorCultivoPanel.jsx.
    const irAEditar = (paso = null) => {
        pedirModoEdicion(parcela, paso);
        // 'forward' (no 'root'/'replace'): con esa tripleta el StackManager
        // de Ionic fuerza duration:0 y el outlet nunca cambia la página
        // visible (aunque la pestaña sí se enciende, porque MainTabs la
        // calcula aparte con useLocation()) — así `useAlEntrar` de
        // MapPage nunca dispara y la bandera de edición se queda puesta
        // hasta que el usuario cambia de pestaña a mano. Reportado tal
        // cual: "se queda trabado en Mis Parcelas... debo refrescar".
        // 'forward' es el mismo patrón que SÍ funciona en toda la app
        // (MapPage.jsx, MiResumenPage.jsx, NotificacionesModal.jsx).
        router.push('/map', 'forward');
    };

    // ── Las tres acciones piden confirmación ────────────────────────────
    //
    // Ninguna la pedía, y dos de ellas ni siquiera hacían nada: eran
    // `console.log('Eliminar', id)` — el borrado se veía en la consola del
    // navegador y la parcela seguía ahí.
    //
    // Editar y Redimensionar SACAN de esta pantalla y llevan al mapa, así
    // que se avisa antes: un toque despistado en el menú de tres puntos no
    // debe mudar al usuario de sección.
    // `paso` llega como número desde el detalle (3 = "Cómo riegas") y como
    // el EVENTO del clic desde los botones que la llaman directo, así que
    // se filtra: solo un entero cuenta.
    const editar = (paso) => {
        const pasoPedido = Number.isInteger(paso) ? paso : null;
        // Paso 4 = «Marca tu pozo»: lo pide el aviso "Pozo sin marcar" del
        // detalle, cuando el equipo del mapa es solo un ejemplo.
        const textos = {
            3: ['Cambiar el método de riego',
                `Se abrirá «${parcela.nombre}» en el mapa, en el paso «Cómo `
                + 'riegas», para elegir el método de cada cultivo. El trazo '
                + 'y el reparto no se tocan.', 'Ir al paso 3'],
            4: ['Marcar tu pozo',
                `Se abrirá «${parcela.nombre}» en el mapa, en el paso «Marca `
                + 'tu pozo». Con el pozo en su sitio, la tubería se mide del '
                + 'dibujo en vez de ser un ejemplo. El trazo y el reparto no se '
                + 'tocan.', 'Ir al paso 4'],
        };
        const [header, message, boton] = textos[pasoPedido] ?? ['Editar la parcela',
            `Se abrirá «${parcela.nombre}» en el mapa para cambiar el `
            + 'reparto de mecates. El trazo no se toca.', 'Editar'];
        presentAlert({
            header,
            message,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                { text: boton, handler: () => irAEditar(pasoPedido) },
            ],
        });
    };

    // Redimensionar es lo mismo pero avisando de lo que SÍ se puede perder:
    // mover una esquina cambia qué mecates caen dentro, y los que queden
    // fuera se llevan su cultivo. Decirlo antes evita rehacer el reparto.
    const redimensionar = () => presentAlert({
        header: 'Volver a marcar el terreno',
        message: 'Vas a marcar las esquinas otra vez. Los mecates que queden '
            + 'fuera del trazo nuevo pierden su cultivo, y habrá que volver a '
            + 'dimensionar: el cálculo actual se hizo sobre la superficie de '
            + 'ahora.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Continuar',
                handler: () => {
                    pedirModoRedimensionar(parcela);
                    // Ver el comentario grande en `irAEditar`, arriba.
                    router.push('/map', 'forward');
                },
            },
        ],
    });

    // "Mover el pozo y la bomba" — pedido explícito: vivía como un chip
    // suelto ("chip-mapa chip-mapa--aviso") sobre el mapa del detalle;
    // ahora es una acción más del menú de tres puntos, junto a Editar y
    // Volver a trazar. Con una sola zona (el caso normal) va directo al
    // paso 4; con varias, primero pregunta cuál bomba mover — mismo
    // mecanismo de bandera que `irAEditar`.
    const zonas = parcela.zonas ?? [{ numero: 1 }];
    const irAMoverPozo = (numeroZona) => {
        pedirModoPozo(parcela, numeroZona);
        router.push('/map', 'forward');
    };
    // ── "Verla en el mapa grande" ──────────────────────────────────────
    //
    // El mapa grande nunca había sabido nada de las parcelas guardadas:
    // servía para trazar una nueva y ahí terminaba. Todo lo calculado
    // —reparto de mecates, tubería, pozo, bomba, paneles, emisores— solo se
    // veía en el recuadro de "Ver más información", que es pequeño y está
    // acotado a la propia parcela.
    //
    // Pedido: "el cálculo y la parcela con todos los elementos también debe
    // verse en el mapa grande […] para que él vea su parcela en acción en
    // el mapa". Mismo mecanismo de bandera de un solo uso que las demás
    // acciones de este menú.
    const verEnMapaGrande = () => {
        pedirVerEnMapa(parcela);
        router.push('/map', 'forward');
    };

    const moverPozo = () => {
        if (zonas.length < 2) { irAMoverPozo(1); return; }
        presentHojaZonas({
            header: '¿Cuál bomba deseas mover?',
            buttons: [
                ...zonas.map((z) => ({
                    text: `Zona ${z.numero}`,
                    icon: navigateOutline,
                    handler: () => irAMoverPozo(z.numero),
                })),
                { text: 'Cancelar', role: 'cancel' },
            ],
        });
    };

    // Eliminar va a la PAPELERA, no se borra. El backend ya lo hacía así
    // (soft delete + /restaurar + /permanente) y la pantalla no lo usaba.
    // El mensaje lo dice para que nadie crea que perdió el trabajo, y el
    // aviso deja deshacerlo sin ir a buscar la papelera.
    // ── Y su cálculo, en la misma pregunta ──────────────────────────────
    //
    // El diálogo tenía UN botón destructivo y dejaba el dimensionamiento
    // vivo y huérfano: sin terreno que mirar, pero en la lista de
    // Proyectos y con sus documentos. En la base del piloto había 3 así.
    // Pedido: "una opción para eliminar tanto la parcela como el proyecto
    // calculado de una vez en una sola pasada".
    //
    // Va como segundo botón del MISMO diálogo, no como otra entrada de
    // menú: lo que molestaba era el salto entre menús.
    //
    // Y el "Deshacer" del aviso recupera lo MISMO que se borró — si se fue
    // el par, vuelve el par. Deshacer a medias sería peor que no ofrecerlo.
    const eliminar = async () => {
        const idNumerico = Number(String(parcela.id).split('-').pop());
        const hayCalculo = Boolean(parcela.propuesta?.proyectoId);
        // El invitado no tiene papelera: se borra del todo, con su cálculo.
        if (esInvitado) {
            const { ok } = await preguntarPorElPar(presentAlert, {
                header: '¿Eliminar esta parcela?',
                message: `«${parcela.nombre}»${hayCalculo ? ' y su cálculo' : ''} se borrarán para siempre. No se puede deshacer.`,
                hayPar: false,
                solo: 'Eliminar',
            });
            if (!ok) return;
            try {
                await borrarParcelaTrazada(idNumerico, { conProyecto: true });
                avisoOk(`«${parcela.nombre}» eliminada.`);
                await recargarParcelasTrazadas();
            } catch (e) {
                avisoError(e, 'No se pudo eliminar la parcela.');
            }
            return;
        }
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: '¿Mandar a la papelera?',
            message: `«${parcela.nombre}» dejará de aparecer en tus parcelas. `
                + 'Puedes recuperarla desde la papelera; ahí se borra de verdad.',
            nota: 'Su cálculo guardado se queda, salvo que lo mandes también.',
            hayPar: hayCalculo,
            solo: hayCalculo ? 'Solo la parcela' : 'Mandar a la papelera',
            conPar: 'La parcela y su cálculo',
        });
        if (!ok) return;
        try {
            const r = await borrarParcelaTrazada(idNumerico, { conProyecto: conPar });
            avisoOk(fraseDeResultado({
                verbo: 'a la papelera', cuantas: 1,
                singular: `«${parcela.nombre}»`, plural: 'parcelas',
                pares: r?.proyectos ?? 0,
                parSingular: 'su cálculo', parPlural: 'sus cálculos',
            }), {
                texto: 'Deshacer',
                onClick: async () => {
                    try {
                        await restaurarParcelaTrazada(idNumerico, { conProyecto: conPar });
                        await recargarParcelasTrazadas();
                        avisoOk(conPar ? 'Parcela y cálculo recuperados' : 'Parcela recuperada');
                    } catch (e) {
                        avisoError(e, 'No se pudo recuperar la parcela.');
                    }
                },
            });
            await recargarParcelasTrazadas();
        } catch (e) {
            avisoError(e, 'No se pudo eliminar la parcela.');
        }
    };

    // Lo más urgente del terreno, como chips en la vista previa: solo los de
    // prioridad alta o media, y no los del suelo (la tierra ya tiene su chip).
    const sitioTarjeta = useSitioParcela(parcela);
    const avisosDeLaTarjeta = [...sitioTarjeta.avisos, ...sitioTarjeta.avisos_pozo]
        .filter((a) => a.prioridad !== 'info' && !a.clave.startsWith('suelo'))
        .slice(0, 2);

    // ── La vista previa ─────────────────────────────────────────────────
    //
    // Un croquis 3D en SVG (components/CroquisParcela.jsx), sin mapa: sale al
    // instante y no gasta contextos WebGL. Se dibuja cuando la tarjeta entra
    // a la vista.
    const [refMapa, mapaVisible] = useVisibleEnPantalla({ unaVez: true });

    // Lo que de verdad hay en la parcela, del reparto que manda el backend.
    const cultivosDeLaParcela = (parcela.reparto ?? []).map((c) => ({
        cultivo_id: c.cultivo_id,
        nombre: c.nombre,
        color: colorDeCultivoId(c.cultivo_id),
    }));
    // Los métodos presentes, sin repetir: el de cada cultivo o, si no lo
    // tiene, el de la parcela.
    // Con su NOMBRE ("Aspersión"), no la clave interna ("aspersion"), que
    // es lo que salía en el chip.
    const nombreMetodo = (clave) => (obtenerCatalogos().metodosRiego ?? [])
        .find((m) => m.clave === clave)?.nombre ?? clave;
    const metodosDeLaParcela = [...new Set(
        (parcela.reparto ?? []).map((c) => c.metodo_riego ?? parcela.cicloRiego),
    )].filter(Boolean).map(nombreMetodo);


    const abrirOpciones = () =>
        presentActionSheet({
            header: parcela.nombre,
            buttons: [
                // Recalcular sin pasar por Editar (reparto) ni Volver a
                // trazar (trazo) — pedido explícito: "que no tengamos que
                // pasar por editar o dimensionar". Abre el detalle ya
                // calculando.
                //
                // Deshabilitado si la parcela no tiene ni superficie ni
                // ubicación con qué calcular (`puedeDimensionar`, MISMA
                // función que ya bloquea el botón "Calcular" dentro del
                // detalle) — pedido explícito: "debe salir disable... no
                // podría bypasearse". Sin esto, tocar el atajo abría el
                // modal y no pasaba nada, sin decir por qué.
                {
                    // "Recalcular" cuando ya hay una propuesta guardada:
                    // "Calcular" ahí hace dudar de si se va a hacer algo
                    // nuevo o si es que no se había hecho nunca —y con la
                    // parcela marcada como Dimensionada, lo segundo se lee
                    // como que algo se perdió. Es la misma acción; lo que
                    // cambia es lo que significa según el estado.
                    text: propuesta ? 'Recalcular' : 'Calcular',
                    icon: calculatorOutline,
                    disabled: !puedeDimensionar(parcela), handler: calcularAhora,
                },
                {
                    // Antes de Editar: mirar no cambia nada, y es lo que
                    // más se va a querer hacer de este menú.
                    text: 'Verla en el mapa grande', icon: mapOutline,
                    handler: () => { accionPendienteRef.current = verEnMapaGrande; },
                },
                { text: 'Editar', icon: createOutline, handler: editar },
                { text: 'Volver a trazar', icon: resizeOutline, handler: redimensionar },
                {
                    text: 'Mover el pozo y la bomba', icon: navigateOutline,
                    handler: () => { accionPendienteRef.current = moverPozo; },
                },
                { text: 'Eliminar', icon: trashOutline, role: 'destructive', handler: eliminar },
                { text: 'Cancelar', role: 'cancel' },
            ],
            onDidDismiss: () => {
                const accion = accionPendienteRef.current;
                accionPendienteRef.current = null;
                accion?.();
            },
        });

    // En modo selección la tarjeta ENTERA es la casilla (reportado: "debo
    // ser muy específico de dónde presionar… lo óptimo sería que pasen a
    // disable los tres puntos y ver información"): sus acciones se apagan
    // para que ningún toque abra otra cosa, y cualquier punto de la tarjeta
    // la marca o desmarca.
    const verMas = (
        <Boton variante="secundario" tam="sm" iconoFin={chevronForwardOutline} disabled={seleccionActiva} onClick={() => setDetalleAbierto(true)}>
            Ver más información
        </Boton>
    );

    return (
        // SpotlightCard (bits/): la luz que sigue al cursor o al dedo, como
        // capa DENTRO de la tarjeta — el minimapa no se vuelve a montar.
        <SpotlightCard
            as="article"
            className={`mc-tarjeta${seleccionActiva ? ' mc-tarjeta--seleccion' : ''}${seleccionActiva && seleccionada ? ' mc-tarjeta--marcada' : ''}`}
            // Fuera del modo selección, tocar la tarjeta (no un botón suyo)
            // abre su detalle: tocarla no hacía nada (reportado: "que al
            // presionar algo interactúe").
            onClick={seleccionActiva ? () => onAlternarSeleccion?.() : (e) => {
                if (e.target.closest('button, a, input, ion-button, [role="button"], [role="menu"], .mc-miniatura')) return;
                setDetalleAbierto(true);
            }}
            aria-pressed={seleccionActiva ? Boolean(seleccionada) : undefined}
        >
            <div
                className={`mc-miniatura${seleccionActiva ? ' mc-miniatura--seleccion' : ''}`}
                ref={refMapa}
                // En modo selección, TODA la miniatura marca/desmarca — no
                // solo la casilla de la esquina. Reportado tal cual: "debo
                // ser exacto en presionar un check... son elementos grandes,
                // son cartas". La casilla sigue siendo lo que lee un lector
                // de pantalla y lo que se enfoca con teclado.
            >
                {/* Esqueleto mientras se dibuja, la imagen con un fundido al
                    llegar, y el hueco quieto si no salió. (Antes un
                    RefineFrame pixelado que se afinaba: se veía raro y ajeno
                    al resto de la app — reportado.) */}
                {/* El croquis 3D (CroquisParcela.jsx): al instante y sin mapa
                    —el mapa solo existe en "Ver más información"—. Se dibuja
                    cuando la tarjeta entra a la vista. */}
                {mapaVisible && parcela.vertices?.length >= 3
                    ? <CroquisParcela parcela={parcela} className="mc-miniatura__croquis" />
                    : <div className="mc-miniatura__espera" aria-hidden="true" />}
                {seleccionActiva && (
                    // `stopPropagation`: sin esto, tocar la casilla alterna
                    // dos veces (la suya y la de la miniatura) y no responde.
                    <div className="mc-miniatura__casilla" onClick={(e) => e.stopPropagation()}>
                        <SpringCheck
                            checked={seleccionada}
                            onIonChange={onAlternarSeleccion}
                            aria-label={`Seleccionar ${parcela.nombre}`}
                        />
                    </div>
                )}
                {/* "Parcela 536", no "#536": su folio, el que sirve para
                    nombrarla al pedir ayuda. */}
                <span className="mc-miniatura__folio" title="Número de parcela">
                    Parcela {parcela.id.split('-')[1]}
                </span>
                <div className="mc-chips" style={chipsWrap}>
                    {/* TODOS los cultivos, no solo el dominante, con el color
                        del catálogo — el mismo que pinta sus mecates en la
                        miniatura. */}
                    {cultivosDeLaParcela.map((c) => (
                        <Pastilla
                            key={c.cultivo_id}
                            onClick={(e) => abrirEn(e, { cultivoId: c.cultivo_id, cultivo: c.nombre, seccion: 'Cultivos' })}
                            aria-label={`${c.nombre}: ver solo este cultivo en el detalle`}
                            style={{
                                flexShrink: 0,
                                '--background': c.color,
                                '--color': '#fff',
                            }}
                        >
                            {/* El icono en una pastilla blanca: sobre el color
                                del chip un dibujo a color no se lee. */}
                            <span style={{
                                display: 'inline-flex', background: '#fff', borderRadius: 999,
                                padding: 2, marginInlineEnd: 6,
                            }}
                            >
                                <IconoCultivo nombre={c.nombre} tam={14} />
                            </span>
                            {c.nombre}
                        </Pastilla>
                    ))}
                    {/* UN chip de riego, no uno por método: con tres cultivos
                        y dos métodos la fila se cortaba. El desglose está en
                        el detalle. */}
                    {metodosDeLaParcela.length > 0 && (
                        // Fondo oscuro con alfa: el chip blanco sobre una miniatura clara
                        // (o todavía sin dibujar) no se leía.
                        <Pastilla style={{ flexShrink: 0, '--background': 'color-mix(in srgb, black 55%, transparent)', '--color': '#fff' }}>
                            <IonIcon icon={waterOutline} style={{ color: '#fff' }} aria-hidden="true" />
                            {metodosDeLaParcela.length === 1
                                    ? metodosDeLaParcela[0]
                                    : `${metodosDeLaParcela.length} riegos`}
                        </Pastilla>
                    )}
                    {/* Lo que dicen los mapas del terreno (aproximado): la tierra
                        con la que se calcula y, si hay, lo más urgente. Abre el
                        detalle, donde está «Tu terreno» completo. */}
                    {parcela.textura_efectiva && (
                        <Pastilla
                            onClick={(e) => abrirEn(e, { seccion: 'Tu terreno' })}
                            aria-label="Tu tierra: ver más en el detalle"
                            style={{ flexShrink: 0, '--background': 'color-mix(in srgb, black 55%, transparent)', '--color': '#fff' }}
                        >
                            <IonIcon icon={layersOutline} style={{ color: '#fff' }} aria-hidden="true" />
                            {parcela.textura_efectiva.nombre}
                            {parcela.textura_efectiva.origen === 'mapa' ? ' (auto)' : ''}
                        </Pastilla>
                    )}
                    {avisosDeLaTarjeta.map((a) => (
                        <Pastilla
                            key={a.clave}
                            onClick={(e) => abrirEn(e, { seccion: 'Tu terreno' })}
                            aria-label={`${a.titulo}: ver más en el detalle`}
                            style={{ flexShrink: 0, '--background': 'color-mix(in srgb, black 55%, transparent)', '--color': '#fff' }}
                        >
                            <IonIcon icon={a.prioridad === 'alta' ? alertCircleOutline : informationCircleOutline} style={{ color: '#fff' }} aria-hidden="true" />
                            {a.titulo}
                        </Pastilla>
                    ))}
                    <Pastilla style={solidChip(estadoProyectoColor[parcela.estadoProyecto] ?? 'medium')}>
                        {parcela.estadoProyecto}
                    </Pastilla>
                </div>
            </div>

            <header className="mc-cabecera">
                <div className="mc-cabecera__texto">
                    <h3 className="mc-titulo">{parcela.nombre}</h3>
                    <span className="mc-lugar">
                        <IonIcon icon={locationOutline} aria-hidden="true" />
                        {parcela.municipio}
                    </span>
                </div>
                {/* "Verla en el mapa grande", a la vista y no solo en el menú
                    (reportado: "no hay un elemento que me redirija a dicha
                    parcela pero en el mapa grande"). Solo con trazo. */}
                {parcela.vertices?.length >= 3 && (
                    <WarmTooltip content="Ver en el mapa grande">
                        <Boton
                            variante="claro"
                            tam="sm"
                            icono={mapOutline}
                            disabled={seleccionActiva}
                            onClick={verEnMapaGrande}
                            aria-label={`Ver ${parcela.nombre} en el mapa grande`}
                        />
                    </WarmTooltip>
                )}
                <WarmTooltip content="Más opciones">
                    <Boton
                        variante="claro"
                        tam="sm"
                        icono={ellipsisVertical}
                        disabled={seleccionActiva}
                        onClick={abrirOpciones}
                        aria-label={`Más opciones de ${parcela.nombre}`}
                    />
                </WarmTooltip>
            </header>

            <div className="mc-cuerpo">
                {/* Sin cuenta, SIEMPRE y en todos los estados (sin calcular,
                    calculada, con documento): guardar la parcela pide una
                    cuenta. Reportado: la tarjeta solo decía "en «Ver más
                    información»" y, ya con el documento, nada — y dentro no
                    hay ningún "guardar", porque sin cuenta no se puede. */}
                {esInvitado && (
                    <Nota icono={personAddOutline} color="primary" titulo="Crea una cuenta para guardar esta parcela">
                        Sin cuenta se borra cuando caduca tu sesión. Al crearla se queda todo
                        tal como está: no hay que volver a trazar ni a calcular.
                        <span className="mc-nota__accion">
                            <button type="button" className="enlace" onClick={(e) => { e.stopPropagation(); pedirRegistro(); }}>
                                Crear mi cuenta
                                <IonIcon icon={arrowForward} aria-hidden="true" />
                            </button>
                        </span>
                    </Nota>
                )}
                {/* La propuesta puede NO existir: una parcela recién trazada
                    nace medida pero sin dimensionar. Leer `propuesta.*` a
                    pelo dejaba la pantalla ENTERA en blanco. */}
                {pre ? (
                    <>
                        {esInvitado ? (
                            <Nota icono={calculatorOutline} color="primary" titulo="Tu cálculo está listo">
                                {fechaPre && `Del ${fechaPre}. `}Genera tu documento en «Ver más información».
                            </Nota>
                        ) : (
                            <Nota icono={calculatorOutline} color="warning" titulo="Cálculo sin guardar">
                                {fechaPre && `Del ${fechaPre}. `}Guárdalo en «Ver más información» para
                                que quede como la propuesta de esta parcela.
                            </Nota>
                        )}
                        <div className="mc-cifras">
                            <Cifra onEnfocar={abrirEn} rotulo="Potencia FV" valor={pre.potenciaFvKwp} unidad="kWp" />
                            <Cifra onEnfocar={abrirEn}
                                rotulo="Agua al día"
                                valor={pre.deficitM3Dia ? Math.round(pre.deficitM3Dia * 10) / 10 : null}
                                unidad="m³"
                                vacio={<span className="mc-cifra__falta">no sale</span>}
                            />
                            <Cifra onEnfocar={abrirEn} rotulo="Superficie" valor={redondearHa(parcela.areaM2)} unidad="ha" />
                        </div>
                        <div className="mc-pie">
                            <IonIcon icon={cashOutline} className="mc-pie__icono mc-pie__icono--ok" aria-hidden="true" />
                            <span className="mc-pie__texto">
                                {pre.costoMxn != null ? (
                                    <><strong className="mono">${pre.costoMxn.toLocaleString('es-MX')}</strong> MXN <span className="mc-tenue">aprox.</span></>
                                ) : (
                                    <span className="mc-tenue">Sin costo estimado</span>
                                )}
                            </span>
                            {verMas}
                        </div>
                    </>
                ) : propuestaVigente ? (
                    <>
                        {/* El MOTOR cambió después de este cálculo (distinto
                            de `obsoleta`, que es "cambió el terreno"): mismo
                            terreno, otras cuentas, cifras que siguen
                            describiendo la parcela. */}
                        {propuesta.desactualizado && (
                            <Nota icono={alertCircleOutline} color="warning" titulo="Conviene volver a calcular">
                                Recalcular trae los goteros o aspersores de cada zona, el aviso si
                                el pozo queda lejos y el horario de cada turno.
                            </Nota>
                        )}
                        {/* Se pidió un escenario que este proyecto no tiene
                            guardado: las cifras son las del que sí, dicho con
                            todas las letras (ocultarlas hacía creer que el
                            cálculo se había perdido). */}
                        {vista?.esRespaldo && (
                            <Nota icono={alertCircleOutline} color="medium">
                                Abajo van las cifras{' '}
                                <strong>{ETIQUETA_ESCENARIO[vista.escenarioReal] ?? vista.escenarioReal}</strong>
                                , que son las que este proyecto tiene guardadas. Para ver la vista{' '}
                                {ETIQUETA_ESCENARIO[vistaEscenario] ?? vistaEscenario}, recalcula pidiéndola.
                            </Nota>
                        )}
                        <div className="mc-cifras">
                            <Cifra onEnfocar={abrirEn} rotulo="Potencia FV" valor={vista?.potenciaFvKwp} unidad="kWp" />
                            {/* El agua del mes más exigente: lo que el
                                agricultor reconoce de un vistazo y de donde
                                sale todo lo demás. (Aquí decía "Paneles" y
                                repetía la potencia de al lado.) */}
                            <Cifra onEnfocar={abrirEn}
                                rotulo="Agua al día"
                                valor={vista?.deficitM3Dia ? Math.round(vista.deficitM3Dia * 10) / 10 : null}
                                unidad="m³"
                                vacio={<span className="mc-cifra__falta">no sale</span>}
                            />
                            <Cifra onEnfocar={abrirEn} rotulo="Superficie" valor={redondearHa(parcela.areaM2)} unidad="ha" />
                        </div>
                        <div className="mc-pie">
                            <IonIcon icon={cashOutline} className="mc-pie__icono mc-pie__icono--ok" aria-hidden="true" />
                            {/* Puede faltar: una parcela demasiado grande no
                                cierra el arreglo y se guarda sin costo.
                                "aprox." porque es el precio de en medio de
                                los equipos que cumplen, no un presupuesto. */}
                            <span className="mc-pie__texto">
                                {vista?.costoMxn != null ? (
                                    <><strong className="mono">${vista.costoMxn.toLocaleString('es-MX')}</strong> MXN <span className="mc-tenue">aprox.</span></>
                                ) : (
                                    <span className="mc-tenue">Sin costo estimado</span>
                                )}
                            </span>
                            {verMas}
                        </div>
                    </>
                ) : (
                    <>
                        {/* HABÍA un cálculo y dejó de valer: va arriba, o la
                            parcela se leería como "nunca calculada". */}
                        {propuesta?.obsoleta && (
                            <Nota icono={alertCircleOutline} color="warning" titulo="Hay que volver a calcular">
                                {`${porQueDejoDeValer} Las cifras de antes ya no se enseñan porque no describen esta parcela.`}
                            </Nota>
                        )}
                        <div className="mc-cifras">
                            {/* Una cifra por tarjetita (pedido: "divide las áreas
                                en tarjetitas: ha, m² y las demás"). */}
                            <Cifra onEnfocar={abrirEn} rotulo="Superficie" valor={redondearMecates(parcela.areaM2)} unidad="mecates" />
                            <Cifra onEnfocar={abrirEn} rotulo="Hectáreas" valor={redondearHa(parcela.areaM2)} unidad="ha" />
                            <Cifra onEnfocar={abrirEn} rotulo="Metros²" valor={Math.round(parcela.areaM2 ?? 0) || null} unidad="m²" />
                        </div>
                        {/* "Falta" contra "Hay que volver a": una pide hacerlo
                            por primera vez y la otra rehacerlo. */}
                        <div className="mc-pie">
                            <IonIcon icon={cashOutline} className="mc-pie__icono" aria-hidden="true" />
                            <span className="mc-pie__texto mc-tenue">
                                {propuesta?.obsoleta ? 'Sin costo hasta volver a calcular' : 'Falta calcular'}
                            </span>
                            {verMas}
                        </div>
                    </>
                )}
            </div>

            {/* ── El detalle no existe hasta que se abre POR PRIMERA VEZ ──
                El modal mantiene su contenido montado entre aperturas para
                que el mapa no se rehaga (`keepContentsMounted`); sin esta
                guarda, veinte tarjetas serían veinte mapas vivos y más
                contextos de dibujo de los que un navegador concede. */}
            {(detalleAbierto || yaSeAbrio) && (
            <MecateDetalleModal
                parcela={parcela}
                isOpen={detalleAbierto}
                autoCalcular={autoCalcular}
                enfoque={enfoque}
                onDidDismiss={() => { setDetalleAbierto(false); setAutoCalcular(false); setEnfoque(null); }}
                // El MISMO editar del menú de tres puntos, confirmación
                // incluida, sin tener que cerrar y buscar la tarjeta.
                onEditar={(paso) => { setDetalleAbierto(false); editar(paso); }}
            />
            )}
            {/* Marcada en modo selección: el filo de BorderGlow (bits/). */}
            <BorderGlow encendido={seleccionActiva && seleccionada} />
        </SpotlightCard>
    );
};

// Un aviso dentro de la tarjeta: icono tintado + texto.
function Nota({ icono, color, titulo, children }) {
    return (
        // Con su tinte de fondo (los chips tintados del sistema de diseño):
        // suelta en la tarjeta se perdía entre el texto (reportado: "plana").
        <div
            className="mc-nota"
            style={{
                '--mc-nota-c': `var(--tint-${color}-fg, var(--ion-color-${color}))`,
                '--mc-nota-fondo': `var(--tint-${color}, var(--surface-sunken))`,
            }}
        >
            <IonIcon icon={icono} className="mc-nota__icono" aria-hidden="true" />
            <p className="mc-nota__texto">
                {titulo && <strong className="mc-nota__titulo">{titulo} </strong>}
                {children}
            </p>
        </div>
    );
}

// Una cifra de la tarjeta: cuenta hasta su valor (bits/CountUp) o enseña un
// texto ya armado. Sin dato, "Sin dato" SIN unidad.
// La sección del detalle de cada cifra (al tocarla se abre ahí).
const seccionDeCifra = (rotulo) => (/Superficie|Hectáreas|Metros/.test(rotulo) ? 'Parcela' : 'Propuesta de dimensionamiento');

// Cada cifra con su tinte e icono: con el mismo azul las tres de superficie
// se leían como una sola franja (reportado: "les hace falta vida y
// diferenciarse"). El tinte dice QUÉ es, nunca si está bien o mal.
const IDENTIDAD_CIFRA = {
    Superficie: { tinte: 'success', icono: gridOutline },
    Hectáreas: { tinte: 'secondary', icono: expandOutline },
    'Metros²': { tinte: 'primary', icono: squareOutline },
    'Potencia FV': { tinte: 'warning', icono: sunnyOutline },
    'Agua al día': { tinte: 'tertiary', icono: waterOutline },
};

function Cifra({ rotulo, valor, texto, unidad, vacio, onEnfocar }) {
    const { tinte = 'primary', icono = null } = IDENTIDAD_CIFRA[rotulo] ?? {};
    const hay = valor != null && Number.isFinite(Number(valor));
    const Etiqueta = onEnfocar ? 'button' : 'div';
    return (
        <Etiqueta
            {...(onEnfocar ? {
                type: 'button',
                onClick: (e) => onEnfocar(e, { seccion: seccionDeCifra(rotulo) }),
                'aria-label': `${rotulo}: ver en el detalle`,
            } : {})}
            className={`mc-cifra${onEnfocar ? ' mc-cifra--boton' : ''}`}
            style={{ '--mc-cifra-fondo': `var(--tint-${tinte})`, '--mc-cifra-tinta': `var(--tint-${tinte}-fg)` }}
        >
            <p className="mc-cifra__rotulo">
                {icono && <IonIcon icon={icono} className="mc-cifra__icono" aria-hidden="true" />}
                <span className="mc-cifra__rotulo-texto">{rotulo}</span>
            </p>
            <p className="mc-cifra__valor">
                {hay ? <CountUp to={Number(valor)} decimales={String(valor).split('.')[1]?.length ?? 0} />
                    : texto ?? vacio ?? <span className="mc-tenue">Sin dato</span>}
                {hay && unidad && <span className="mc-cifra__unidad"> {unidad}</span>}
            </p>
        </Etiqueta>
    );
}

export default MecateCard;
