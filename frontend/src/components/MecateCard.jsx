import { useEffect, useRef, useState } from 'react';
import {
    IonCard,
    IonCardHeader,
    IonCardTitle,
    IonCardSubtitle,
    IonCardContent,
    IonBadge,
    IonSkeletonText,
    IonNote,
    IonChip,
    IonButton,
    IonIcon,
    IonLabel,
    IonText,
    IonGrid,
    IonRow,
    IonCol,
    IonItem,
    IonCheckbox,
    useIonActionSheet,
    useIonAlert,
    useIonRouter,
} from '@ionic/react';
import {
    waterOutline,
    locationOutline,
    ellipsisVertical,
    cashOutline,
    alertCircleOutline,
    createOutline,
    resizeOutline,
    trashOutline,
    calculatorOutline,
    navigateOutline,
    mapOutline,
} from 'ionicons/icons';
import useVisibleEnPantalla from '../hooks/useVisibleEnPantalla';
import useFirmaVista from '../hooks/useFirmaVista';
import { miniaturaDe, firmaDeParcela } from '../utils/miniaturasParcela';
import { colorDeCultivoId } from '../utils/cultivos';
import MecateDetalleModal from './MecateDetalleModal';
import { estadoProyectoColor } from '../pages/data/mecates.data';
import { textoMecates, textoArea } from '../utils/mecates';
import { puedeDimensionar } from '../utils/dimensionamiento';
import { obtenerCatalogos } from '../utils/catalogos';
import {
    pedirModoEdicion, pedirModoRedimensionar, pedirModoPozo, pedirVerEnMapa, borrarParcelaTrazada,
    restaurarParcelaTrazada, recargarParcelasTrazadas,
} from '../utils/parcelasGuardadas';
import { avisoOk, avisoError } from '../utils/avisos';
import { preguntarPorElPar, fraseDeResultado } from '../utils/confirmarBorradoPar';
import { vistaDeProyecto } from '../utils/parcelasGuardadas';
import { useEscenario } from '../context/EscenarioContext.jsx';
import { ETIQUETA_ESCENARIO } from '../utils/escenarios';
import IconoCultivo from './IconoCultivo';

const mapWrap = { position: 'relative', height: 160 };
// El hueco del mapa mientras la tarjeta no está a la vista. Ocupa el mismo
// alto para que la lista no dé saltos al desplazarse.
const mapaEnEspera = {
    position: 'absolute',
    inset: 0,
    background: 'var(--ion-color-light, #eee)',
};
const mapStyle = { position: 'absolute', inset: 0 };
const badgeWrap = { position: 'absolute', top: 8, right: 8 };
// Casilla de selección masiva (ver MiParcelasPage.jsx), en la ESQUINA
// CONTRARIA al folio: los dos son metadatos superpuestos a la miniatura y
// compartir esquina los amontonaría. El fondo oscuro es el mismo truco que ya
// usa `IonBadge color="dark"` de al lado para leerse sobre un mapa de
// cualquier color — alfa, no `backdrop-filter` (§1.8): esto vive ENCIMA del
// mapa y no se mueve con él, así que no hay nada que recalcular al desplazar.
const checkboxWrap = {
    position: 'absolute',
    top: 8,
    left: 8,
    display: 'grid',
    placeItems: 'center',
    width: 28,
    height: 28,
    borderRadius: '50%',
    background: 'rgba(0, 0, 0, 0.55)',
};
const chipsWrap = {
    position: 'absolute',
    left: 4,
    right: 4,
    bottom: 4,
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
    const router = useIonRouter();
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
        // calcula aparte con useLocation()) — así `useIonViewWillEnter` de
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

    // ── La vista previa ─────────────────────────────────────────────────
    //
    // Ya no hay un mapa por tarjeta. La dibuja UNA sola instancia fuera de
    // pantalla (components/FabricaMiniaturas.jsx) y aquí se enseña la
    // imagen: un contexto WebGL en total en vez de uno por tarjeta, y con
    // terreno y vegetación, que con un mapa por tarjeta era impensable.
    //
    // Se pide solo cuando la tarjeta está a la vista: con la lista de diez
    // en diez, encargar las diez de golpe haría esperar a las dos que se
    // ven por ocho que no.
    const [refMapa, mapaVisible] = useVisibleEnPantalla({ unaVez: true });
    // `undefined` = todavía no se sabe; `null` = se intentó y no salió.
    // Distinguirlos importa: un esqueleto animado sobre algo que ya falló
    // dice "espera un poco más" para siempre.
    const [miniatura, setMiniatura] = useState(undefined);
    // La configuración del mapa entra en la firma (ver miniaturasParcela), y
    // esto es lo que hace que la tarjeta se entere de que cambió: sin la
    // suscripción no volvía a renderizar, así que ni siquiera recalculaba la
    // firma y la vista previa se quedaba con la configuración anterior.
    useFirmaVista();
    const firma = firmaDeParcela(parcela);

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

    useEffect(() => {
        if (!mapaVisible) return undefined;
        let vigente = true;
        // NO se borra la que hay mientras llega la nueva. Vaciar aquí dejaría
        // el hueco gris cada vez que se recalcula, y la anterior sigue siendo
        // una imagen válida de la misma parcela: se sustituye cuando la
        // nueva está lista, no antes. Es lo mismo que se hizo con la lista
        // de Mis Parcelas, que dejó de tirar las tarjetas al refrescar.
        miniaturaDe(parcela).then((url) => { if (vigente) setMiniatura(url); });
        return () => { vigente = false; };
        // Por FIRMA y no por el objeto: `parcela` es nuevo en cada recarga de
        // la lista aunque no haya cambiado nada, y sin esto se volvería a
        // pedir la misma miniatura una y otra vez.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mapaVisible, firma]);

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

    return (
        <IonCard
            style={{
                marginBottom: 22,
                // Filo tintado cuando está marcada — mismo criterio que el
                // resto de la app (§1 del sistema de diseño: el color vive en
                // el elemento, no en una franja aparte). `outline` y no
                // `border`: no desplaza nada del contenido de dentro.
                ...(seleccionActiva && seleccionada
                    ? { outline: '2px solid var(--ion-color-primary)', outlineOffset: -1 }
                    : {}),
            }}
        >
            {/* Ubicación de la parcela (mini-mapa) */}
            <div
                style={seleccionActiva ? { ...mapWrap, cursor: 'pointer' } : mapWrap}
                ref={refMapa}
                // En modo selección, TODO el mini-mapa marca/desmarca — no
                // solo la casilla de 28px de la esquina. Reportado tal cual:
                // "debo ser exacto en presionar un check... son elementos
                // grandes, son cartas". El check sigue existiendo (es lo que
                // lee un lector de pantalla y lo que se enfoca con teclado),
                // pero para el dedo/mouse el objetivo real es esta miniatura
                // entera — de las más grandes de la tarjeta.
                onClick={seleccionActiva ? () => onAlternarSeleccion?.() : undefined}
            >
                {seleccionActiva && (
                    // `stopPropagation`: sin esto, tocar la casilla dispara SU
                    // PROPIO onIonChange Y ADEMÁS burbujea hasta el onClick de
                    // arriba — dos alternancias por un solo toque, que se
                    // cancelan entre sí y la casilla no responde.
                    <div style={checkboxWrap} onClick={(e) => e.stopPropagation()}>
                        <IonCheckbox
                            checked={seleccionada}
                            onIonChange={onAlternarSeleccion}
                            aria-label={`Seleccionar ${parcela.nombre}`}
                        />
                    </div>
                )}
                {miniatura ? (
                    <img
                        src={miniatura}
                        alt={`Vista de ${parcela.nombre}`}
                        style={{ ...mapStyle, width: '100%', height: '100%',
                                 objectFit: 'cover' }}
                    />
                ) : (
                    // Mientras se prepara — y también si no salió: una
                    // miniatura que falla deja este hueco, no un error. La
                    // tarjeta sigue diciendo todo lo demás.
                    <div style={mapaEnEspera} aria-hidden="true">
                        {mapaVisible && miniatura === undefined && (
                            <IonSkeletonText
                                animated
                                style={{ width: '100%', height: '100%', margin: 0 }}
                            />
                        )}
                    </div>
                )}
                {/* El número de la parcela. Antes solo decía "#536" y no
                    había forma de saber qué era —¿mecates? ¿hectáreas?—; con
                    "Parcela" delante se lee como lo que es: su folio, el que
                    sirve para nombrarla al pedir ayuda. */}
                <div style={badgeWrap}>
                    <IonBadge color="dark" title="Número de parcela">
                        Parcela {parcela.id.split('-')[1]}
                    </IonBadge>
                </div>
                <div style={chipsWrap}>
                    {/* TODOS los cultivos, no solo el dominante. `parcela.cultivo`
                        es el de más mecates y se guarda solo para las vistas que
                        enseñan uno: aquí enseñaba "Frijol" en una parcela con
                        tres cultivos y no había forma de saber que había más.
                        El color sale del catálogo, el mismo que pinta sus
                        mecates en la miniatura. */}
                    {cultivosDeLaParcela.map((c) => (
                        <IonChip
                            key={c.cultivo_id}
                            style={{
                                flexShrink: 0,
                                '--background': c.color,
                                '--color': '#fff',
                            }}
                        >
                            {/* El icono del cultivo en una pastilla blanca: sobre
                                el color del chip un dibujo a color no se lee. */}
                            <span style={{
                                display: 'inline-flex', background: '#fff', borderRadius: 999,
                                padding: 2, marginInlineEnd: 6,
                            }}
                            >
                                <IconoCultivo nombre={c.nombre} tam={14} />
                            </span>
                            <IonLabel>{c.nombre}</IonLabel>
                        </IonChip>
                    ))}
                    {/* Con qué se riega. Faltaba entero: una parcela con maíz
                        por aspersión y calabaza por goteo se veía igual que una
                        de un solo método. */}
                    {/* UN chip, no uno por método. Con tres cultivos y dos
                        métodos la fila se llenaba y el último quedaba cortado
                        por el borde de la tarjeta. Lo que hay que saber de un
                        vistazo es si se riega de una forma o de dos; el
                        desglose está en el detalle. */}
                    {metodosDeLaParcela.length > 0 && (
                        <IonChip outline style={{ flexShrink: 0, '--color': '#fff', '--border-color': '#fff' }}>
                            <IonIcon icon={waterOutline} style={{ color: '#fff' }} aria-hidden="true" />
                            <IonLabel>
                                {metodosDeLaParcela.length === 1
                                    ? metodosDeLaParcela[0]
                                    : `${metodosDeLaParcela.length} riegos`}
                            </IonLabel>
                        </IonChip>
                    )}
                    <IonChip style={solidChip(estadoProyectoColor[parcela.estadoProyecto] ?? 'medium')}>
                        <IonLabel>{parcela.estadoProyecto}</IonLabel>
                    </IonChip>
                </div>
            </div>

            {/* Título + menú */}
            <IonCardHeader>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <div>
                        <IonCardTitle>{parcela.nombre}</IonCardTitle>
                        <IonCardSubtitle style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                            <IonIcon icon={locationOutline} />
                            {parcela.municipio}
                        </IonCardSubtitle>
                    </div>
                    {/* ── "Verla en el mapa grande", a la vista ──────────
                        Existía, pero enterrada en el menú de tres puntos:
                        reportado como "en Mis Parcelas no hay un elemento que
                        me redirija a dicha parcela pero en el mapa grande".
                        Una acción que nadie encuentra es una acción que no
                        existe. Se queda TAMBIÉN en el menú (mismo handler, no
                        una copia) para quien ya la busca ahí.

                        Solo con trazo: sin vértices no hay nada que enseñar y
                        el mapa se abriría en cualquier sitio. */}
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                        {parcela.vertices?.length >= 3 && (
                            <IonButton
                                fill="clear"
                                color="medium"
                                size="small"
                                onClick={verEnMapaGrande}
                                aria-label={`Ver ${parcela.nombre} en el mapa grande`}
                                title="Ver en el mapa grande"
                            >
                                <IonIcon slot="icon-only" icon={mapOutline} />
                            </IonButton>
                        )}
                        {/* Con nombre: es el único botón de la tarjeta que
                            era un icono sin etiqueta, así que un lector de
                            pantalla en una lista de seis tarjetas leía seis
                            veces "botón" sin decir de cuál. */}
                        <IonButton
                            fill="clear"
                            color="medium"
                            size="small"
                            onClick={abrirOpciones}
                            aria-label={`Más opciones de ${parcela.nombre}`}
                            title="Más opciones"
                        >
                            <IonIcon slot="icon-only" icon={ellipsisVertical} />
                        </IonButton>
                    </div>
                </div>
            </IonCardHeader>

            <IonCardContent>
                {/* Propuesta de dimensionamiento.

                    Puede NO existir: una parcela trazada en el mapa
                    (utils/parcelasGuardadas.js) nace con el terreno medido pero
                    sin dimensionar. Antes esta tarjeta leía `propuesta.*` a
                    pelo, y al entrar a Mis Parcelas con una parcela trazada la
                    excepción dejaba la pantalla ENTERA en blanco. En su lugar
                    se dice lo que falta y se enseña la superficie, que es el
                    dato que esa parcela sí tiene. */}
                {parcela.precalculoEn && (
                    <IonItem lines="none" className="ion-no-padding">
                        <IonIcon slot="start" icon={calculatorOutline} color="warning" />
                        <IonLabel className="ion-text-wrap">
                            <IonText color="warning">Tienes un cálculo sin guardar</IonText>
                            <IonNote>
                                {' '}Del {new Date(parcela.precalculoEn).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}.
                                Ábrelo en «Ver más información» para guardarlo.
                            </IonNote>
                        </IonLabel>
                    </IonItem>
                )}
                {propuestaVigente ? (
                    <>
                    {/* El MOTOR cambió después de este cálculo. Distinto de
                        `obsoleta`, que es "cambió el terreno o la
                        instalación": ahí lo que dejó de valer es SOBRE QUÉ
                        se calculó —y por eso las cifras ya no se enseñan,
                        ver `propuestaVigente`—, aquí lo que dejó de valer es
                        CÓMO — mismo terreno, otras cuentas, cifras que
                        siguen describiendo la parcela. Por eso son dos
                        avisos y no uno, y por eso este vive en la rama de la
                        propuesta vigente.

                        Sale solo, sin migración ni tarea que lo marque: se
                        compara `version_capacidades` contra
                        `VERSION_CAPACIDADES_ACTUAL` al leer (ver
                        `ProyectoDimensionamiento.to_dict`). */}
                    {propuesta.desactualizado && (
                        <IonItem lines="none" className="ion-no-padding">
                            <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                            <IonLabel className="ion-text-wrap">
                                <IonText color="warning">Conviene volver a calcular</IonText>
                                <IonNote>
                                    {' '}Recalcular trae los goteros o aspersores de cada
                                    zona, el aviso si el pozo queda lejos y el horario
                                    de cada turno.
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                    )}
                    {/* Se pidió ver un escenario que este proyecto no tiene
                        guardado. Las cifras de abajo SÍ salen: son las del
                        escenario que sí está guardado, dicho aquí con todas
                        las letras.

                        Antes se ocultaban y la tarjeta enseñaba "Sin dato"
                        en una parcela ya dimensionada. Se hacía por no
                        inventar un número, y el efecto era peor: parecía
                        que el cálculo se había perdido y no había forma de
                        saber si el recálculo había servido de algo. */}
                    {vista?.esRespaldo && (
                        <IonItem lines="none" className="ion-no-padding">
                            <IonIcon slot="start" icon={alertCircleOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                <IonNote>
                                    Abajo van las cifras{' '}
                                    <strong>
                                        {ETIQUETA_ESCENARIO[vista.escenarioReal] ?? vista.escenarioReal}
                                    </strong>
                                    , que son las que este proyecto tiene guardadas.
                                    Para ver la vista{' '}
                                    {ETIQUETA_ESCENARIO[vistaEscenario] ?? vistaEscenario},
                                    recalcula pidiéndola.
                                </IonNote>
                            </IonLabel>
                        </IonItem>
                    )}
                    <IonGrid className="ion-no-padding">
                        <IonRow>
                            <IonCol size="6">
                                <IonCard className="ion-no-margin metric-card">
                                    <IonCardContent>
                                        <p className="metric-card__label">Potencia FV</p>
                                        {vista?.potenciaFvKwp != null ? (
                                            <>
                                                <span className="metric-card__value">{vista.potenciaFvKwp}</span>{' '}
                                                <IonText color="medium">kWp</IonText>
                                            </>
                                        ) : (
                                            <IonText color="medium">Sin dato</IonText>
                                        )}
                                    </IonCardContent>
                                </IonCard>
                            </IonCol>
                            <IonCol size="6">
                                <IonCard className="ion-no-margin metric-card">
                                    <IonCardContent>
                                        <p className="metric-card__label">Agua al día</p>
                                        {/* Este recuadro decía "Paneles" y
                                            pintaba `potenciaFvKwp`: EL MISMO
                                            número y la misma unidad que el
                                            recuadro de al lado. Dos veces el
                                            mismo dato, uno bajo una etiqueta
                                            que no le corresponde — se lee como
                                            un error, y lo era.
                                            
                                            Venía de quitar el "N uds" (cuántos
                                            paneles depende del módulo que se
                                            compre: con 550 W hacen falta menos
                                            que con 250 W), y al quitarlo se
                                            dejó la potencia en su sitio en vez
                                            de otra cosa.
                                            
                                            Ahora va el agua que pide la parcela
                                            en su mes más exigente. Es lo que el
                                            agricultor reconoce de un vistazo,
                                            no está en ningún otro sitio de la
                                            tarjeta, y es de donde sale todo lo
                                            demás. Las piezas siguen en la lista
                                            del detalle. */}
                                        {vista?.deficitM3Dia ? (
                                            <>
                                                <span className="metric-card__value">
                                                    {Math.round(vista.deficitM3Dia * 10) / 10}
                                                </span>{' '}
                                                <IonText color="medium">m³</IonText>
                                            </>
                                        ) : (
                                            <IonText color="danger">no sale</IonText>
                                        )}
                                    </IonCardContent>
                                </IonCard>
                            </IonCol>
                        </IonRow>
                    </IonGrid>

                    {/* Costo estimado + acción */}
                    <IonItem lines="none" className="ion-no-padding">
                        <IonIcon slot="start" icon={cashOutline} color="success" />
                        <IonLabel>
                            {/* Puede faltar: una parcela demasiado grande
                                no cierra el arreglo y se guarda sin costo.
                                `.toLocaleString()` sobre null revienta el
                                render, y sin ErrorBoundary eso era la
                                pantalla en blanco entera. */}
                            {vista?.costoMxn != null ? (
                                <>
                                    <strong>${vista.costoMxn.toLocaleString('es-MX')}</strong> MXN
                                    {/* "aprox." porque lo es: es el precio de en
                                        medio de los equipos que cumplen, no el de
                                        uno. Sin la palabra, la cifra se lee como
                                        un presupuesto cerrado. */}
                                    <IonText color="medium"> aprox.</IonText>
                                </>
                            ) : (
                                <IonText color="medium">Sin costo estimado</IonText>
                            )}
                        </IonLabel>
                        <IonButton slot="end" fill="clear" size="small" onClick={() => setDetalleAbierto(true)}>
                            Ver más información
                        </IonButton>
                    </IonItem>
                    </>
                ) : (
                    <>
                        {/* HABÍA un cálculo y dejó de valer. Va ARRIBA de
                            las medidas del terreno: es lo primero que hay
                            que saber de esta tarjeta, y sin decirlo la
                            parcela se leería como "nunca calculada" —que
                            haría creer que el trabajo se perdió. */}
                        {propuesta?.obsoleta && (
                            <IonItem lines="none" className="ion-no-padding">
                                <IonIcon slot="start" icon={alertCircleOutline} color="warning" />
                                <IonLabel className="ion-text-wrap">
                                    <IonText color="warning">Hay que volver a calcular</IonText>
                                    <IonNote>
                                        {` ${porQueDejoDeValer} Las cifras de antes ya no `}
                                        se enseñan porque no describen esta parcela.
                                    </IonNote>
                                </IonLabel>
                            </IonItem>
                        )}
                        <IonGrid className="ion-no-padding">
                            <IonRow>
                                <IonCol size="6">
                                    <IonCard className="ion-no-margin metric-card">
                                        <IonCardContent>
                                            <p className="metric-card__label">Superficie</p>
                                            <span className="metric-card__value">{textoMecates(parcela.areaM2)}</span>
                                        </IonCardContent>
                                    </IonCard>
                                </IonCol>
                                <IonCol size="6">
                                    <IonCard className="ion-no-margin metric-card">
                                        <IonCardContent>
                                            <p className="metric-card__label">Equivale a</p>
                                            <span className="metric-card__value">{textoArea(parcela.areaM2)}</span>
                                        </IonCardContent>
                                    </IonCard>
                                </IonCol>
                            </IonRow>
                        </IonGrid>

                        {/* "Falta" contra "Hay que volver a": una pide
                            hacerlo por primera vez y la otra rehacerlo, y
                            confundirlas hace que alguien crea que perdió su
                            cálculo. El aviso de arriba ya dice por qué. */}
                        <IonItem lines="none" className="ion-no-padding">
                            <IonIcon slot="start" icon={cashOutline} color="medium" />
                            <IonLabel className="ion-text-wrap">
                                <IonText color="medium">
                                    {propuesta?.obsoleta
                                        ? 'Sin costo hasta volver a calcular'
                                        : 'Falta calcular'}
                                </IonText>
                            </IonLabel>
                            <IonButton slot="end" fill="clear" size="small" onClick={() => setDetalleAbierto(true)}>
                                Ver más información
                            </IonButton>
                        </IonItem>
                    </>
                )}
            </IonCardContent>

            {/* ── El detalle no existe hasta que se abre POR PRIMERA VEZ ──
                El modal mantiene su contenido montado entre aperturas para
                que el mapa no se rehaga cada vez (ver `keepContentsMounted`
                en MecateDetalleModal). Eso es justo lo que hace falta… y a la
                vez la razón de esta guarda: este componente se renderiza en
                CADA tarjeta de la lista, así que sin ella veinte parcelas
                serían veinte mapas vivos y veinte contextos de dibujo, que es
                más de los que un navegador concede.

                Montándolo solo desde la primera apertura, vive el de la
                parcela que se ha mirado — que es la que se va a volver a
                mirar. */}
            {(detalleAbierto || yaSeAbrio) && (
            <MecateDetalleModal
                parcela={parcela}
                isOpen={detalleAbierto}
                autoCalcular={autoCalcular}
                onDidDismiss={() => { setDetalleAbierto(false); setAutoCalcular(false); }}
                // El MISMO editar del menú de tres puntos, confirmación
                // incluida. Estando dentro del detalle —que es donde se ve
                // lo que hay que cambiar— había que cerrar, buscar la
                // tarjeta y abrir el menú para llegar a él.
                onEditar={(paso) => { setDetalleAbierto(false); editar(paso); }}
            />
            )}
        </IonCard>
    );
};

export default MecateCard;
