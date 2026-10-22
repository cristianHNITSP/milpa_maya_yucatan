import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import Mascota from './Mascota';
import { Hueso } from './LoadingSkeletons';
import { IonModal, IonToolbar, IonContent, IonFooter, IonIcon, useIonAlert } from '@ionic/react';
import { useAuth } from '../context/AuthContext';
import Boton from './bits/Boton';
import Cabecera from './bits/Cabecera';
import SpringCheck from './bits/SpringCheck';
import { resizeOutline, locationOutline, leafOutline, addOutline, closeOutline, chevronBack, chevronForward, informationCircleOutline, waterOutline, helpCircleOutline, checkmarkCircle, alertCircleOutline, navigateOutline, sparklesOutline } from 'ionicons/icons';
import PintorMecates from './PintorMecates';
import { HojaPaso, BarraHoja } from './HojaPaso';
import AyudaPaso from './AyudaPaso';
import FichaSitio from './FichaSitio';
import { sitioDelTrazo, avisosDelPozo } from '../utils/sueloParcela';
import GuiaAsistente from './GuiaAsistente';
import CuadriculaPozo from './CuadriculaPozo';
import { DISTANCIAS_POZO } from '../pages/data/tuberiaPozo.data';
import { pozoADistancia, RUMBOS_POZO } from '../utils/planTuberia';
import DiagramaSistema from './DiagramaSistema';
import DiagramaRiego from './DiagramaRiego';
import { esModoIOS } from '../utils/platform';
import './NuevaParcelaModal.css';
import { gruposDeCultivo, cultivoPorNombre, cultivoPorId, SIN_USAR } from '../utils/cultivos';
import PasoRiegoCultivos from './PasoRiegoCultivos';
import PreguntaTemporada from './PreguntaTemporada';
import PasoSeparacionGoteros from './PasoSeparacionGoteros';
import { separacionesPreset } from '../utils/separacionesPreset';
import Stepper from './bits/Stepper';
import { areaPoligonoM2, textoMecates, textoArea, centroDe } from '../utils/mecates';
import {
    celdasMecate, microceldasBorde, hojasVisibles, normalizarExpandidas,
} from '../utils/rejillaMecates';
import { lugarCercano } from '../utils/lugarCercano';
import { obtenerCatalogos, onCambioCatalogos } from '../utils/catalogos';
import GlideSelect, { Opcion } from './bits/GlideSelect';
import Pastilla from './bits/Pastilla';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota, Campo } from './bits/Seccion';
import LatticeLoader from './bits/LatticeLoader';
import { pantallaNueva } from '../utils/anclaScroll';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useMantenerPresionado } from '../hooks/useMantenerPresionado';
import { useMenuAcciones } from '../hooks/useMenuAcciones';
import { avisoOk, avisoInfo } from '../utils/avisos';

// El catálogo de cultivos (con su color y su Kc) vive en utils/cultivos.js.
// Los métodos de riego (con su aprovechamiento) vienen del mismo catálogo
// del backend (utils/catalogos.js) — antes eran un array fijo de strings
// sin ningún valor asociado.

/**
 * Alta de una parcela recién trazada en el mapa.
 *
 * Lo que el trazado YA SABE se rellena solo y no se pregunta: la superficie,
 * las coordenadas y el municipio (por geocodificación inversa del centro). Al
 * usuario solo se le piden las tres cosas que el mapa no puede deducir —cómo
 * la llama, qué siembra y con qué riega—, y de esas solo el nombre es
 * obligatorio.
 */
// Los tres pasos del alta. En este orden porque cada uno depende del anterior:
// no se puede repartir cultivos sin saber cuánta tierra hay, y los datos de la
// parcela se rellenan al final, cuando ya está decidido lo importante.
//
// `avance` es lo que hace falta para PASAR de ese paso. El paso 1 no pide nada
// (solo confirmar lo medido); el 2 exige al menos un cultivo asignado, porque
// sin eso no hay nada que dimensionar.
// Un solo array vacío para toda la vida del módulo. Un `[]` literal en el
// JSX sería una identidad nueva en cada render, y eso invalida los memos
// de CuadriculaPozo — el mismo mecanismo que provocó el bucle infinito de
// "Maximum update depth exceeded" (ver `cambiarRedActiva`, más abajo).
const VACIO = [];

// Cada rumbo en su casilla de la brújula de 3 × 3 [columna, fila], N arriba.
const POSICION_RUMBO = {
    0: [2, 1], 45: [3, 1], 90: [3, 2], 135: [3, 3],
    180: [2, 3], 225: [1, 3], 270: [1, 2], 315: [1, 1],
};

const PASOS = [
    { n: 1, titulo: 'Lo que marcaste' },
    { n: 2, titulo: 'Qué siembras' },
    // El riego va ANTES de los datos y antes de dimensionar: es una
    // ENTRADA del cálculo —de él salen la presión, los emisores y la mitad
    // del presupuesto—, así que preguntarlo después obligaría a
    // dimensionar dos veces. Y aquí ya se sabe qué cultivos hay, que es lo
    // que hace la pregunta posible.
    { n: 3, titulo: 'Cómo riegas' },
    // Después de decidir cómo se riega, no antes: hasta entonces no hay
    // aspersores/paneles que dimensionar, así que tampoco hay número de
    // paneles con el que comparar el hueco (ver CuadriculaPozo.jsx). Y
    // antes de los datos finales, porque marcar el pozo es una entrada del
    // cálculo (fija la distancia real de la tubería) — preguntarlo después
    // obligaría a recalcular. Opcional: se puede guardar sin marcarlo,
    // igual que hoy se guarda sin él una parcela vieja.
    // OBLIGATORIO (2026-10-05, pedido): o se toca el mapa donde está, o se
    // elige qué tan lejos y hacia qué lado y el pozo se pone ahí
    // (`pozoADistancia`). Así la tubería siempre se mide de un trazo.
    { n: 4, titulo: 'Marca tu pozo' },
    { n: 5, titulo: 'Datos de la parcela' },
];

/** El `metodo_riego_id` que TODOS los cultivos del reparto comparten, o
 *  `null` si no hay uno común (mixta, o reparto vacío). Sirve para
 *  reabrir el atajo "regar todo igual" ya marcado cuando de verdad
 *  aplica — `Parcela.metodo_riego_id` no existe (una parcela es
 *  geometría, no tiene método propio), así que esto se deduce de lo que
 *  cada cultivo trae puesto. */
function metodoComunDe(parcela) {
    const ids = (parcela?.reparto ?? []).map((c) => c.metodo_riego_id);
    if (ids.length === 0 || ids.some((id) => id == null)) return null;
    const primero = ids[0];
    return ids.every((id) => id === primero) ? primero : null;
}

// Una explicación que no ocupa la pantalla: un botón ⓘ que abre una hoja
// nativa (IonModal con breakpoints, §8). Pedido en móvil: "la explicación de
// cómo se arma… que quede como un ícono de más info y al abrirlo despliegue
// algo flotante". Los diagramas ocupaban media pantalla en cada paso.
// Sin botón (`abierta`/`onCerrar` desde fuera): en táctil se abre desde
// "Más opciones" del mapa, no desde un enlace en medio del paso.
function InfoEnHoja({ texto, titulo, children, abierta: abiertaFuera = null, onCerrar = null }) {
    const [propia, setPropia] = useState(false);
    const abierta = abiertaFuera ?? propia;
    const cerrar = onCerrar ?? (() => setPropia(false));
    return (
        <>
            {abiertaFuera == null && (
                <Boton variante="claro" tam="sm" icono={informationCircleOutline} onClick={() => setPropia(true)}>
                    {texto}
                </Boton>
            )}
            <HojaPaso abierta={abierta} onCerrar={cerrar} titulo={titulo}>{children}</HojaPaso>
        </>
    );
}

const NuevaParcelaModal = ({
    isOpen, vertices, onGuardar, onCancelar, onSalirDelTodo = null,
    // Espejo real del mapa principal para el paso 2 (PintorMecates.jsx) —
    // ver el comentario grande en pages/MapPage.jsx. Solo se repasan hacia
    // abajo, ninguna lógica propia aquí.
    mapa, onPintorMontado, onPintorDesmontado, baseLayerActual, onCambiarBaseLayer, onCapasCambian,
    // La mano guía en cada paso (sigue al tutorial del trazo; GuiaAsistente),
    // y su «Saltar».
    guiado = false, onSaltarGuia, onGuiar,
    // Parcela ya normalizada (utils/parcelasGuardadas.js) cuando se abre para
    // EDITAR en vez de trazar una nueva — `null` en el caso normal. `vertices`
    // en ese caso viene de `parcela.vertices` (el trazo real, ver MapPage.jsx),
    // así que este modal no distingue "nueva" de "editar" al calcular la
    // rejilla — solo al precargar nombre/reparto/riego y al decidir a quién
    // avisarle el resultado (MapPage.jsx hace POST o PATCH según corresponda).
    parcelaExistente,
    // Giro de la rejilla en radianes, con el que se armó el trazo — puesto
    // por "Rotar el trazo" en MapPage.jsx, ANTES de llegar a este modal (el
    // gesto vive en el mapa grande, no aquí). Para una parcela NUEVA es el
    // valor con el que se cerró el trazo; al EDITAR una ya guardada se
    // ignora y se precarga de `parcelaExistente.rejilla_meta.angulo` (ver
    // el efecto de precarga, más abajo) — es el mismo criterio que ya usa
    // `expandidas`.
    anguloRejilla = 0,
    // "Mover el pozo y la bomba" desde el menú de tres puntos
    // (MecateCard.jsx) pide entrar DIRECTO al paso 4, en la zona que se
    // eligió mover — sin esto, editar siempre entraba en el paso 2
    // (reparto). `null` (por omisión) es el comportamiento de siempre.
    pasoInicial = null,
    zonaInicial = 1,
}) => {
    // ── Etapas ──────────────────────────────────────────────────────────────
    //
    // Antes todo vivía en una sola pantalla larga: medida, reparto de cultivos
    // y datos, uno debajo de otro. Además de leerse como un formulario de
    // relleno, tenía un coste real — el mini-mapa del reparto se montaba y
    // empezaba a descargar teselas nada más abrir el modal, aunque el usuario
    // todavía estuviera mirando la superficie y quizá ni llegara a bajar.
    //
    // Con etapas, cada bloque se MONTA al entrar en él (ver el `switch` del
    // render): el mapa no descarga nada hasta que toca repartir. Y cada paso
    // pide una sola decisión, que es como se recorre bien un alta.
    const [paso, setPaso] = useState(1);
    const [presentAlert] = useIonAlert();
    const menu = useMenuAcciones();
    // Reportado con evidencia de log: dos POST /api/gis/parcelas exitosos
    // (201, 201) a UN SEGUNDO de diferencia, mismo navegador, misma
    // sesión — el doble toque en "Guardar" creaba dos filas idénticas
    // porque nada bloqueaba el segundo mientras el primero seguía en
    // vuelo (la única guarda que había, `!puedeSeguir`, es de VALIDEZ del
    // formulario, no de "ya se está guardando"). Ver `guardarDeVerdad`.
    const [guardando, setGuardando] = useState(false);
    // El candado de verdad es una REF: el estado llega un render tarde, y un
    // segundo toque rápido pasaba y chocaba con el candado del backend
    // ("Esta parcela ya se está guardando", reportado en móvil).
    const guardandoRef = useRef(false);
    // El mapa del paso a pantalla completa (PintorMecates/CuadriculaPozo):
    // sin cabecera ni pie mientras tanto.
    // ── Mapa a pantalla completa ─────────────────────────────────────────
    // En táctil es el ESTÁNDAR en los pasos con mapa (pedido: "no es una
    // opción, es el estándar"); en escritorio, opcional. La cabecera y el
    // pie FLOTAN encima del mapa (no se ocultan): Atrás, el paso, Continuar
    // y cerrar siguen a la mano.
    // En escritorio ya no hay pantalla completa: el botón para alternarla
    // "en PC no es necesario" (pedido 2026-10-05).
    const { isTouch } = useBreakpoint();
    const pasoConMapa = paso >= 2 && paso <= 4;
    const mapaCompleto = pasoConMapa && isTouch;
    // Cuánto miden la cabecera y el pie flotantes: lo que flota en el mapa
    // (controles, paleta, guía, encuadre) se acomoda entre los dos.
    const modalRef = useRef(null);
    useEffect(() => {
        if (!mapaCompleto) return undefined;
        let ro = null;
        let raf = 0;
        let intentos = 0;
        let modal = null;
        // Ionic monta el contenido del modal al presentarlo: al editar, este
        // efecto llegaba ANTES que la cabecera y el pie, no los encontraba y
        // no volvía a mirar (medido: controles bajo la cabecera). Se reintenta
        // cuadro a cuadro hasta encontrarlos.
        const enganchar = () => {
            modal = modalRef.current;
            const cabecera = modal?.querySelector('ion-header');
            const pie = modal?.querySelector('ion-footer');
            if (!cabecera || !pie) {
                if (intentos++ < 120) raf = requestAnimationFrame(enganchar);
                return;
            }
            const medir = () => {
                // Contra la página del modal (donde se ancla el mapa fijo),
                // no contra el anfitrión `ion-modal`, que no está ahí.
                const arriba = (modal.querySelector('.ion-page') ?? modal).getBoundingClientRect().top;
                modal.style.setProperty('--alto-cabecera', `${Math.ceil(cabecera.getBoundingClientRect().bottom - arriba)}px`);
                modal.style.setProperty('--alto-pie', `${Math.ceil(pie.getBoundingClientRect().height)}px`);
            };
            ro = new ResizeObserver(medir);
            ro.observe(cabecera);
            ro.observe(pie);
            medir();
        };
        enganchar();
        return () => {
            cancelAnimationFrame(raf);
            ro?.disconnect();
            modal?.style.removeProperty('--alto-cabecera');
            modal?.style.removeProperty('--alto-pie');
        };
    }, [mapaCompleto]);
    // Hacia dónde fue el último cambio de paso. Solo sirve para orientar la
    // animación (ver NuevaParcelaModal.css): avanzando el paso nuevo crece
    // desde su borde derecho, retrocediendo desde el izquierdo.
    const [sentido, setSentido] = useState('adelante');

    // ── El contenido pesado espera a que ASIENTE la animación ───────────────
    //
    // §11 del sistema de diseño lo dice explícitamente: "animación primero,
    // datos después — disparar el fetch tras la entrada, no durante". Aquí se
    // estaba incumpliendo: al entrar al paso 2, el mini-mapa se montaba a la
    // vez que corría la transición y las dos cosas peleaban por el mismo
    // fotograma — creación del contexto WebGL, descarga de teselas y una
    // animación de 260 ms compitiendo. Se notaba como un tirón justo al
    // cambiar de paso.
    //
    // Con esto, el paso entra limpio y el mapa se monta cuando la animación ya
    // terminó. El retraso iguala la duración de la transición.
    // Se guarda QUÉ paso ha asentado, no un booleano que haya que reiniciar:
    // así el valor se DERIVA comparando con el paso actual y no hace falta un
    // `setState` síncrono dentro del efecto (que dispara renders en cascada, y
    // el linter lo marca con razón).
    const [pasoListo, setPasoListo] = useState(0);
    useEffect(() => {
        const t = setTimeout(() => setPasoListo(paso), 280);
        return () => clearTimeout(t);
    }, [paso]);
    // A pantalla completa (el estándar en táctil) no hay deslizamiento que
    // esperar en los pasos con mapa: el mapa ES la pantalla, y la espera
    // enseñaba primero el fondo del modal, luego un hueco gris y por fin el
    // mapa (reportado: "parpadeos… primero el fondo del modal y luego la
    // pantalla completa"; medido cuadro a cuadro). Se monta al instante.
    const pasoAsentado = pasoListo === paso || mapaCompleto;

    // Cada paso es una pantalla nueva y empieza ARRIBA. Sin esto el ancla de
    // scroll global (utils/anclaScroll.js), que conserva la posición al
    // cambiar de pestaña, conservaba la del paso anterior: el 4 abría en
    // blanco o "hasta abajo" (reportado). En el layout, antes de pintar.
    const contenidoRef = useRef(null);
    useLayoutEffect(() => { pantallaNueva(contenidoRef.current); }, [paso]);

    const [nombre, setNombre] = useState('');
    // Reparto de cultivos: clave de celda → nombre de cultivo (o SIN_USAR).
    // Sustituye al antiguo selector de UN cultivo para toda la parcela, que no
    // se corresponde con cómo se trabaja una milpa.
    const [celdas, setCeldas] = useState({});
    // {cultivo_id: metodo_riego_id}. Vacío = todos con el de la parcela,
    // que es el caso normal.
    const [riegoPorCultivo, setRiegoPorCultivo] = useState({});
    // El eje de goteros de la manguera. Es de la PARCELA, no de cada
    // cultivo: una parcela se tiende con una cinta. Opcional a propósito
    // — ver `PasoSeparacionGoteros`.
    const [goteroPresetId, setGoteroPresetId] = useState(null);
    // Cuándo siembra (id de `TemporadaSiembra`); null = «no sé / todo el
    // año», el peor caso.
    const [temporadaId, setTemporadaId] = useState(null);
    // Qué mecates el usuario partió en micromecates a mano ("Partir" en
    // PintorMecates.jsx) — {clave: tipo}, no un booleano por celda: la
    // inmensa mayoría de una parcela nunca se parte, así que guardar solo
    // las que sí es más chico y más simple de leer. `tipo` es el preset con
    // el que se partió (cuadrantes/mitadH/mitadV/franjasH/franjasV), lo que
    // hace falta para reconstruir la MISMA forma al reabrir la parcela.
    const [expandidas, setExpandidas] = useState({});
    // Giro de la rejilla (radianes) — arranca con lo que trajo "Rotar el
    // trazo" (prop `anguloRejilla`) y, si se está EDITANDO, se pisa con lo
    // guardado (ver el efecto de precarga, más abajo). No tiene su propio
    // deshacer/rehacer: el gesto de rotar vive en MapPage.jsx, antes de
    // llegar aquí, y ese ya tiene el suyo.
    const [angulo, setAngulo] = useState(anguloRejilla);
    // Dónde está el pozo, elegido en el paso "Marca tu pozo"
    // (CuadriculaPozo.jsx) — `null` hasta que se toca el mapa. Sin marcar,
    // el alta se puede guardar igual: `punto_equipo` es opcional en el
    // backend (crear_parcela) y `/dimensionar` cae al respaldo de siempre
    // hasta que se marque, exactamente como ya pasa con una parcela vieja
    // sin este dato.
    const [puntoEquipo, setPuntoEquipo] = useState(null);
    // El tendido que dibujó "Marca tu pozo". Se guarda con la parcela: el
    // motor dimensiona con ESTA red y no con una recalculada, para que los
    // metros que se cobran sean los que se enseñaron (ver `red_conduccion`
    // en backend/app/parcelas/models.py).
    const [redConduccion, setRedConduccion] = useState(null);
    // Rumbo del bloque, elegido en el mismo paso ("|"/"_"/diagonal, ocho
    // rumbos) — `null` es automático. Igual de opcional que `puntoEquipo`.
    const [orientacionEquipo, setOrientacionEquipo] = useState(null);
    // ¿El pozo (zona 1) ya existe, hay que hacerlo, o no se dijo? Solo se guarda.
    const [pozoExistente, setPozoExistente] = useState(null);
    // Qué tan lejos está el pozo cuando NO se marca en el mapa — el paso 4
    // es opcional, y saltarlo dejaba la parcela sin distancia: el detalle
    // decía "Sin dato" y el dibujo salía con un pozo de ejemplo en la
    // esquina. Reportado: "debería ser más inteligente y guiar un poco más
    // al usuario cuando no seleccionó explícitamente la fase 4". Cadena
    // (el valor del select) o `null`. Se ignora si hay pozo marcado.
    const [distanciaPozo, setDistanciaPozo] = useState(null);
    // El pozo PUESTO por distancia y lado, por zona: `{[zona]: {metros, rumbo}}`
    // (`rumbo` null = automático, el lado más cerca de lo sembrado). Moverlo a
    // mano lo convierte en un pozo marcado y esto se borra.
    const [pozoPorDistancia, setPozoPorDistancia] = useState({});
    const [encuadrarPozo, setEncuadrarPozo] = useState(0);
    // ── Zona 2 en adelante — "Anexar otra infraestructura" ──────────────
    //
    // La Zona 1 son las tres variables de arriba, sin tocar: es la parcela
    // misma (backend/app/parcelas/models.py::ParcelaZona, docstring). Cada
    // entrada extra es un pozo MÁS, con su propia bomba y su propia
    // tubería — el caso de dos pozos, uno por conjunto de mecates. Solo
    // existen en este estado local hasta que se guarda: `parcela_zona`
    // pide un `parcela_id` que una parcela nueva todavía no tiene, así que
    // se crean DESPUÉS del alta (ver `MapPage.jsx::handleGuardarParcela`).
    const [zonasExtra, setZonasExtra] = useState([]); // [{numero, puntoEquipo, orientacion, redConduccion, pozoExistente}]
    // Qué zona edita el paso 4 ahora mismo — 1 por omisión, siempre visible
    // aunque no haya ninguna extra (pedido: "que se vea siempre como Zona
    // 1"). El resto de zonas se ven como pines quietos (CuadriculaPozo.jsx
    // `otrasZonas`) mientras esta es la que trae recinto y tubería.
    const [zonaActiva, setZonaActiva] = useState(1);
    // El AJUSTE MANUAL del reparto de zonas: `{claveCelda: numeroZona}`.
    // Solo los mecates que el agricultor movió A MANO — el resto los
    // reparte el backend por cercanía a cada pozo. Viajan en el payload de
    // cada celda (`zona_numero` + `zona_fijada`), que es lo que hace que un
    // recálculo no los vuelva a mover.
    const [zonasManuales, setZonasManuales] = useState({});
    // Los mecates a los que CADA zona no le tiende tubería: `{numeroZona:
    // [claveCelda]}`. "Eliminar una conexión" del paso 4 — con dos bombas
    // muy juntas el reparto automático es ambiguo por definición y hace
    // falta poder mandar a mano. Viaja DENTRO de `red_conduccion` de cada
    // zona (lo mete CuadriculaPozo al avisar la red), porque es una
    // propiedad de ese tendido y no del mecate en abstracto.
    const [sinTuberiaPorZona, setSinTuberiaPorZona] = useState({});
    // `clave === null` es "devuélvele la tubería a todos los de esta zona".
    const quitarTuberiaActiva = useCallback((clave) => {
        setSinTuberiaPorZona((previas) => {
            const quitarZona = () => Object.fromEntries(
                Object.entries(previas).filter(([n]) => Number(n) !== zonaActiva));
            if (clave === null) return quitarZona();
            const actuales = previas[zonaActiva] ?? [];
            const siguiente = actuales.includes(clave)
                ? actuales.filter((c) => c !== clave)
                : [...actuales, clave];
            if (!siguiente.length) return quitarZona();
            return { ...previas, [zonaActiva]: siguiente };
        });
    }, [zonaActiva]);
    // `clave === null` es "olvida los ajustes y vuelve al automático" — el
    // chip de deshacer lo llama así. No se anula con `numero === null` por
    // celda a propósito: quitar un mecate de la lista y devolverlo al
    // reparto automático es justo lo mismo que borrar su entrada.
    const asignarZonaManual = useCallback((clave, numero) => {
        if (clave === null) { setZonasManuales({}); return; }
        setZonasManuales((previas) => {
            const siguiente = { ...previas };
            if (siguiente[clave] === numero) delete siguiente[clave];
            else siguiente[clave] = numero;
            return siguiente;
        });
    }, []);

    // Lo que dicen los mapas del terreno y del pozo (aproximado; no cambia el
    // cálculo): se enseña en «Tu terreno» en el primer paso, el del riego y el
    // último. Con respiro para no consultar a cada arrastre.
    const claveTrazo = Array.isArray(vertices) && vertices.length >= 3 ? JSON.stringify(vertices) : null;
    const clavePozoSitio = puntoEquipo ? JSON.stringify(puntoEquipo) : null;
    const [sitio, setSitio] = useState({ clave: null, avisos: [] });
    const [sitioPozo, setSitioPozo] = useState({ clave: null, avisos: [] });
    useEffect(() => {
        if (!isOpen || !claveTrazo) return undefined;
        const control = new AbortController();
        const espera = setTimeout(async () => {
            const { avisos } = await sitioDelTrazo(JSON.parse(claveTrazo), { signal: control.signal });
            if (!control.signal.aborted) setSitio({ clave: claveTrazo, avisos });
        }, 500);
        return () => { clearTimeout(espera); control.abort(); };
    }, [isOpen, claveTrazo]);
    useEffect(() => {
        if (!isOpen || !clavePozoSitio) return undefined;
        const control = new AbortController();
        const espera = setTimeout(async () => {
            const avisos = await avisosDelPozo(JSON.parse(clavePozoSitio), { signal: control.signal });
            if (!control.signal.aborted) setSitioPozo({ clave: clavePozoSitio, avisos });
        }, 500);
        return () => { clearTimeout(espera); control.abort(); };
    }, [isOpen, clavePozoSitio]);
    const fichaSitio = (
        <FichaSitio
            avisos={claveTrazo && sitio.clave === claveTrazo ? sitio.avisos : []}
            avisosPozo={clavePozoSitio && sitioPozo.clave === clavePozoSitio ? sitioPozo.avisos : []}
        />
    );

    const puntoEquipoActivo = zonaActiva === 1
        ? puntoEquipo : (zonasExtra.find((z) => z.numero === zonaActiva)?.puntoEquipo ?? null);
    const orientacionActiva = zonaActiva === 1
        ? orientacionEquipo : (zonasExtra.find((z) => z.numero === zonaActiva)?.orientacion ?? null);
    const pozoExistenteActivo = zonaActiva === 1
        ? pozoExistente : (zonasExtra.find((z) => z.numero === zonaActiva)?.pozoExistente ?? null);

    // Los tres en `useCallback`, y `otrasZonas` (más abajo) en `useMemo`:
    // no es higiene de estilo, es lo que evita un bucle infinito de render.
    // `CuadriculaPozo` avisa la tubería calculada en un efecto; con una
    // función nueva en cada render ese efecto corría siempre, el aviso
    // llamaba a `setState` con un objeto nuevo y el ciclo se realimentaba
    // ("Maximum update depth exceeded", con este modal congelado y sin
    // poder cerrarlo). Antes de las zonas aquí iba `setRedConduccion` a
    // secas —un setter de React, identidad estable— y por eso no pasaba.
    // El componente ya se protege por su lado (ver `onRedConduccionRef`
    // en CuadriculaPozo.jsx); esto quita la otra mitad del problema, que
    // era invalidar sus memos en cada vuelta.
    const cambiarPuntoEquipoActivo = useCallback((p) => {
        if (zonaActiva === 1) { setPuntoEquipo(p); return; }
        setZonasExtra((zs) => zs.map((z) => (z.numero === zonaActiva ? { ...z, puntoEquipo: p } : z)));
    }, [zonaActiva]);
    // Tocar o arrastrar el pozo en el mapa: deja de ser "el puesto por distancia".
    const marcarPozoAMano = useCallback((p) => {
        setPozoPorDistancia((d) => (d[zonaActiva] ? { ...d, [zonaActiva]: undefined } : d));
        cambiarPuntoEquipoActivo(p);
    }, [zonaActiva, cambiarPuntoEquipoActivo]);
    // Poner el pozo a `metros` hacia `rumbo` (o al mejor lado) del trazo.
    const ponerPozoADistancia = (metros, rumbo) => {
        const n = Number(metros);
        if (!(n > 0)) return;
        // Lo sembrado, para elegir el lado solo: el centro de sus mecates.
        const sembrados = celdasMecate(vertices, vertices?.[0], angulo)
            .filter((c) => celdasVigentes[c.clave] && celdasVigentes[c.clave] !== SIN_USAR);
        const objetivo = sembrados.length
            ? [sembrados.reduce((a, c) => a + c.centro[0], 0) / sembrados.length,
                sembrados.reduce((a, c) => a + c.centro[1], 0) / sembrados.length]
            : null;
        const r = pozoADistancia(vertices, n, rumbo, objetivo);
        if (!r) return;
        setPozoPorDistancia((d) => ({ ...d, [zonaActiva]: { metros: n, rumbo, elegido: r.rumbo } }));
        if (zonaActiva === 1) setDistanciaPozo(String(n));
        cambiarPuntoEquipoActivo(r.punto);
        setEncuadrarPozo((n) => n + 1);
    };
    const cambiarOrientacionActiva = useCallback((o) => {
        if (zonaActiva === 1) { setOrientacionEquipo(o); return; }
        setZonasExtra((zs) => zs.map((z) => (z.numero === zonaActiva ? { ...z, orientacion: o } : z)));
    }, [zonaActiva]);
    const cambiarPozoExistenteActivo = useCallback((v) => {
        if (zonaActiva === 1) { setPozoExistente(v); return; }
        setZonasExtra((zs) => zs.map((z) => (z.numero === zonaActiva ? { ...z, pozoExistente: v } : z)));
    }, [zonaActiva]);
    const cambiarRedActiva = useCallback((r) => {
        if (zonaActiva === 1) { setRedConduccion(r); return; }
        setZonasExtra((zs) => zs.map((z) => (z.numero === zonaActiva ? { ...z, redConduccion: r } : z)));
    }, [zonaActiva]);
    // El botón pedido explícito: "anexar otra infraestructura". Nace vacía
    // (sin pozo) — se marca tocando el mapa, igual que la 1.
    const anexarZona = () => {
        // Del MÁXIMO y no de la cantidad: con `2 + zonasExtra.length`,
        // quitar la zona 2 teniendo viva la 3 dejaba `[3]` y anexar volvía
        // a proponer el 3 — dos zonas con el mismo número, y el backend
        // rechazándolo por `uq_parcela_zona_numero`.
        const siguiente = zonasExtra.reduce((m, z) => Math.max(m, z.numero), 1) + 1;
        setZonasExtra((zs) => [...zs, {
            numero: siguiente, puntoEquipo: null, orientacion: null, redConduccion: null, pozoExistente: null,
        }]);
        setZonaActiva(siguiente);
    };
    // La 1 no se puede quitar por aquí: es la parcela misma.
    // El alto del panel flotante del paso (riego; distancia al pozo sin
    // marcar), para que los controles del mapa se coloquen encima. El de las
    // herramientas del pozo lo publica CuadriculaPozo: nunca están a la vez.
    useEffect(() => {
        if (!mapaCompleto) return undefined;
        let ro = null;
        const modal = modalRef.current;
        const raf = requestAnimationFrame(() => {
            const panel = modal?.querySelector('.paso-riego, .paso-pozo__sin-marcar, .alta-parcela__abajo');
            if (!panel) return;
            ro = new ResizeObserver(() => {
                // + el hueco que lo separa de lo que flota encima (la fila de
                // zonas quedaba pegada a él).
                modal.style.setProperty('--alto-herramientas', `${Math.ceil(panel.getBoundingClientRect().height) + 8}px`);
                // La regla del pozo termina encima de esto: que se redibuje.
                modal.dispatchEvent(new Event('alto-herramientas', { bubbles: true }));
            });
            ro.observe(panel);
        });
        return () => {
            cancelAnimationFrame(raf);
            if (ro) {
                ro.disconnect();
                modal?.style.removeProperty('--alto-herramientas');
                modal?.dispatchEvent(new Event('alto-herramientas', { bubbles: true }));
            }
        };
    }, [mapaCompleto, paso, pasoAsentado, puntoEquipo, zonaActiva]);

    // Quitar una zona se llevaba su pozo y su red de un toque, sin preguntar
    // ni poder volver (reportado: "quitar zonas se siente brusco"). Ahora se
    // confirma diciendo qué se pierde, y el aviso trae "Deshacer" con la
    // zona tal cual estaba.
    const quitarZonaActiva = () => quitarZona(zonaActiva);
    function quitarZona(numero) {
        if (numero === 1) return;
        const zona = zonasExtra.find((z) => z.numero === numero);
        if (!zona) return;
        presentAlert({
            header: `¿Quitar la Zona ${zona.numero}?`,
            message: `${zona.puntoEquipo ? 'Se quitan su pozo, su bomba y su tubería. ' : ''}`
                + 'Sus mecates pasan a la bomba más cercana de las que quedan.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Quitar',
                    role: 'destructive',
                    handler: () => {
                        setZonasExtra((zs) => zs.filter((z) => z.numero !== zona.numero));
                        setZonaActiva(1);
                        avisoOk(`Zona ${zona.numero} quitada.`, {
                            texto: 'Deshacer',
                            onClick: () => {
                                setZonasExtra((zs) => (zs.some((z) => z.numero === zona.numero)
                                    ? zs : [...zs, zona].sort((a, b) => a.numero - b.numero)));
                                setZonaActiva(zona.numero);
                            },
                        });
                    },
                },
            ],
        });
    }
    // Los pozos de las DEMÁS zonas, para los pines quietos — la activa no
    // va aquí, esa la dibuja CuadriculaPozo con su recinto y su tubería.
    // En `useMemo` por lo mismo que los tres callbacks de arriba: un array
    // literal nuevo en cada render invalidaba `zonaDeCelda` y con él
    // `conduccion` dentro de CuadriculaPozo, que es la otra pata del bucle.
    // Mantener presionada una zona: sus acciones (ir a ella, quitarla).
    const accionesZona = useMantenerPresionado((numero, ancla) => {
        menu.abrir(ancla, {
            titulo: `Zona ${numero}`,
            acciones: [
                ...(numero !== zonaActiva ? [{ texto: `Ir a la Zona ${numero}`, icono: locationOutline, alElegir: () => setZonaActiva(numero) }] : []),
                { texto: 'Anexar otra zona', icono: addOutline, alElegir: anexarZona },
                ...(numero !== 1 ? [{ texto: `Quitar la Zona ${numero}`, icono: closeOutline, peligro: true, alElegir: () => quitarZona(numero) }] : []),
            ],
        });
    });
    const otrasZonas = useMemo(() => [
        { numero: 1, puntoEquipo },
        ...zonasExtra.map((z) => ({ numero: z.numero, puntoEquipo: z.puntoEquipo })),
    ].filter((z) => z.numero !== zonaActiva), [puntoEquipo, zonasExtra, zonaActiva]);
    // Deshacer/rehacer del REPARTO (celdas + expandidas) — pintar, partir,
    // borrar. No cubre nombre/municipio/paso del asistente/método de riego:
    // eso queda fuera a propósito, es un historial de EDICIÓN DEL MAPA, no
    // del formulario entero.
    //
    // Cada entrada es un snapshot del estado ANTERIOR al cambio que lo
    // empujó — `registrarEstadoAnterior` es el ÚNICO punto de entrada
    // (pasado a PintorMecates como `onAntesDeCambiar`), así que un arrastre
    // de pincel completo empuja UN solo snapshot, no uno por mecate tocado
    // (la coalescencia por trazo vive en PintorMecates.jsx).
    const [pilaDeshacer, setPilaDeshacer] = useState([]);
    const [pilaRehacer, setPilaRehacer] = useState([]);
    const MAX_HISTORIAL = 50;
    const registrarEstadoAnterior = useCallback(() => {
        setPilaDeshacer((pila) => {
            const siguiente = [...pila, { celdas, expandidas }];
            return siguiente.length > MAX_HISTORIAL ? siguiente.slice(1) : siguiente;
        });
        setPilaRehacer([]);
    }, [celdas, expandidas]);
    const deshacer = () => {
        setPilaDeshacer((pila) => {
            if (pila.length === 0) return pila;
            const anterior = pila[pila.length - 1];
            setPilaRehacer((r) => [...r, { celdas, expandidas }]);
            setCeldas(anterior.celdas);
            setExpandidas(anterior.expandidas);
            return pila.slice(0, -1);
        });
    };
    const rehacer = () => {
        setPilaRehacer((pila) => {
            if (pila.length === 0) return pila;
            const siguiente = pila[pila.length - 1];
            setPilaDeshacer((d) => [...d, { celdas, expandidas }]);
            setCeldas(siguiente.celdas);
            setExpandidas(siguiente.expandidas);
            return pila.slice(0, -1);
        });
    };
    const [metodosRiego, setMetodosRiego] = useState(() => obtenerCatalogos().metodosRiego);
    const [cargandoCatalogos, setCargandoCatalogos] = useState(() => obtenerCatalogos().cargando);
    const [metodoRiegoId, setMetodoRiegoId] = useState(null);
    // Si toda la parcela se riega igual. Es un ATAJO, no el punto de partida:
    // lo normal es decidir cultivo por cultivo. Ver la casilla del paso 3.
    const [mismoParaTodos, setMismoParaTodos] = useState(false);
    // Táctil: las hojas del paso (riego, distancia al pozo, la diferencia
    // entre goteo y aspersión), cerradas por defecto.
    const [hojaRiego, setHojaRiego] = useState(false);
    const [infoRiego, setInfoRiego] = useState(false);
    const [hojaPozo, setHojaPozo] = useState(false);
    // Las separaciones de gotero (para preguntarlas en el menú del riego del
    // mapa, sin abrir la hoja).
    const [presetsGotero, setPresetsGotero] = useState([]);
    useEffect(() => {
        let vivo = true;
        separacionesPreset('entre_goteros').then((o) => { if (vivo) setPresetsGotero(o ?? []); }).catch(() => {});
        return () => { vivo = false; };
    }, []);
    // La rejilla del reparto se está ajustando (PintorMecates): no se sigue
    // a medias — lo pintado que quede fuera se limpia al terminar (✓).
    const [ajustandoRejilla, setAjustandoRejilla] = useState(false);
    // Preselecciona "Goteo" apenas el catálogo llega (mismo default de
    // siempre) — dentro del propio callback de suscripción, no en un efecto
    // aparte reaccionando al estado ya guardado (el lint de React marca
    // como riesgo de cascada un setState llamado directo en el cuerpo de un
    // efecto; llamarlo desde el callback de `onCambioCatalogos` es el mismo
    // patrón "suscribirse a algo externo" que ya usa el resto del código,
    // p. ej. MapView.jsx con onCambioEstiloDosel).
    useEffect(() => onCambioCatalogos(({ metodosRiego: lista, cargando }) => {
        setMetodosRiego(lista);
        setCargandoCatalogos(cargando);
        setMetodoRiegoId((actual) => {
            if (actual != null || lista.length === 0) return actual;
            const goteo = lista.find((m) => m.clave === 'goteo');
            return (goteo ?? lista[0]).id;
        });
    }), []);
    const [municipio, setMunicipio] = useState(null); // null = aún buscando

    // Sin cuenta la parcela no se "guarda": vive mientras dure la sesión, y
    // guardarla es justo lo que pide crear una cuenta. Decirle "Guardar" aquí
    // y "necesitas una cuenta para guardar" después era contradecirse
    // (reportado). Para el invitado, este paso solo TERMINA el trazo.
    const { esInvitado } = useAuth() ?? {};
    // Marca de "esta salida ya está confirmada" (ver `confirmarSalida`). En
    // ref y no en estado: se lee dentro de una promesa que corre entre dos
    // renders, y un `useState` daría el valor viejo justo ahí.
    const saliendoRef = useRef(false);
    // Se pone en `true` SOLO en un sitio: el botón "Descartar" de la propia
    // alerta (`confirmarSalida`, más abajo) — es el único momento que de
    // verdad significa "sí, descartar". Y se reinicia a `false` SOLO al
    // reabrir el modal para una parcela nueva (el efecto de aquí abajo), no
    // al cerrar.
    //
    // Dos bugs reales, los dos reproducidos con Playwright y los dos por lo
    // mismo: `canDismiss` (`confirmarSalida`) no se consulta una sola vez
    // por cierre. Ionic la vuelve a llamar cuando el PADRE cambia `isOpen`
    // a `false` —que es justo lo que hace "Cancelar" tras aceptar, y
    // también lo que hace Ionic solo tras un arrastre o un toque en el
    // fondo que ya resolvió que sí—, así que sin una marca que diga "esta
    // salida YA se confirmó" la pregunta se repetía.
    //
    //   1. La marca se ponía en `salir()` (el botón "Cancelar"), justo
    //      antes de `cancelar()` (`limpiar(); onCancelar();`). `limpiar()`
    //      la volvía a `false` — SÍNCRONO, en la misma pasada, antes de que
    //      `onCancelar()` bajara `isOpen` — así que la segunda consulta de
    //      Ionic la encontraba ya borrada y abría una SEGUNDA alerta
    //      mientras la primera seguía cerrándose, cuya promesa nunca se
    //      resolvía: `canDismiss` colgado, modal imposible de cerrar por
    //      NINGÚN camino. Reportado tal cual: "no me deja cerrarlo de
    //      ninguna forma […] no pasa nada, está roto".
    //   2. Arreglado (1) reinstalando el reinicio SOLO al reabrir, seguía
    //      pasando en el ARRASTRE del handle y en el TOQUE AL FONDO: esos
    //      dos caminos llaman a `canDismiss` DIRECTO, sin pasar por
    //      `salir()`, así que nunca ponían la marca — la segunda consulta
    //      de Ionic siempre encontraba `false` y volvía a preguntar.
    //      Reportado con captura: la alerta reaparece "de la nada", ya
    //      flotando sobre el mapa con el modal cerrado debajo; y esa
    //      segunda alerta, al no pasar por el botón "Descartar", nunca
    //      ponía la marca tampoco — "si le doy a seguir aquí en la segunda
    //      ya no pasa nada" (con `hayTrabajo` en `true` y `onDidDismiss` de
    //      esa alerta huérfana resolviendo `false`, no había ya ningún
    //      `canDismiss` pendiente al que devolverle nada).
    //
    // La marca en el botón "Descartar" cubre los tres caminos a la vez
    // (botón, arrastre, fondo) porque los tres pasan por la MISMA
    // `confirmarSalida`, y ahí es donde de verdad se decide.
    //
    // El reinicio sigue siendo un EFECTO y no el bloque de "reabrir" de más
    // abajo: ese bloque corre EN EL RENDER (para poder llamar `setState`
    // sin un cuadro de más, ver su comentario), y escribir un ref ahí es lo
    // que la regla `react-hooks/refs` del proyecto prohíbe — rompe con el
    // Compilador de React, que puede reintentar un render y dejaría el ref
    // mutado por una pasada descartada.
    useEffect(() => { if (isOpen) saliendoRef.current = false; }, [isOpen]);

    const area = vertices.length >= 3 ? areaPoligonoM2(vertices) : 0;
    const centro = centroDe(vertices);

    // Mismo cómputo de rejilla que hace PintorMecates.jsx puertas adentro
    // (celdasMecate + microceldasBorde + hojasVisibles), repetido aquí
    // porque este modal necesita conocer las celdas ANTES de guardar —
    // tanto para "cuántas quedaron sin tocar" (abajo) como para las
    // `esquinas` reales de cada mecate que hay que mandar al backend (ver
    // `guardarDeVerdad`, más abajo: `ParcelaCelda.geom` se arma con ellas,
    // no con un cuadro de 400 m² asumido).
    const celdasParcela = vertices.length >= 3
        ? (() => {
            const completas = celdasMecate(vertices, vertices[0], angulo);
            const clavesCompletas = new Set(completas.map((c) => c.clave));
            const base = [...completas, ...microceldasBorde(vertices, vertices[0], clavesCompletas, angulo)];
            return hojasVisibles(base, expandidas);
        })()
        : [];
    const porClaveGuardado = new Map(celdasParcela.map((c) => [c.clave, c]));

    // ── Solo lo pintado sobre la rejilla DE AHORA ───────────────────────
    // "Volver a trazar" cambia los vértices (y con ellos las claves de la
    // rejilla), pero el reparto precargado seguía con las claves viejas:
    // "Maíz / Milpa 2" en la lista, 0 m² repartidos, y el paso 2 dejaba
    // seguir sin un solo mecate sembrado (reportado). Lo que no cae en la
    // rejilla actual no cuenta, no se dibuja y no se guarda. Con menos de 3
    // vértices no hay rejilla con qué comparar: se deja tal cual.
    // Las claves de la rejilla como identidad estable (la lista se recalcula
    // en cada render): así lo filtrado no cambia de objeto sin motivo.
    const firmaRejilla = celdasParcela.map((c) => c.clave).join('|');
    const celdasVigentes = useMemo(() => {
        if (!celdasParcela.length) return celdas;
        const claves = Object.keys(celdas);
        if (claves.every((k) => porClaveGuardado.has(k))) return celdas;
        return Object.fromEntries(claves.filter((k) => porClaveGuardado.has(k)).map((k) => [k, celdas[k]]));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `firmaRejilla` resume la rejilla
    }, [celdas, firmaRejilla]);
    const grupos = gruposDeCultivo(celdasVigentes);

    // ¿Alguno de los cultivos se riega por goteo? Es lo que decide si tiene
    // sentido preguntar cada cuánto trae goteros la manguera: en aspersión
    // no hay goteros que contar. Mira el método POR CULTIVO y, para los que
    // no tengan uno propio, el de la parcela — el mismo respaldo que usa el
    // guardado (`riegoPorCultivo[id] ?? metodoRiegoId`).
    const claveMetodo = (id) => metodosRiego.find((m) => m.id === id)?.clave ?? null;
    const hayGoteo = grupos.some((g) => {
        const c = cultivoPorNombre(g.cultivo);
        return claveMetodo(riegoPorCultivo[c?.id] ?? metodoRiegoId) === 'goteo';
    });

    // Sin un solo mecate sembrado no hay nada que dimensionar, así que guardar
    // se bloquea igual que si faltara el nombre.
    const hayCultivos = grupos.length > 0;

    // Cuántos mecates de la parcela se quedaron SIN tocar (ni cultivo ni
    // "Sin usar"). Antes se podía guardar con mecates a medio repartir sin
    // que nada lo señalara (reportado: "tampoco avisa de nada, ¿estás
    // seguro de dejarlo vacío?").
    const sinTocar = celdasParcela.length - Object.keys(celdasVigentes).length;

    // Municipio por el centro del polígono. Se pide al ABRIR y no en cada
    // pulsación: Nominatim es un servicio público compartido y el modal puede
    // quedarse abierto un rato mientras el usuario escribe el nombre.
    useEffect(() => {
        // Editando una parcela ya sabemos el municipio (lo trae el propio
        // registro, ver el efecto de precarga más abajo) — pedirlo de nuevo
        // solo para que el usuario vea el mismo valor sería una llamada de
        // más a un servicio público compartido.
        if (!isOpen || !centro || parcelaExistente) return;
        let vigente = true;
        const control = new AbortController();
        // No hace falta reiniciar `municipio` aquí: `limpiar()` ya lo deja en
        // null al cerrar el modal, así que al abrirse siempre entra en null.
        lugarCercano(centro[0], centro[1], control.signal)
            .then((lugar) => { if (vigente) setMunicipio(lugar || ''); })
            // Sin red o abortado: se deja vacío y el usuario lo escribe. No es
            // motivo para impedir que guarde su parcela.
            .catch(() => { if (vigente) setMunicipio(''); });
        return () => { vigente = false; control.abort(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    // Precarga para "Editar parcela" — nombre, reparto de cultivos, riego y
    // municipio ya existentes, en vez de arrancar en blanco. `celdas` del
    // backend es `{clave: {cultivo_id, area_m2}}`; el estado local de este
    // modal quiere `{clave: nombreCultivo}` (o SIN_USAR) — se traduce aquí.
    // Las CLAVES coinciden con las que recalcula `celdasMecate` de arriba
    // porque `vertices` es el trazo real guardado (mismo `vertices[0]`,
    // mismo ancla de rejilla) — no uno reconstruido.
    //
    // Ajuste EN EL RENDER, no en un efecto (mismo patrón que
    // MapaBuscadorModal.jsx para "resetear al abrir"): comparar `isOpen`
    // contra la vuelta anterior y, si acaba de pasar a `true`, precargar ahí
    // mismo. Un `useEffect` que llama a `setState` de forma síncrona en su
    // cuerpo dispara un re-render en cascada evitable (react-hooks/set-state-in-effect).
    const [isOpenAnteriorEdicion, setIsOpenAnteriorEdicion] = useState(isOpen);
    if (isOpen !== isOpenAnteriorEdicion) {
        setIsOpenAnteriorEdicion(isOpen);
        if (isOpen && parcelaExistente) {
            setNombre(parcelaExistente.nombre ?? '');
            setTemporadaId(parcelaExistente.temporada_siembra_id ?? null);
            // El atajo arranca en el método que comparten TODOS los
            // cultivos, si es que comparten uno. Antes salía de
            // `parcelaExistente.metodo_riego_id`, que ya no existe.
            setMetodoRiegoId(metodoComunDe(parcelaExistente));
            // ── El método QUE YA TIENE CADA CULTIVO ─────────────────────
            //
            // Sin esto, editar arrancaba con el reparto por cultivo vacío.
            // En una parcela MIXTA —maíz por goteo, calabaza por aspersión—
            // `metodoComunDe` devuelve null (no hay uno común), así que el
            // respaldo `riegoPorCultivo[id] ?? metodoRiegoId` daba null para
            // todo cultivo que no se volviera a tocar a mano. Dos daños:
            //
            //   · El asistente decía "falta el método de riego de: X" con X
            //     ya elegido y guardado. Reportado tal cual: "le doy un
            //     método a un cultivo y al final dice que no lo he
            //     seleccionado".
            //   · Y al guardar escribía `metodo_riego_id: null` encima del
            //     que estaba puesto, borrando en silencio una decisión que
            //     el agricultor ya había tomado. Eso es lo grave.
            //
            // Del REPARTO y no de `overrides_cultivo`: el reparto es lo que
            // el backend ya resolvió por cultivo (ver el listado de
            // parcelas), y es la misma fuente que mira `metodoComunDe` aquí
            // al lado — dos lecturas del mismo dato no pueden discrepar.
            setRiegoPorCultivo(Object.fromEntries(
                (parcelaExistente.reparto ?? [])
                    .filter((c) => c.cultivo_id != null && c.metodo_riego_id != null)
                    .map((c) => [c.cultivo_id, c.metodo_riego_id]),
            ));
            setMunicipio(parcelaExistente.municipio ?? '');
            setExpandidas(normalizarExpandidas(parcelaExistente.rejilla_meta?.expandidas));
            setAngulo(parcelaExistente.rejilla_meta?.angulo ?? 0);
            setCeldas(Object.fromEntries(
                Object.entries(parcelaExistente.celdas ?? {}).map(([clave, c]) => [
                    clave,
                    c.cultivo_id == null ? SIN_USAR : (cultivoPorId(c.cultivo_id)?.nombre ?? SIN_USAR),
                ]),
            ));
            // El historial de deshacer no sobrevive a cambiar de parcela.
            setPilaDeshacer([]);
            setPilaRehacer([]);
            // El pozo/bomba/tubería de CADA zona, tal como quedaron
            // guardados — sin esto, "Mover el pozo y la bomba" abría el
            // paso 4 con el mapa vacío en vez de la instalación real.
            setPuntoEquipo(parcelaExistente.punto_equipo ?? null);
            setOrientacionEquipo(parcelaExistente.orientacion_equipo_grados ?? null);
            setPozoExistente(parcelaExistente.pozo_existente ?? null);
            setDistanciaPozo(parcelaExistente.longitud_tuberia_m != null
                ? String(Number(parcelaExistente.longitud_tuberia_m)) : null);
            setRedConduccion(parcelaExistente.red_conduccion ?? null);
            setZonasExtra(
                (parcelaExistente.zonas ?? [])
                    .filter((z) => z.numero !== 1)
                    .map((z) => ({
                        numero: z.numero,
                        puntoEquipo: z.punto_equipo ?? null,
                        orientacion: z.orientacion_equipo_grados ?? null,
                        pozoExistente: z.pozo_existente ?? null,
                        redConduccion: z.red_conduccion ?? null,
                    })),
            );
            setZonaActiva(zonaInicial ?? 1);
            // Los mecates que ya se habían movido A MANO, tal como quedaron
            // (`zona_fijada` en la base). Sin esto, reabrir la parcela los
            // presentaba como repartidos automáticamente y el siguiente
            // guardado los mandaba sin zona explícita — con el arreglo del
            // backend ya no se perderían, pero la pantalla seguiría sin
            // poder enseñar cuáles había tocado el agricultor.
            setSinTuberiaPorZona(Object.fromEntries(
                (parcelaExistente.zonas ?? [])
                    .map((z) => [z.numero, z.red_conduccion?.sin_tuberia ?? []])
                    .filter(([, claves]) => claves.length),
            ));
            setZonasManuales(Object.fromEntries(
                Object.entries(parcelaExistente.celdas ?? {})
                    .filter(([, c]) => c.zona_fijada)
                    .map(([clave, c]) => [clave, c.zona_numero ?? 1]),
            ));
            // Editar es sobre el REPARTO, no sobre el trazo ("El trazo no
            // se toca", ver MecateCard.jsx::editar) — el paso 1 ("Lo que
            // marcaste") es la explicación de la parcela recién trazada,
            // que aquí no aplica: ya se sabe qué se marcó, se saltaba a
            // mano cada vez. Directo a "Qué siembras" — salvo que se haya
            // pedido entrar directo a otro paso (`pasoInicial`, ver arriba).
            setPaso(pasoInicial ?? 2);
        } else if (isOpen) {
            // Parcela NUEVA: el ángulo lo trae "Rotar el trazo"
            // (MapPage.jsx) por la prop — este componente vive montado
            // entre una parcela y la siguiente, así que el valor inicial
            // de `useState` ya no sirve pasada la primera vez.
            setAngulo(anguloRejilla);
            // El resto de `limpiar()` (paso, nombre, celdas...) vive AQUÍ,
            // al volver a abrirse, y no al guardar. Antes `guardarDeVerdad`
            // llamaba a `limpiar()` justo después de disparar `onGuardar`
            // —que es asíncrono (`handleGuardarParcela` en MapPage.jsx
            // espera la respuesta del backend antes de cerrar el modal)—,
            // así que el paso volvía a 1 ("Lo que marcaste") CON EL MODAL
            // TODAVÍA ABIERTO, visible unos instantes antes de que el
            // padre por fin lo cerrara. Reportado tal cual: "en vez de
            // cerrarse se va al inicio". Reiniciar aquí, al reabrir para
            // la SIGUIENTE parcela, evita esa carrera sin perder el "listo
            // para la siguiente" que `limpiar()` ya daba.
            setPaso(1);
            setNombre('');
            setCeldas({});
            setRiegoPorCultivo({});
            setExpandidas({});
            setPilaDeshacer([]);
            setPilaRehacer([]);
            setMetodoRiegoId(null); // el efecto de arriba vuelve a preseleccionar "Goteo"
            setMunicipio(null);
            setPuntoEquipo(null);
            setRedConduccion(null);
            setOrientacionEquipo(null);
            setPozoExistente(null);
            setDistanciaPozo(null);
            setPozoPorDistancia({});
            // Y las zonas: sin esto, la segunda parcela que trazara el
            // usuario arrancaba con los pozos extra y los ajustes a mano de
            // la primera.
            setZonasExtra([]);
            setZonaActiva(1);
            setZonasManuales({});
            setSinTuberiaPorZona({});
        }
    }

    // «Repetir esta parte» de la guía (GuiaAsistente): el paso, como nuevo.
    const reiniciarPaso = (n) => {
        if (n === 2) { setCeldas({}); setPilaDeshacer([]); setPilaRehacer([]); }
        if (n === 3) { setRiegoPorCultivo({}); setMismoParaTodos(false); setMetodoRiegoId(null); }
        if (n === 4) {
            setPuntoEquipo(null);
            setRedConduccion(null);
            setOrientacionEquipo(null);
            setPozoExistente(null);
            setDistanciaPozo(null);
            setPozoPorDistancia({});
            setZonasExtra([]);
            setZonaActiva(1);
            setZonasManuales({});
            setSinTuberiaPorZona({});
        }
        if (n === 5) setNombre('');
    };

    // Al cerrarse queda listo para la siguiente parcela. Sin esto, la segunda
    // que trazara el usuario aparecía con el nombre de la primera.
    const limpiar = () => {
        setPaso(1);
        setNombre('');
        setTemporadaId(null);
        setCeldas({});
        setRiegoPorCultivo({});
        setExpandidas({});
        setAngulo(0);
        setPilaDeshacer([]);
        setPilaRehacer([]);
        setMetodoRiegoId(null); // el efecto de arriba vuelve a preseleccionar "Goteo"
        setMunicipio(null);
        setPuntoEquipo(null);
        setRedConduccion(null);
        setOrientacionEquipo(null);
            setPozoExistente(null);
        setDistanciaPozo(null);
        setPozoPorDistancia({});
    };

    const _guardarDeVerdadInterno = async () => {
        // `celdas` (estado local) es `{clave: nombreCultivo}` — el backend
        // quiere `{clave: {cultivo_id, esquinas}}` (ParcelaCelda.geom se
        // arma con las esquinas reales, no con un cuadro de 400 m² asumido;
        // ver Parcela/ParcelaCelda en backend/app/parcelas/models.py). Los
        // vértices salen de `porClaveGuardado` (arriba) — el mismo cómputo
        // de rejilla que ya usa PintorMecates.jsx puertas adentro.
        // Recorre `porClaveGuardado` (la rejilla REAL, completa) y no
        // `celdas` (solo lo que se llegó a pintar): con "Guardar así" tras
        // el aviso de "quedan mecates sin repartir" (ver `guardar`), los
        // que nunca se tocaron no tenían entrada en `celdas`, así que
        // `Object.entries(celdas)` los saltaba enteros — no llegaban al
        // backend NI como cultivo NI como "Sin usar", sencillamente no
        // existían. Un mecate sin fila en `ParcelaCelda` no es lo mismo
        // que uno con `cultivo_id: null`: el primero desaparece de
        // cualquier cuenta de área (ni se sembró, ni consta como libre) y
        // al reabrir la parcela vuelve a verse en blanco, como si nunca se
        // hubiera decidido — que es justo lo que "Guardar así" decía que
        // NO iba a pasar ("repártelos más tarde", no "se olvidan").
        // Ahora, lo que no se pintó se manda explícito como SIN_USAR
        // (`cultivo_id: null`), que es como el propio backend documenta un
        // mecate sin usar (ver `_construir_celdas` en gis/routes.py).
        const celdasPayload = Object.fromEntries(
            [...porClaveGuardado].map(([clave, datosCelda]) => {
                const nombreCultivo = celdasVigentes[clave] ?? SIN_USAR;
                const zonaManual = zonasManuales[clave];
                return [clave, {
                    cultivo_id: nombreCultivo === SIN_USAR ? null : (cultivoPorNombre(nombreCultivo)?.id ?? null),
                    esquinas: datosCelda.esquinas,
                    // Solo los movidos A MANO llevan zona explícita. Los
                    // demás se omiten para que el backend CONSERVE la que
                    // ya tenían (ver `_construir_celdas` en gis/routes.py):
                    // mandar `zona_numero: 1` para todos borraría el
                    // reparto automático en cada guardado, que es
                    // exactamente el bug que se está cerrando.
                    ...(zonaManual != null
                        ? { zona_numero: zonaManual, zona_fijada: true }
                        : {}),
                }];
            }),
        );

        // `onGuardar` (handleGuardarParcela en MapPage.jsx) ahora devuelve
        // si el guardado de verdad cuajó — `true` en éxito, `false` si el
        // backend falló (ahí ya muestra su propio aviso y no cierra nada).
        // Solo con éxito se marca la MISMA salida confirmada que ya usa
        // `salir()`: `canDismiss` se consulta TAMBIÉN cuando el padre pone
        // `isOpen` a `false` (ver el comentario de `confirmarSalida`), y
        // sin esta marca guardar con éxito hacía que ESE cierre preguntara
        // "¿Descartar esta parcela?" sobre algo que JUSTO se acababa de
        // guardar — reportado tal cual: "¿cómo le voy a dar descartar a
        // algo que ya terminé el proceso y ya se guardó?". Si el backend
        // falla, el modal se queda abierto con trabajo de verdad sin
        // guardar, así que ahí SÍ debe seguir preguntando si el usuario
        // intenta salir después.
        const guardadoOk = await onGuardar({
            nombre: nombre.trim(),
            celdas: celdasPayload,
            // Igual que `celdas`: sin esto, al reabrir la parcela los mecates
            // que se partieron a mano volverían a verse como un solo cuadro
            // de 20×20 (ver Parcela.rejilla_meta en el backend).
            expandidas,
            // El giro con el que se armó la rejilla ("Rotar el trazo",
            // MapPage.jsx) — sin guardarlo, reabrir la parcela reconstruiría
            // la rejilla alineada norte-sur y ya no coincidiría con los
            // mecates que de verdad se guardaron en `celdas` (ver
            // Parcela.rejilla_meta en el backend).
            angulo,
            // Dónde está el pozo, si se marcó en "Marca tu pozo"
            // (CuadriculaPozo.jsx). `null` si no se tocó el mapa —
            // opcional en el backend (crear_parcela), igual que en el
            // PATCH de después.
            punto_equipo: puntoEquipo,
            // Rumbo del bloque, si se eligió un preset — mismo criterio
            // que `punto_equipo`, opcional en el backend.
            orientacion_equipo_grados: orientacionEquipo,
            // Solo estadística: no entra al cálculo.
            pozo_existente: pozoExistente,
            // Sin pozo marcado, la distancia elegida en su lugar; con pozo,
            // `null`: la tubería se mide del dibujo y un preset al lado la
            // contradiría (ver `rotuloTuberia` en MecateDetalleModal.jsx).
            longitud_tuberia_m: puntoEquipo || distanciaPozo == null ? null : Number(distanciaPozo),
            // El recorrido de la tubería tal como se dibujó. `null` si no se
            // marcó el pozo o no hay nada sembrado todavía; el backend lo
            // valida (que no cruce siembra, que el largo cuadre con la
            // geometría) antes de aceptarlo.
            red_conduccion: redConduccion,
            // Geometría en GeoJSON — es lo que espera `POST /api/gis/parcelas`
            // (ver crear_parcela() en backend/app/gis/routes.py). El ancla de
            // la rejilla ya no hace falta mandarla aparte: es el primer
            // vértice de este mismo polígono.
            geometry: { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] },
            // Cultivo "principal" —el de más mecates— solo para las vistas que
            // enseñan uno solo (la tarjeta de Mis Parcelas). El reparto real
            // vive en `celdas`.
            cultivo_id: grupos.length
                ? cultivoPorNombre(grupos.reduce((a, b) => (b.mecates > a.mecates ? b : a)).cultivo)?.id ?? null
                : null,
            // SIN `metodo_riego_id`: la parcela no tiene método propio (es
            // geometría). `metodoRiegoId` es el estado del atajo "regar
            // todos igual" de esta pantalla, y lo único que hace es
            // rellenar los overrides de abajo.
            // El riego de CADA cultivo, explícito — TODOS, no solo los que
            // se apartan del de la parcela. Antes se omitía el que
            // coincidía con `metodoRiegoId` (optimización: "no hace falta
            // guardarlo si ya lo hereda"), pero un método de riego no está
            // atado a la parcela — cada cultivo trae el suyo desde que se
            // pinta (mismo criterio que `MetodoPorCultivoPanel.jsx`, que
            // ya no ofrece "heredar" como opción). Omitirlo aquí dejaba
            // ese cultivo sin fila en `parcela_cultivo`, y el cálculo
            // (calculos/brain.py) ahora exige que CADA cultivo del reparto
            // traiga el suyo — sin esto, cualquier parcela nueva con el
            // atajo "mismo para todos" fallaría al dimensionar.
            overrides_cultivo: Object.fromEntries(
                grupos
                    .map((g) => cultivoPorNombre(g.cultivo)?.id)
                    .filter((id) => id != null)
                    .map((id) => [id, { metodo_riego_id: riegoPorCultivo[id] ?? metodoRiegoId }]),
            ),
            // Antes iba `municipio || 'Yucatán'`. Yucatán es el ESTADO, no un
            // municipio: nunca casaba contra gis.municipio y la parcela se
            // guardaba sin `municipio_id` sin decir nada — así quedó la #32,
            // con el mismo centroide que la #31 pero sin ubicación. Mejor no
            // mandar nada y que el backend lo resuelva por las coordenadas.
            municipio: municipio?.trim() || null,
            // La FK, nunca el número copiado: el preset se resuelve al leer
            // (ver `separacion_con_origen` en el backend). Copiarlo aquí
            // sería un valor esperando a divergir del catálogo.
            gotero_preset_id: goteroPresetId ?? null,
            // Cuándo siembra: el cálculo prueba esa ventana y usa la peor
            // fecha. null = todo el año (el peor caso).
            temporada_siembra_id: temporadaId,
            // Zona 2 en adelante ("Anexar otra infraestructura") — NO viaja
            // en este mismo POST/PATCH: `parcela_zona` pide un `parcela_id`
            // que una parcela nueva todavía no tiene. `MapPage.jsx::
            // handleGuardarParcela` las crea DESPUÉS, ya con el id resuelto,
            // y de una vez reparte los mecates por cercanía entre todas.
            zonas_extra: zonasExtra,
        });
        if (guardadoOk) saliendoRef.current = true;
        // NO se llama `limpiar()` aquí: `onGuardar` (handleGuardarParcela en
        // MapPage.jsx) es asíncrono y el modal sigue ABIERTO mientras
        // espera al backend. Reiniciar el paso a 1 en este momento hacía
        // que, con el modal todavía visible, la pantalla saltara de vuelta
        // a "Lo que marcaste" antes de que el padre por fin lo cerrara —
        // reportado tal cual: "en vez de cerrarse se va al inicio". El
        // reinicio real vive en el efecto de arriba, al volver a abrirse
        // para la SIGUIENTE parcela.
    };
    const guardarDeVerdad = async () => {
        // Guarda de re-entrada: sin esto, un segundo toque mientras el
        // primer POST sigue en vuelo disparaba OTRO idéntico — es
        // justo lo que pasó (ver el comentario junto a `guardando`).
        if (guardandoRef.current) return;
        guardandoRef.current = true;
        setGuardando(true);
        try {
            await _guardarDeVerdadInterno();
        } finally {
            // SIEMPRE, éxito, fallo o excepción inesperada: un guard de
            // re-entrada que se queda pegado en `true` bloquearía
            // "Guardar" para siempre, que es peor que el bug que arregla.
            guardandoRef.current = false;
            setGuardando(false);
        }
    };


    // Con mecates a medio repartir, se confirma antes de guardar en vez de
    // guardar directo sin decir nada (reportado: "tampoco avisa de nada,
    // ¿estás seguro de dejarlo vacío?"). Sin mecates sueltos, se guarda de
    // una — no hay nada que confirmar.
    const guardar = () => {
        if (guardandoRef.current) return;
        if (sinTocar <= 0) { guardarDeVerdad(); return; }
        presentAlert({
            header: 'Quedan mecates sin repartir',
            message: `${sinTocar} mecates de tu parcela no tienen cultivo ni "Sin usar" asignado. `
                + (esInvitado ? 'Puedes seguir así y repartirlos más tarde.' : 'Puedes guardar así y repartirlos más tarde.'),
            buttons: [
                { text: 'Seguir pintando', role: 'cancel' },
                { text: esInvitado ? 'Seguir así' : 'Guardar así', handler: guardarDeVerdad },
            ],
        });
    };

    // Qué hace falta para salir de cada paso. El 1 no pide nada —solo
    // confirmar lo medido—; el 2 exige al menos un cultivo, porque sin eso no
    // hay nada que dimensionar; el 3, el nombre.
    // El método de riego es obligatorio: de él dependen la presión, los
    // emisores y la cotización entera. Guardarlo en blanco dejaba que el
    // cálculo cayera al de omisión sin que nadie lo hubiera decidido.
    // La primera zona anexada que se quedó sin pozo.
    const zonaSinPozo = zonasExtra.find((z) => !z.puntoEquipo) ?? null;
    const puedeSeguir = (() => {
        // Sin tres vértices no hay polígono que mandar, y el guardado
        // acabaría en un 400 "GeoJSON inválido" del backend que se lee como
        // si el agricultor hubiera hecho algo mal. Pasó de verdad: un
        // guardado que dejó el árbol de React atascado vació `vertices` por
        // detrás y el segundo toque a Guardar mandó
        // `coordinates: [[undefined]]`. La causa de fondo ya está arreglada
        // (ver `cambiarRedActiva`, arriba), pero el trazo es la materia
        // prima de esta pantalla: si no está, no hay nada que guardar, y eso
        // vale como guarda por sí solo.
        if (!Array.isArray(vertices) || vertices.length < 3) return false;
        if (paso === 1) return true;
        // Sin un mecate sembrado no hay nada que dimensionar.
        if (paso === 2) return hayCultivos && !ajustandoRejilla;
        // El método es obligatorio: de él dependen la presión, los
        // emisores y la cotización entera. En blanco, el cálculo caía al
        // de omisión sin que nadie lo hubiera decidido.
        // Con el atajo de "todos igual" marcado basta el método común; sin
        // él, cada cultivo necesita el suyo. Exigía siempre el común, y por
        // eso "opcional" no lo era: no se podía avanzar aunque cada cultivo
        // tuviera ya su método.
        if (paso === 3) {
            if (mismoParaTodos) return metodoRiegoId != null;
            // Los grupos vienen por NOMBRE de cultivo; el reparto se indexa
            // por id, que es lo que guarda `PasoRiegoCultivos`.
            const ids = grupos
                .map((g) => cultivoPorNombre(g.cultivo)?.id)
                .filter((id) => id != null);
            // Con el MISMO respaldo que `PasoRiegoCultivos.jsx` ya usa para
            // PINTAR el segmento de cada cultivo (`porCultivo[id] ??
            // metodoParcelaId`): sin tocar nada, el segmento ya se ve
            // marcado en el método de la parcela — no en blanco — así que
            // exigir aquí el valor EXPLÍCITO por cultivo bloqueaba
            // "Continuar" aunque los tres cultivos ya mostraran su método
            // elegido, y solo se destrababa tocando cada segmento a mano
            // uno por uno. Reportado tal cual: "tengo que moverlos yo
            // manualmente para que se actualice".
            return ids.length > 0
                && ids.every((id) => (riegoPorCultivo[id] ?? metodoRiegoId) != null);
        }
        // El pozo es OBLIGATORIO en cada zona (marcado o puesto por
        // distancia). Una parcela vieja con solo la distancia guardada
        // (`longitud_tuberia_m`, sin punto) sigue pudiendo pasar.
        if (paso === 4) return Boolean(puntoEquipo || distanciaPozo != null) && !zonaSinPozo;
        return nombre.trim().length > 0;
    })();

    const cancelar = () => { limpiar(); onCancelar(); };

    // ¿Se puede cerrar el alta ahora mismo? Sale del paso 1 sin preguntar
    // —todavía no se ha hecho nada— y pregunta en cuanto hay reparto de
    // mecates o un nombre escrito, que es el trabajo que `backdropDismiss`
    // ya protegía de un toque despistado.
    //
    // Devuelve una PROMESA porque es lo que `canDismiss` de Ionic espera para
    // poder frenar el gesto de bajar la hoja: mientras no resuelva, el modal
    // no se cierra, y si resuelve `false` vuelve a su sitio solo. La misma
    // función sirve para el botón "Cancelar" del paso 1, así que la pregunta
    // se escribe una vez y vale para las dos salidas.
    // ¿Hay algo que se perdería al cerrar? Es lo que decide si el cierre
    // pregunta o no — y también cómo se comporta el ARRASTRE (ver `canDismiss`
    // en el modal, más abajo).
    // ── Qué cuenta como "hay algo que perder" ───────────────────────────
    //
    // Esto es lo que decide si el arrastre hacia abajo pregunta antes de
    // cerrar (`canDismiss`, más abajo). Miraba SOLO el reparto de cultivos
    // y el nombre, y eso deja fuera casi todo el trabajo del asistente.
    //
    // Reportado con captura: el paso "Qué siembras" recién abierto, con un
    // contorno de cuatro esquinas ya trazado en el mapa y ningún cultivo
    // pintado todavía. `celdas` vacío y `nombre` vacío ⇒ `hayTrabajo` falso
    // ⇒ `canDismiss` a `true` ⇒ la hoja se fue con un manotazo y se llevó
    // el trazo, sin preguntar nada.
    //
    // Ahora cuenta TODO lo que el usuario puso con las manos y no está
    // guardado: el contorno, el reparto, el nombre, el pozo/bomba de la
    // Zona 1 con su orientación y su tubería, y las zonas extra. Editando
    // una parcela que ya existe el contorno viene dado —no es trabajo de
    // esta sesión— pero el resto sí, y de todos modos ahí siempre hay
    // celdas, así que la pregunta sale igual.
    const hayTrabajo = (
        (!parcelaExistente && (vertices?.length ?? 0) >= 3)
        || Object.keys(celdas).length > 0
        || nombre.trim().length > 0
        || puntoEquipo != null
        || orientacionEquipo != null
        || redConduccion != null
        || zonasExtra.length > 0
    );

    // `delTodo`: la X de la cabecera, que además sale del trazado (no deja
    // el trazo en el mapa). Ionic llama `canDismiss(datos, rol)`: sin
    // objeto con `delTodo`, es la salida de siempre.
    const confirmarSalida = (opciones) => new Promise((resolver) => {
        const delTodo = opciones?.delTodo === true;
        // Ya se dijo que sí. `canDismiss` se consulta TAMBIÉN cuando el cierre
        // viene de que el padre pone `isOpen` a false —que es justo lo que hace
        // "Cancelar" tras aceptar—, así que sin esta marca la pregunta salía
        // dos veces seguidas para la misma salida.
        if (saliendoRef.current) { resolver(true); return; }
        // A medio guardar no se cierra: el trabajo está viajando.
        if (guardandoRef.current) { resolver(false); return; }
        if (!hayTrabajo) { resolver(true); return; }
        presentAlert({
            header: delTodo ? '¿Salir sin guardar?' : '¿Descartar esta parcela?',
            // El mensaje dice lo que DE VERDAD se pierde. Hablaba siempre
            // del "reparto de cultivos", y con el arrastre cubriendo ya
            // también el paso del pozo (ver `hayTrabajo`) salía esa frase
            // en pantallas donde no hay ningún reparto hecho.
            message: [
                'Se perderá ',
                [
                    Object.keys(celdas).length > 0 && 'el reparto de cultivos',
                    (puntoEquipo != null || redConduccion != null) && 'el pozo y su tubería',
                    zonasExtra.length > 0 && 'las otras zonas',
                ].filter(Boolean).join(', ') || 'lo que llevas hecho',
                delTodo ? '. Se sale del trazado sin guardar nada.' : '. El trazado del mapa se queda como está.',
            ].join(''),
            buttons: [
                { text: 'Seguir aquí', role: 'cancel', handler: () => resolver(false) },
                // La marca se pone AQUÍ, en el único sitio que de verdad
                // significa "sí, descartar" — no en `salir()` (el botón
                // "Cancelar" del paso 1). El arrastre del handle y el toque
                // en el fondo llaman a `canDismiss` (`confirmarSalida`)
                // DIRECTO, sin pasar por `salir()`, así que marcarla solo
                // ahí dejaba esos dos caminos sin protección: se dijo que sí
                // una vez, Ionic reconsultaba `canDismiss` por el cambio de
                // `isOpen`, la marca seguía en `false` y aparecía una
                // SEGUNDA alerta "de la nada" — reportado tal cual, con
                // captura: la alerta reaparece flotando ya sobre el mapa,
                // con el modal ya cerrado debajo. Y esa segunda, al no
                // pasar por ningún botón real, dejaba la marca sin poner
                // para la tercera consulta: "si le doy a seguir aquí en la
                // segunda ya no pasa nada".
                { text: 'Descartar', role: 'destructive', handler: () => { saliendoRef.current = true; resolver(true); } },
            ],
            // Si la alerta se cierra por fuera (tecla Escape, toque en el
            // fondo) no se ha dicho que sí: se queda donde estaba.
            onDidDismiss: (ev) => { if (!ev.detail?.role) resolver(false); },
        });
    });

    // El botón "Cancelar" del paso 1 pasa por la misma pregunta y, si se
    // acepta, cierra la hoja — `dismiss()` dispara `onDidDismiss`, que es
    // quien limpia y avisa al padre. La marca de "ya confirmado" la pone
    // `confirmarSalida` en cuanto se pulsa "Descartar" (ver ahí el porqué);
    // aquí solo hace falta esperar la respuesta.
    const salir = async () => {
        if (!(await confirmarSalida())) return;
        cancelar();
    };
    // Cerrar el alta Y el trazado, de vuelta al mapa (la X de la cabecera).
    const salirDelTodo = async () => {
        if (!(await confirmarSalida({ delTodo: true }))) return;
        limpiar();
        (onSalirDelTodo ?? onCancelar)();
    };

    const esUltimo = paso === PASOS.length;
    const avanzar = () => {
        if (esUltimo) { guardar(); return; }
        // Del riego a la última etapa, con una pausa a propósito: es el
        // único paso donde "Continuar" ya no vuelve a pasar por aquí —de
        // "Datos de la parcela" se va directo a "Guardar", que tiene su
        // propia confirmación si quedan mecates sueltos (ver `guardar`)—,
        // así que es la última oportunidad cómoda de revisar el riego de
        // cada cultivo antes de dimensionar con él. Pedido explícito.
        if (paso === 3) {
            presentAlert({
                header: '¿Ya terminaste de elegir el riego?',
                message: 'Revisa que cada cultivo tenga el método que de verdad quieres. Con eso se calcula la presión y el equipo.',
                buttons: [
                    { text: 'Revisar de nuevo', role: 'cancel' },
                    {
                        text: 'Sí, continuar',
                        handler: () => { setSentido('adelante'); setPaso(paso + 1); },
                    },
                ],
            });
            return;
        }
        setSentido('adelante');
        setPaso(paso + 1);
    };
    const textoAccion = esUltimo ? (esInvitado ? 'Terminar' : 'Guardar') : 'Continuar';
    const textoTrabajando = esInvitado ? 'Terminando…' : 'Guardando…';
    // Por qué está bloqueado. Un botón inerte sin explicación es de los estados
    // más frustrantes que hay, así que el motivo se dice siempre.
    const motivoBloqueo = (!Array.isArray(vertices) || vertices.length < 3)
        ? 'Marca al menos tres esquinas en el mapa'
        : paso === 3
        ? 'Elige cómo vas a regar la parcela'
        : paso === 4 && zonaSinPozo
        ? `Falta el pozo de la Zona ${zonaSinPozo.numero}: márcalo en el mapa o elige qué tan lejos está`
        : paso === 4
        ? 'Falta tu pozo: tócalo en el mapa o elige qué tan lejos está y hacia qué lado'
        : paso === 2 && ajustandoRejilla
        ? 'Termina de ajustar la rejilla (✓) para continuar'
        : paso === 2
        ? 'Asigna al menos un cultivo para continuar'
        : 'Ponle un nombre a la parcela';
    // En táctil el motivo va DENTRO del botón (un solo elemento abajo, con
    // sitio fijo): corto, para que quepa en una línea.
    const motivoCorto = (!Array.isArray(vertices) || vertices.length < 3)
        ? 'Faltan esquinas en el trazo'
        : paso === 3 ? 'Elige cómo vas a regar'
        : paso === 4 ? (zonaSinPozo ? `Falta el pozo de la Zona ${zonaSinPozo.numero}` : 'Falta marcar tu pozo')
        : paso === 2 && ajustandoRejilla ? 'Termina de ajustar la rejilla'
        : paso === 2 ? 'Pinta al menos un cultivo'
        : 'Ponle un nombre a la parcela';
    const textoBoton = textoAccion;
    const avisarBloqueo = () => {
        navigator.vibrate?.([10, 40, 10]);
        avisoInfo(motivoBloqueo);
    };

    // Paso 4: la fila de zonas y "¿no sabes dónde marcarlo?". En táctil van
    // juntas abajo (ver `pilaAbajo`); en escritorio, como siempre.
    const pilaAbajo = mapaCompleto && isTouch;
    const filaZonas = (
        <div className="paso-pozo__zonas" role="tablist" aria-label="Zona de riego">
            {[{ numero: 1 }, ...zonasExtra].map(({ numero }) => (
                <Pastilla
                    key={numero}
                    {...accionesZona.para(numero)}
                    role="tab"
                    aria-selected={zonaActiva === numero}
                    outline={zonaActiva !== numero}
                    className={`chip-tint${zonaActiva === numero ? ' chip-tint--primary' : ''}`}
                    onClick={() => setZonaActiva(numero)}
                >
                    Zona {numero}
                </Pastilla>
            ))}
            <Pastilla onClick={anexarZona}>
                <IonIcon icon={addOutline} />
                {isTouch ? 'Otra zona' : 'Anexar otra infraestructura'}
            </Pastilla>
            {/* SIEMPRE a la vista (también en táctil, además de su menú
                al mantenerla presionada): en una ventana angosta no había
                forma de quitarla con el ratón (reportado). */}
            {zonaActiva !== 1 && (
                <Pastilla color="danger" onClick={quitarZonaActiva}>
                    <IonIcon icon={closeOutline} />
                    Quitar Zona {zonaActiva}
                </Pastilla>
            )}
        </div>
    );
    // ── "¿No sabes dónde marcarlo?": qué tan lejos y hacia qué lado ──────
    // Elegir la distancia PONE el pozo en el mapa (a esa distancia de la
    // orilla, en el lado elegido o el mejor), con su tubería: se ve la previa
    // y se puede arrastrar después si se sabe dónde está de verdad.
    const porDistancia = pozoPorDistancia[zonaActiva] ?? null;
    // Sin pozo, o con el puesto por distancia (para poder cambiarlo).
    const verSinMarcar = !puntoEquipoActivo || Boolean(porDistancia);
    const metrosElegidos = porDistancia?.metros ?? (zonaActiva === 1 && !puntoEquipo ? distanciaPozo : null);
    const rumboElegido = porDistancia?.rumbo ?? '';
    const nombreRumbo = (clave) => RUMBOS_POZO.find((r) => r.clave === clave)?.nombre?.toLowerCase();
    const resumenPozo = porDistancia
        ? `${porDistancia.metros} m al ${nombreRumbo(porDistancia.elegido)}${porDistancia.rumbo ? '' : ' (el mejor lado)'}`
        : metrosElegidos
            ? `${DISTANCIAS_POZO.find((d) => String(d.valor) === String(metrosElegidos))?.etiqueta ?? ''} · ${metrosElegidos} m`
            : 'Elige qué tan lejos está';
    const seccionSinMarcar = (
        <Seccion className="paso-pozo__sin-marcar">
        {/* En la hoja del teléfono el título ya lo pone la hoja. */}
        {!pilaAbajo && <SeccionTitulo><Rotulo>¿No sabes dónde marcarlo?</Rotulo></SeccionTitulo>}
        <Renglon lines="full">
            <Rotulo className="ion-text-wrap">
                Qué tan lejos está
                <Nota className="prefs-hint">
                    Lo ponemos a esa distancia de tu parcela, con su
                    tubería. Si luego sabes dónde está, presiónalo y llévalo ahí.
                </Nota>
            </Rotulo>
            <GlideSelect
                slot="end"
                aria-label="Distancia al pozo"
                placeholder="Elige"
                value={metrosElegidos != null ? String(metrosElegidos) : undefined}
                onIonChange={(e) => ponerPozoADistancia(e.detail.value, porDistancia?.rumbo ?? null)}
            >
                {DISTANCIAS_POZO.map((d) => (
                    <Opcion key={d.valor} value={String(d.valor)}>
                        {`${d.etiqueta} · ${d.valor} m`}
                    </Opcion>
                ))}
            </GlideSelect>
        </Renglon>
        <Renglon lines="none">
            <Rotulo className="ion-text-wrap">
                Hacia qué lado
                <Nota className="prefs-hint">
                    {/* El encuadre deja el norte ARRIBA (CuadriculaPozo,
                        `encuadrarPozo`): la brújula y el mapa coinciden. */}
                    {metrosElegidos == null
                        ? 'Primero elige qué tan lejos.'
                        : porDistancia && !porDistancia.rumbo
                            ? `Norte arriba, como en el mapa. Al centro, el lado más cerca de lo que siembras (aquí, al ${nombreRumbo(porDistancia.elegido)}).`
                            : `Norte arriba, como en el mapa.${porDistancia?.rumbo ? ` Ahora: al ${nombreRumbo(porDistancia.rumbo)}.` : ''} Al centro, el lado más cerca de lo que siembras.`}
                </Nota>
            </Rotulo>
            {/* La misma brújula de 3 × 3 que la orientación del equipo
                (CuadriculaPozo.jsx, `brujula`): cada rumbo en su sitio, con
                N arriba. Antes era una lista ("Norte", "Oeste"…) sin nada que
                dijera dónde queda el norte (reportado). */}
            <div slot="end" className="cuadricula-pozo__brujula" role="radiogroup" aria-label="Hacia qué lado está el pozo">
                <Boton tam="sm" icono={sparklesOutline} variante={!rumboElegido ? 'principal' : 'secundario'} aria-pressed={!rumboElegido} className="cuadricula-pozo__rumbo" style={{ gridColumn: 2, gridRow: 2 }} disabled={metrosElegidos == null} aria-label="El mejor lado" title="El mejor lado" onClick={() => ponerPozoADistancia(metrosElegidos, null)} />
                {RUMBOS_POZO.map((r) => (
                    <Boton tam="sm" key={r.clave} variante={rumboElegido === r.clave ? 'principal' : 'secundario'} aria-pressed={rumboElegido === r.clave} className="cuadricula-pozo__rumbo" style={{ gridColumn: POSICION_RUMBO[r.grados][0], gridRow: POSICION_RUMBO[r.grados][1] }} disabled={metrosElegidos == null} aria-label={r.nombre} title={r.nombre} onClick={() => ponerPozoADistancia(metrosElegidos, r.clave)}>
                        {/* `navigateOutline` apunta al noreste de fábrica: −45°. */}
                        <IonIcon slot="icon-only" icon={navigateOutline} style={{ transform: `rotate(${r.grados - 45}deg)` }} />
                    </Boton>
                ))}
            </div>
        </Renglon>
    </Seccion>
    );

    // ── Guía por inactividad ────────────────────────────────────────────
    // Si el usuario no AVANZA un rato (aunque mueva el mapa sin parar), la
    // pista del paso recomienda qué hacer y lo que hay que tocar "llama" con
    // un anillo (pedido: "cuando se tarde o no haga nada, que guíe con
    // recomendaciones o que los botones tengan una animación"). Avanzar =
    // que cambie algo de lo que el paso decide; cualquier cambio lo reinicia.
    const firmaAvance = [
        paso, JSON.stringify(grupos), Object.keys(celdasVigentes).length, puedeSeguir, ajustandoRejilla,
        String(puntoEquipo ?? ''), distanciaPozo ?? '', metodoRiegoId ?? '', mismoParaTodos,
        JSON.stringify(riegoPorCultivo), zonaActiva, nombre, hojaRiego, hojaPozo,
    ].join('|');
    const [inactivoEn, setInactivoEn] = useState(null);
    useEffect(() => {
        if (!isOpen) return undefined;
        const t = setTimeout(() => setInactivoEn(firmaAvance), puedeSeguir ? 20000 : 12000);
        return () => clearTimeout(t);
    }, [firmaAvance, isOpen, puedeSeguir]);
    const inactivo = inactivoEn === firmaAvance && !hojaRiego && !hojaPozo;
    // El consejo del paso, haya inactividad o no: es lo que dice la tarjeta
    // de ayuda (components/AyudaPaso.jsx) al abrir su bombilla, y lo que
    // recomienda cuando el usuario no avanza.
    const consejoPaso = paso === 1
        ? { texto: 'Revisa el área y la forma de tu parcela. Si está bien, toca Continuar para decir qué siembras.', llama: 'seguir' }
        : paso === 2 ? (ajustandoRejilla
            ? { texto: 'Cuando la rejilla te guste, toca ✓ arriba para terminar de ajustarla.', llama: null }
            : !hayCultivos
                ? { texto: 'Toca un cultivo de abajo y luego toca o arrastra sobre los mecates para pintarlos.', llama: 'paleta' }
                : { texto: '¿Ya repartiste lo que siembras? Toca Continuar cuando termines.', llama: 'seguir' })
        : paso === 3 ? (puedeSeguir
            ? { texto: 'El riego está listo. Toca Continuar para marcar tu pozo.', llama: 'seguir' }
            : { texto: 'Toca «Cómo riegas» abajo, o mantén presionado un cultivo en el mapa.', llama: 'barra' })
        : paso === 4 ? (zonaSinPozo && zonaActiva !== zonaSinPozo.numero && puntoEquipoActivo
            ? { texto: `A la Zona ${zonaSinPozo.numero} le falta su pozo: tócala arriba de «Otra zona» y márcalo, o quítala si no la necesitas.`, llama: null }
            : porDistancia
            ? { texto: `Tu pozo quedó a ${porDistancia.metros} m al ${nombreRumbo(porDistancia.elegido)}, con su tubería dibujada. Si sabes dónde está de verdad, presiónalo y llévalo hasta ahí. En ⋯ (arriba a la derecha) ves cuánta tubería lleva y si hay algún aviso. Si todo bien, toca Continuar.`, llama: 'seguir' }
            : puntoEquipoActivo
            ? { texto: 'Pozo marcado. Mantén presionado el pozo para orientar el equipo (si no, va en la mejor posición). En ⋯ (arriba a la derecha) ves cuánta tubería lleva y si hay algún aviso. Si todo bien, toca Continuar.', llama: 'seguir' }
            : { texto: 'Falta tu pozo (obligatorio): toca el mapa donde está. Si no sabes, abre «¿No sabes dónde marcarlo?», elige qué tan lejos y hacia qué lado, y lo ponemos ahí.', llama: 'barra' })
        : (puedeSeguir
            ? { texto: `Todo listo. Toca ${esInvitado ? 'Terminar' : 'Guardar'} para quedarte con tu parcela.`, llama: 'seguir' }
            : { texto: 'Ponle un nombre a tu parcela (por ejemplo, «Milpa del norte») para poder guardarla.', llama: null });
    const guiaInactivo = inactivo ? consejoPaso : null;

    // ── "Ya terminaste este paso" ───────────────────────────────────────
    // Cuando un paso pasa de incompleto a completo, la tarjeta de ayuda lo
    // dice y ofrece seguir (pedido: "lo llenas todo y no te dice ya
    // terminaste, que debes seguir"). Se ajusta en el render, no en un
    // efecto: es un estado derivado del cambio.
    const [vistoSeguir, setVistoSeguir] = useState({ paso, puede: puedeSeguir, abierto: isOpen });
    const [listoDe, setListoDe] = useState(null);
    // Solo lo que COMPLETA el usuario con el asistente ya abierto. El paso 1
    // es revisar (no hay nada que completar): su "listo" salía al abrir, en
    // cuanto llegaba el trazo (reportado).
    if (vistoSeguir.paso !== paso || vistoSeguir.puede !== puedeSeguir || vistoSeguir.abierto !== isOpen) {
        setListoDe(isOpen && vistoSeguir.abierto && paso > 1 && vistoSeguir.paso === paso
            && !vistoSeguir.puede && puedeSeguir ? paso : null);
        setVistoSeguir({ paso, puede: puedeSeguir, abierto: isOpen });
    }
    const siguientePaso = PASOS[paso]?.titulo?.toLowerCase();
    const recienListo = listoDe === paso && puedeSeguir;
    // Con el paso YA completo, quedarse quieto no trae la recomendación de
    // cómo hacerlo (reportado: "ya completé el paso y me dice cómo"), sino el
    // MISMO aviso de "listo", con la misma clave: si ya se cerró, no vuelve a
    // salir (antes salían dos avisos seguidos para lo mismo).
    const avisoListo = recienListo || (Boolean(guiaInactivo?.texto) && puedeSeguir);
    // La tarjeta de ayuda (bombilla persistente). Va en el pie, flotando
    // encima; en iOS, que no lleva pie, al fondo de la página (`sinPie`).
    const ayudaPaso = (sinPie) => (
        <AyudaPaso
            sinPie={sinPie}
            onGuia={!guiado ? onGuiar : null}
            consejo={consejoPaso.texto}
            modo={avisoListo ? 'listo' : guiaInactivo?.texto ? 'trabado' : null}
            clave={avisoListo ? `listo-${paso}` : `trabado-${firmaAvance}`}
            // Dice QUÉ tocar en vez de repetir el botón de abajo.
            texto={avisoListo
                ? (esUltimo
                    ? `Toca «${textoBoton}» abajo para quedarte con tu parcela.`
                    : `Toca «${textoBoton}» abajo para seguir con ${siguientePaso}.`)
                : guiaInactivo?.texto}
            // En el paso del pozo el consejo ya dice lo que falta.
            falta={!puedeSeguir && paso !== 4 ? motivoBloqueo : null}
            titulo={null}
        />
    );

    // Lo que dice la barra del riego minimizada: lo elegido, o qué falta.
    const nombreMetodo = (id) => metodosRiego.find((m) => m.id === id)?.nombre ?? null;
    // Con goteo, también la manguera (una para toda la parcela).
    const textoGotero = hayGoteo
        ? ` · goteros ${(() => { const o = presetsGotero.find((x) => x.id === goteroPresetId); return o ? `cada ${Math.round(o.separacion_m * 100)} cm` : 'sin elegir'; })()}`
        : '';
    const resumenRiego = (() => {
        if (mismoParaTodos) {
            return nombreMetodo(metodoRiegoId) ? `Todos con ${nombreMetodo(metodoRiegoId)}${textoGotero}` : 'Elige el método para todos';
        }
        const partes = grupos.map((g) => {
            const m = nombreMetodo(riegoPorCultivo[cultivoPorNombre(g.cultivo)?.id] ?? metodoRiegoId);
            return m ? `${g.cultivo}: ${m}` : null;
        });
        if (!partes.length || partes.some((x) => !x)) return 'Toca para elegir, o mantén presionado un cultivo';
        return partes.join(' · ') + textoGotero;
    })();
    // Desde el mapa (mantener presionado un cultivo, paso 3): su método, o
    // el mismo para todos.
    const riegoDeCultivo = (cultivoId, metodoId) => {
        // Elegir uno suelta el "todos igual": el común sigue de respaldo
        // para los demás cultivos (`riegoPorCultivo[id] ?? metodoRiegoId`).
        setMismoParaTodos(false);
        setRiegoPorCultivo((p) => ({ ...p, [cultivoId]: metodoId }));
        avisoOk(`${cultivoPorId(cultivoId)?.nombre ?? 'Cultivo'} con ${nombreMetodo(metodoId) ?? 'ese método'}.`);
    };
    const riegoParaTodos = (metodoId) => {
        setMismoParaTodos(true);
        setMetodoRiegoId(metodoId);
        avisoOk(`Todos los cultivos con ${nombreMetodo(metodoId) ?? 'ese método'}.`);
    };

    // El formulario del riego (paso 3): en escritorio, en su panel; en
    // táctil, dentro de la hoja.
    // Qué falta del riego, dicho por cultivo (es obligatorio): el estado de
    // arriba del formulario, en el panel y en la hoja. Pedido: "hay secciones
    // que no te dan retro, como el de riego… no dice llena este campo".
    const cultivosSinRiego = paso !== 3 || mismoParaTodos ? []
        : grupos.filter((g) => (riegoPorCultivo[cultivoPorNombre(g.cultivo)?.id] ?? metodoRiegoId) == null)
            .map((g) => g.cultivo);
    const estadoRiego = paso === 3 && (
        <Renglon lines="none" className={`riego-estado riego-estado--${puedeSeguir ? 'listo' : 'falta'}`}>
            <IonIcon slot="start" icon={puedeSeguir ? checkmarkCircle : alertCircleOutline}
                     color={puedeSeguir ? 'success' : 'warning'} aria-hidden="true" />
            <Rotulo className="ion-text-wrap">
                <span role="status" aria-live="polite">
                    {puedeSeguir
                        ? 'Listo: ya elegiste cómo se riega todo.'
                        : mismoParaTodos
                            ? 'Obligatorio: elige el método para todos los cultivos.'
                            : `Obligatorio: falta elegir cómo se riega ${cultivosSinRiego.join(', ') || 'cada cultivo'}.`}
                </span>
            </Rotulo>
            {puedeSeguir && hojaRiego && (
                <Boton slot="end" tam="sm" className="alta-parcela__seguir-hoja" onClick={() => { setHojaRiego(false); avanzar(); }}>
                    Continuar
                </Boton>
            )}
        </Renglon>
    );
    const formRiego = (
        <>
                                {estadoRiego}

                                {/* ── El atajo: todo igual ────────────────
                                    ANTES del reparto por cultivo, no
                                    después. Iba debajo (ver el historial de
                                    este archivo) razonando que "lo normal es
                                    decidir cultivo por cultivo, y esto es
                                    solo el atajo" — cierto, pero puesto al
                                    final el atajo dejaba de servir para lo
                                    que es un atajo: para llegar a él había
                                    que pasar primero por el panel de reparto
                                    entero, cultivo por cultivo, que es
                                    justo lo que se quería evitar. Reportado
                                    tal cual: "esto no va hasta el final,
                                    va arriba, previo a [repartir] por
                                    cultivo, al final no sirve".

                                    La casilla lo dice con todas sus letras
                                    en vez de dejarlo a la interpretación de
                                    un "(opcional)" en la etiqueta, y el
                                    reparto de abajo se sigue ocultando
                                    mientras está marcada: si todo se riega
                                    igual, no hay nada que repartir, y
                                    dejarlo a la vista invita a tocar algo
                                    que no va a contar. */}
                                <Seccion className="alta-parcela__lista">
                                    <Renglon lines={mismoParaTodos ? 'full' : 'none'}>
                                        <SpringCheck
                                            checked={mismoParaTodos}
                                            onIonChange={(e) => {
                                                const marcado = e.detail.checked;
                                                setMismoParaTodos(marcado);
                                                // Al desmarcarlo se suelta el
                                                // método común: si se quedara
                                                // puesto seguiría mandando por
                                                // detrás sobre los cultivos
                                                // que no tienen el suyo.
                                                if (!marcado) setMetodoRiegoId(null);
                                            }}
                                        >
                                            Regar todos los cultivos igual
                                        </SpringCheck>
                                    </Renglon>

                                    {mismoParaTodos && (
                                        <Renglon lines="none">
                                            {(cargandoCatalogos || metodosRiego.length === 0) ? (
                                                <span className="esqueleto__textos">
                                                    <Hueso ancho="18%" alto={11} />
                                                    <Hueso ancho="55%" alto={17} />
                                                </span>
                                            ) : (
                                                <GlideSelect
                                                    label="Con qué se riega todo"
                                                    labelPlacement="stacked"
                                                    placeholder="Elige el método"
                                                    value={metodoRiegoId}
                                                    onIonChange={(e) => setMetodoRiegoId(e.detail.value)}
                                                >
                                                    {/* La lista sale ENTERA de la base: si
                                                        mañana se da de alta un método nuevo
                                                        desde el panel, aparece sin tocar código. */}
                                                    {metodosRiego.map((m) => (
                                                        <Opcion key={m.id} value={m.id}>{m.nombre}</Opcion>
                                                    ))}
                                                </GlideSelect>
                                            )}
                                        </Renglon>
                                    )}
                                </Seccion>

                                {/* El reparto por cultivo se oculta con el
                                    atajo marcado: si todo se riega igual, no
                                    hay nada que repartir, y dejarlo a la
                                    vista invita a tocar algo que no va a
                                    contar. */}
                                {!mismoParaTodos && <PasoRiegoCultivos
                                    grupos={grupos}
                                    metodoParcelaId={metodoRiegoId}
                                    porCultivo={riegoPorCultivo}
                                    onCambio={(cultivoId, metodo) => setRiegoPorCultivo(
                                        (p) => ({ ...p, [cultivoId]: metodo }))}
                                />}

                                {/* El otro eje del goteo. Va FUERA del
                                    `!mismoParaTodos` porque es de la parcela
                                    entera —una parcela se tiende con una
                                    cinta— y el atajo "todo igual" es
                                    justamente el caso más común: dentro del
                                    reparto, la pregunta desaparecería para
                                    casi todo el mundo. */}
                                {hayGoteo && <PasoSeparacionGoteros
                                    valor={goteroPresetId}
                                    onCambio={setGoteroPresetId}
                                />}
        </>
    );

    return (
        // `backdropDismiss={false}`: aquí se pinta el reparto de cultivos mecate
        // a mecate, y un toque despistado en el fondo tiraba el modal y se
        // llevaba todo ese trabajo por delante (visto en pruebas: al fallar un
        // toque junto al borde del mini-mapa).
        //
        // ── Salir desde cualquier paso ──────────────────────────────────────
        // Con `breakpoints` el modal es una HOJA de Ionic: nace a pantalla
        // completa (`initialBreakpoint={1}`) y se puede BAJAR para cerrarla,
        // con el dedo o con el ratón desde el asa. Eso resuelve lo que se
        // reportó —"para cancelar tengo que darle a atrás hasta el principio"—
        // sin meter un segundo botón en la esquina izquierda, que era lo
        // confuso.
        //
        // En ESCRITORIO también, a propósito. Se probó dejarlo allí como modal
        // normal centrado y se prefirió la hoja: "me gustaba más el modal de
        // antes que podía bajarse, salía más info y no estabas como en un
        // modal flotante". Lo que fallaba en escritorio era la sensación del
        // arrastre, no la idea; se ajusta con CSS (ver NuevaParcelaModal.css:
        // la hoja ocupa el alto entero y el asa tiene una diana grande).
        //
        // El clic fuera se deja habilitado ADEMÁS del arrastre, porque en un
        // escritorio es lo primero que se intenta. Los dos caminos pasan por la
        // misma pregunta.
        //
        // ── `canDismiss`: por qué NO es siempre la función ──────────────────
        // Se reportó que en escritorio la hoja "no baja con el ratón, no se
        // siente fluido". No era el ratón: era esto.
        //
        // En el gesto de hoja de Ionic (@ionic/core, modal/gestures/sheet.js)
        // hay una bandera `canDismissBlocksGesture`, que se enciende cuando
        // `canDismiss` NO es `true` —una función cuenta como bloqueo—. Con ella
        // encendida y `breakpoints=[0, 1]`, el umbral a partir del cual aplica
        // resistencia elástica sale en 0, o sea DESDE EL PRIMER PÍXEL: todo el
        // arrastre pasa por `calculateSpringStep`. Medido: 560 px de recorrido
        // del ratón movían la hoja 19 px. Es el "no baja" exactamente.
        //
        // Es deliberado por parte de Ionic —una hoja que pregunta antes de
        // cerrarse no debe poder tirarse de un manotazo— pero se estaba
        // pagando SIEMPRE, también en el paso 1, donde no hay nada que
        // proteger. Así que el guardián se pone solo cuando hay algo que
        // perder: sin reparto ni nombre, `true` y el arrastre sigue al puntero
        // 1:1. Con reparto, vuelve la resistencia (que ahí sí avisa de que esa
        // hoja no se tira sin más) y al soltar Ionic llama a la función, que
        // abre la pregunta.
        <IonModal
            ref={modalRef}
            className={`alta-parcela${isTouch ? ' alta-parcela--tactil' : ''}${mapaCompleto ? ' alta-parcela--mapa-completo' : ''}${guiaInactivo?.llama ? ` alta-parcela--llama-${guiaInactivo.llama}` : ''}`}
            isOpen={isOpen}
            onDidDismiss={cancelar}
            backdropDismiss
            // En táctil, PANTALLA COMPLETA desde el primer paso: antes abría
            // como hoja y al llegar al mapa "se volvía" pantalla completa
            // (reportado: "primero sale como modal, luego se vuelve pantalla
            // completa"). Hoja con tirador solo en escritorio.
            breakpoints={isTouch ? undefined : [0, 1]}
            initialBreakpoint={isTouch ? undefined : 1}
            // Sin tirador: arriba ya está la × (o «Cancelar») para cerrar, y
            // la barrita sola no decía nada (reportado).
            handle={false}
            canDismiss={hayTrabajo ? confirmarSalida : true}
        >
            {menu.elemento}
            <Cabecera
                variante="hoja"
                inicio={(
                    <>
                        {/* En el primer paso se abandona el alta; en los demás
                            se retrocede. Un único botón que cambia de papel,
                            que es como se comporta la esquina izquierda de una
                            barra de navegación.

                            Se probó poner "Cancelar" AL LADO del botón de
                            atrás, para poder abandonar desde cualquier paso.
                            Se descartó: dos botones juntos en la misma esquina,
                            uno que retrocede un paso y otro que lo tira todo,
                            se confunden entre sí (reportado). La salida desde
                            cualquier paso existe, pero por el gesto de bajar la
                            hoja — ver `breakpoints` más abajo. */}
                        {paso === 1
                            ? <Boton variante="claro" disabled={guardando} onClick={salir}>Cancelar</Boton>
                            : <Boton variante="claro" disabled={guardando} icono={chevronBack} onClick={() => { setSentido('atras'); setPaso(paso - 1); }}>Atrás</Boton>}
                    </>
                )}
                titulo={(
                    <>
                        {PASOS[paso - 1].titulo}
                        {PASOS[paso - 1].opcional && !isTouch && (
                            <span className="nueva-parcela__opcional"> (opcional)</span>
                        )}
                    </>
                )}
                /* ── Dónde vive la acción principal, por piel (§14) ──────
                        En iOS, la acción de una hoja modal va en la BARRA DE
                        NAVEGACIÓN, arriba a la derecha, en negrita y azul del
                        sistema: es lo que hacen Contactos al crear un contacto
                        o Calendario al crear un evento. Un botón de bloque al
                        pie es vocabulario de Material y era justo lo que hacía
                        que la pantalla no se leyera como iOS.

                        En Material se queda abajo, a ancho completo, que es su
                        convención. Los tokens son los mismos; lo que cambia es
                        la forma. */
                // La mano: retomar la guía en cualquier paso (si se cerró sin
                // querer no había por dónde volver; reportado).
                fin={<>{!guiado && onGuiar && (
                    <Boton variante="claro" className="boton--icono boton--guia" aria-label="Guíame paso a paso"
                           title="Guíame paso a paso" onClick={onGuiar}><Mascota animo="saludo" tam={24} /></Boton>
                )}{esModoIOS() ? (
                    <Boton tam="sm" className="alta-parcela__seguir" cargando={esUltimo && guardando} disabled={!puedeSeguir || guardando} onClick={avanzar} data-chispa>
                        {esUltimo && guardando ? textoTrabajando : textoAccion}
                    </Boton>
                ) : paso > 1 && (
                    <Boton variante="claro" icono={closeOutline} disabled={guardando}
                        aria-label="Cerrar y salir del trazado" onClick={salirDelTodo} />
                )}</>}
            >
                {/* Progreso: los pasos de React Bits (bits/Stepper), decidido
                    con el usuario en lugar del IonProgressBar. Dice cuántos
                    hay, cuál toca y cuáles están hechos, y un paso hecho se
                    puede tocar para volver a él (adelante, solo con
                    "Continuar": ahí se valida). */}
                <Stepper
                    pasos={PASOS}
                    actual={paso}
                    etiqueta="Pasos del alta de la parcela"
                    onIrA={(n) => { setSentido('atras'); setPaso(n); }}
                />
            </Cabecera>

            <IonContent ref={contenidoRef}>
                {/* ── Guardando: que SE VEA ─────────────────────────────
                    Reportado: "calculo un área grande, doy a guardar, no
                    sale nada, insisto y dice que ya se está guardando, y se
                    cierra de la nada". Una parcela grande son varias
                    peticiones (la parcela, cada zona, el reparto entre
                    zonas): mientras viajan, la hoja lo dice y no se toca. */}
                {guardando && (
                    <div className="alta-parcela__guardando" role="status" aria-live="polite">
                        <LatticeLoader />
                        <strong>{esInvitado ? 'Terminando tu parcela…' : 'Guardando tu parcela…'}</strong>
                        <Nota>
                            {`${textoMecates(area)}${zonasExtra.length ? ` en ${zonasExtra.length + 1} zonas` : ''}. `}
                            No cierres esta pantalla; tarda unos segundos.
                        </Nota>
                    </div>
                )}
                {/* Cada paso se MONTA solo al llegar a él. No es un `display:
                    none` sobre todo el árbol: el mini-mapa del paso 2 abre
                    conexiones y descarga teselas en cuanto existe, y ese
                    trabajo no debe ocurrir mientras el usuario está en el paso
                    1 —puede no llegar nunca al 2, o cancelar antes—. */}

                {/* ── 1. Lo que marcaste ─────────────────────────────────────
                    Lectura, no campos: es el resultado del trazado. Si el
                    usuario quiere otra superficie vuelve al mapa y la traza
                    otra vez; un número editable haría creer que el dibujo se
                    ajusta a lo que escriba. */}
                {paso === 1 && (
                    <div key="paso1" className={`alta-parcela__paso alta-parcela__paso--${sentido} lq-stagger`}>
                        <Seccion>
                            <Renglon>
                                <IonIcon slot="start" icon={resizeOutline} color="primary" />
                                <Rotulo>Superficie</Rotulo>
                                <Nota slot="end" style={{ fontWeight: 700 }}>{textoMecates(area)}</Nota>
                            </Renglon>
                            <Renglon>
                                <IonIcon slot="start" icon={leafOutline} color="medium" />
                                <Rotulo>Equivale a</Rotulo>
                                <Nota slot="end">{textoArea(area)}</Nota>
                            </Renglon>
                            <Renglon lines="none">
                                <IonIcon slot="start" icon={locationOutline} color="medium" />
                                <Rotulo>Esquinas marcadas</Rotulo>
                                <Nota slot="end">{vertices.length}</Nota>
                            </Renglon>
                        </Seccion>

                        <Nota className="ion-margin" style={{ display: 'block', fontSize: '0.78rem' }}>
                            Comprueba que es la tierra que querías marcar. En el
                            siguiente paso repartes qué se siembra en cada mecate.
                        </Nota>

                        {/* Qué se le va a calcular a esa tierra, dibujado. Aquí
                            y no en el paso final: es el momento en que el
                            usuario ya midió su parcela y todavía no sabe a
                            dónde lleva esto. Además llena el hueco que dejaba
                            este paso en pantalla ancha, que era una lista de
                            tres renglones sobre medio metro de vacío. */}
                        <InfoEnHoja texto="¿Qué se calcula con esto?" titulo="Tu sistema de riego">
                            <DiagramaSistema />
                        </InfoEnHoja>
                        {fichaSitio}
                    </div>
                )}

                {/* ── 2. Reparto de cultivos ─────────────────────────────────
                    Va antes de los datos porque es la decisión que da sentido
                    al resto: de aquí salen las áreas y los Kc con los que se
                    dimensiona el sistema de riego. */}
                {/* ── 2 y 3: el MISMO contenedor y la MISMA instancia ─────
                    `key` fija a propósito. Con una key por paso, React
                    desmontaba PintorMecates al pasar del reparto al riego y
                    lo volvía a montar al retroceder — y ese componente pide
                    prestado el lienzo del mapa principal, así que cada ida y
                    vuelta era un portal que se mueve, una cámara que se
                    restaura y se vuelve a encuadrar, y un contexto WebGL
                    zarandeado sin necesidad. Manteniéndolo vivo, el mapa
                    sigue exactamente donde estaba. */}
                {(paso === 2 || paso === 3 || paso === 4) && (
                    <div key="mapa" className={`alta-parcela__paso${mapaCompleto ? '' : ` alta-parcela__paso--${sentido}`} ion-padding`}>
                        {/* Hasta que la transición asienta se enseña un hueco
                            del mismo alto que el mapa: sin él, el contenido
                            aparecería de golpe empujando la paleta hacia abajo
                            —un salto peor que el tirón que se quería evitar—. */}
                        {!pasoAsentado && <div className="alta-parcela__reserva" aria-hidden="true" />}
                        {/* Uno u otro, nunca los dos: los dos piden prestado
                            el MISMO lienzo (`onPintorMontado`/
                            `onPintorDesmontado`, ver el comentario grande de
                            PintorMecates.jsx) — un solo dueño del portal a la
                            vez. Al pasar de 3 a 4, React desmonta el pintor
                            (que devuelve el lienzo) y monta la cuadrícula
                            (que lo vuelve a pedir), en ese orden. */}
                        {pasoAsentado && paso !== 4 && <PintorMecates
                            vertices={vertices}
                            angulo={angulo}
                            onCambiarAngulo={setAngulo}
                            celdas={celdasVigentes}
                            onCambio={setCeldas}
                            expandidas={expandidas}
                            onCambioExpandidas={setExpandidas}
                            onAntesDeCambiar={registrarEstadoAnterior}
                            puedeDeshacer={pilaDeshacer.length > 0}
                            puedeRehacer={pilaRehacer.length > 0}
                            onDeshacer={deshacer}
                            onRehacer={rehacer}
                            mapa={mapa}
                            onPintorMontado={onPintorMontado}
                            onPintorDesmontado={onPintorDesmontado}
                            baseLayerActual={baseLayerActual}
                            onCambiarBaseLayer={onCambiarBaseLayer}
                            onCapasCambian={onCapasCambian}
                            // En el paso del riego el mapa se queda a la
                            // vista pero deja de pintar: ahí el reparto ya
                            // está hecho y el mapa sirve para VER sobre qué
                            // se está decidiendo, no para cambiarlo.
                            soloLectura={paso === 3}
                            riegoPorCultivo={paso === 3 ? riegoPorCultivo : null}
                            metodoParcelaId={metodoRiegoId}
                            completa={mapaCompleto}
                            onRiegoCultivo={riegoDeCultivo}
                            onAjustandoRejilla={setAjustandoRejilla}
                            goteros={{ opciones: presetsGotero, valor: goteroPresetId, onCambio: setGoteroPresetId }}
                            onRiegoTodos={riegoParaTodos}
                            masOpciones={paso === 3 && isTouch ? [
                                { texto: 'Cómo riegas cada cultivo', icono: waterOutline, alElegir: () => setHojaRiego(true) },
                                { texto: '¿Goteo o aspersión? La diferencia', icono: informationCircleOutline, alElegir: () => setInfoRiego(true) },
                            ] : null}
                        />}
                        {pasoAsentado && paso === 4 && (
                            <>
                                {/* "Anexar otra infraestructura" — pedido
                                    explícito: poder tener mecates repartidos
                                    en una geometría con suficientes bombas,
                                    por si hay dos pozos, uno por conjunto de
                                    mecates. Zona 1 SIEMPRE visible, aunque
                                    no haya ninguna extra (así se ve igual
                                    que hoy en el caso normal). */}
                                {!pilaAbajo && filaZonas}
                                <CuadriculaPozo
                                    vertices={vertices}
                                    celdas={celdasVigentes}
                                    angulo={angulo}
                                    expandidas={expandidas}
                                    riegoPorCultivo={riegoPorCultivo}
                                    metodoRiegoId={metodoRiegoId}
                                    mapa={mapa}
                                    onPintorMontado={onPintorMontado}
                                    onPintorDesmontado={onPintorDesmontado}
                                    onCapasCambian={onCapasCambian}
                                    puntoEquipo={puntoEquipoActivo}
                                    onCambiarPuntoEquipo={marcarPozoAMano}
                                    encuadrarPozo={encuadrarPozo}
                                    onRedConduccion={cambiarRedActiva}
                                    orientacionEquipo={orientacionActiva}
                                    onCambiarOrientacion={cambiarOrientacionActiva}
                                    pozoExistente={pozoExistenteActivo}
                                    onCambiarPozoExistente={cambiarPozoExistenteActivo}
                                    otrasZonas={otrasZonas}
                                    numeroZonaActiva={zonaActiva}
                                    zonasManuales={zonasManuales}
                                    onAsignarZona={asignarZonaManual}
                                    sinTuberia={sinTuberiaPorZona[zonaActiva] ?? VACIO}
                                    onQuitarTuberia={quitarTuberiaActiva}
                                    completa={mapaCompleto}
                                />
                                {/* ── Sin marcar el pozo: al menos, qué tan lejos ──
                                    Solo con la Zona 1 a la vista y sin pozo:
                                    en cuanto se toca el mapa, la distancia se
                                    mide del dibujo y esto desaparece. */}
                                {pilaAbajo ? (
                                    // Táctil: abajo, juntas y apiladas, la
                                    // distancia al pozo MINIMIZADA (abre su
                                    // hoja) y la fila de zonas — nada se tapa
                                    // con nada, sin depender de medidas.
                                    <>
                                        <div className="alta-parcela__abajo">
                                            {verSinMarcar && (
                                                <BarraHoja
                                                    icono={helpCircleOutline}
                                                    titulo="¿No sabes dónde marcarlo?"
                                                    resumen={resumenPozo}
                                                    tono={puntoEquipoActivo ? 'normal' : 'pendiente'}
                                                    onClick={() => setHojaPozo(true)}
                                                />
                                            )}
                                            {filaZonas}
                                        </div>
                                        <HojaPaso abierta={hojaPozo && verSinMarcar} onCerrar={() => setHojaPozo(false)} titulo="¿No sabes dónde marcarlo?">
                                            {seccionSinMarcar}
                                        </HojaPaso>
                                    </>
                                ) : verSinMarcar && seccionSinMarcar}
                            </>
                        )}

                        {paso === 3 && (
                            // En pantalla completa, panel flotante sobre el
                            // mapa (NuevaParcelaModal.css): debajo del mapa
                            // fijo quedaba tapado y el paso no se podía
                            // completar.
                            isTouch ? (
                                // Táctil: minimizado por defecto; la barra
                                // dice lo elegido o lo que falta, y tocarla
                                // abre la hoja. También se elige manteniendo
                                // presionado un cultivo en el mapa.
                                <>
                                    <div className="alta-parcela__abajo">
                                        <BarraHoja
                                            icono={waterOutline}
                                            titulo="Cómo riegas"
                                            resumen={resumenRiego}
                                            tono={puedeSeguir ? 'normal' : 'pendiente'}
                                            onClick={() => setHojaRiego(true)}
                                        />
                                    </div>
                                    <HojaPaso abierta={hojaRiego} onCerrar={() => setHojaRiego(false)} titulo="Cómo riegas">
                                        {formRiego}
                                    </HojaPaso>
                                    <InfoEnHoja abierta={infoRiego} onCerrar={() => setInfoRiego(false)} titulo="Goteo y aspersión">
                                        <DiagramaRiego />
                                    </InfoEnHoja>
                                </>
                            ) : (
                            <div className="paso-riego">

                                {/* SIEMPRE, no solo con método de parcela
                                    elegido.
                                    Estaba condicionado, y eso invertía la
                                    relación: el método de toda la parcela
                                    pasaba a ser un requisito para poder
                                    repartir, cuando es justo al revés — es un
                                    atajo para cuando todo se riega igual, y
                                    quien quiera método por cultivo no tendría
                                    que pasar por él. Se reportó como "debe ser
                                    opcional, activarlo hace que ya no podamos
                                    repartir". El backend ya lo admite sin él
                                    (metodo_riego_id es opcional en
                                    gis/routes.py). */}
                                {/* ANTES de preguntar, enseñar la diferencia.
                                    La elección decide cuánta agua hay que
                                    mover, qué bomba cumple y cuánto cuesta el
                                    sistema, y se estaba pidiendo con dos
                                    palabras que sólo significan algo para
                                    quien ya las conoce. La diferencia es
                                    geométrica —uno moja el cuadro entero y el
                                    otro deja seco en medio— y eso se ve en un
                                    dibujo, no se lee. */}
                                <InfoEnHoja texto="¿Goteo o aspersión? Ver la diferencia" titulo="Goteo y aspersión">
                                    <DiagramaRiego />
                                </InfoEnHoja>
                                {formRiego}
                                {fichaSitio}
                            </div>
                            )
                        )}
                    </div>
                )}

                {/* ── 5. Datos de la parcela ─────────────────────────────── */}
                {paso === 5 && (
                    <div key="paso5" className={`alta-parcela__paso alta-parcela__paso--${sentido} lq-stagger`}>
                        <Seccion>
                            <Renglon>
                                <Campo
                                    label="Nombre"
                                    placeholder="Por ejemplo, Parcela del cenote"
                                    value={nombre}
                                    onIonInput={(e) => setNombre(e.detail.value)}
                                    maxLength={40}
                                    autoCapitalize="sentences"
                                />
                            </Renglon>
                            <Renglon lines="none">
                                {/* SOLO LECTURA: sale de la geocodificación inversa
                                    sobre las coordenadas que se acaban de
                                    trazar, así que ya está resuelto y no hay
                                    nada que teclear. Editable invitaba a
                                    cambiarlo a mano y a que dejara de
                                    corresponderse con el punto marcado, que es
                                    de donde salen los datos de clima del
                                    dimensionamiento. */}
                                <Campo
                                    label="Municipio"
                                    placeholder={municipio === null ? 'Buscando…' : 'Sin determinar'}
                                    value={municipio ?? ''}
                                    readOnly
                                />
                                {municipio === null && <LatticeLoader soloGlifo cellSize={4} slot="end" />}
                            </Renglon>
                        </Seccion>
                        {fichaSitio}

                        <Seccion className="alta-parcela__temporada">
                            <SeccionTitulo>¿Cuándo siembras?</SeccionTitulo>
                            <PreguntaTemporada value={temporadaId} onCambio={setTemporadaId} />
                            <Nota className="ion-margin-horizontal" style={{ display: 'block', fontSize: '0.78rem' }}>
                                Si solo siembras en una temporada, el sistema sale más chico y barato, y
                                aguanta la siembra más exigente de esa temporada. Si no estás seguro, deja
                                «No sé»: aguanta todo el año.
                            </Nota>
                        </Seccion>

                        <Nota className="ion-margin" style={{ display: 'block', fontSize: '0.78rem' }}>
                            Se guarda en este dispositivo. Todavía no se calcula el sistema de
                            riego; eso es un paso aparte.
                        </Nota>
                    </div>
                )}
                {/* En iOS la acción vive arriba y no hay pie donde explicar por
                    qué está bloqueada, así que el motivo se dice al final del
                    contenido — cerca de lo que hay que completar, no de un
                    botón que está en la otra punta de la pantalla. */}
                {esModoIOS() && !puedeSeguir && (
                    <Nota className="ion-margin" style={{ display: 'block', fontSize: '0.78rem' }}>
                        {motivoBloqueo}
                    </Nota>
                )}
            </IonContent>

            {/* Pie SOLO en Material (ver el comentario de la cabecera): allí la
                acción principal a ancho completo abajo es la convención. En iOS
                este bloque no se monta y la acción vive en la barra. */}
            {isOpen && guiado && (
                <GuiaAsistente
                    paso={paso}
                    mapa={mapa}
                    vertices={vertices}
                    nCultivos={grupos.length}
                    // Los mecates aún sin cultivo (su centro): la mano pinta
                    // en uno de verdad, no en la raya del medio.
                    mecatesLibres={celdasParcela.filter((c) => !celdasVigentes[c.clave]).map((c) => c.centro)}
                    puedeSeguir={puedeSeguir}
                    hojaRiego={hojaRiego}
                    onSaltar={onSaltarGuia}
                    onReiniciar={reiniciarPaso}
                    onIrAlPaso={(n) => setPaso(n)}
                    // «Paso anterior» de la burbuja: lo mismo que «Atrás».
                    onAnterior={() => { if (paso === 1) { salir(); return; } setSentido('atras'); setPaso((p) => Math.max(1, p - 1)); }}
                />
            )}
            {esModoIOS() && isOpen && ayudaPaso(true)}
            {!esModoIOS() && (
                <IonFooter className="alta-parcela__pie">
                    {isOpen && ayudaPaso(false)}
                    <IonToolbar>
                        <div className="ion-margin-horizontal">
                            {/* Apagado de verdad solo al guardar. Si falta algo,
                                el botón se ve apagado pero RESPONDE: vibra y
                                dice qué falta (pedido: "dar buen feedback").
                                Un botón muerto no explica nada. */}
                            {/* En táctil: alto de pulgar, con el AGUA de los
                                botones destacados (como "Dimensionar") cuando
                                se puede seguir, y con lo que falta escrito en
                                él cuando no. */}
                            <Boton
                                bloque
                                tam={isTouch ? 'lg' : 'md'}
                                // La animación dice lo que VIENE: sembrar (de
                                // "lo que marcaste" al reparto), regar (del
                                // reparto al riego), marcar el pozo (del riego
                                // al pozo). Pedido.
                                destacado={puedeSeguir ? (paso === 1 ? 'siembra' : paso === 3 ? 'pozo' : 'agua') : false}
                                // `alta-parcela__seguir`: lo señala la mano guía (GuiaAsistente).
                                className={`alta-parcela__seguir${!puedeSeguir ? ' alta-parcela__seguir--bloqueado' : isTouch ? ' alta-parcela__seguir--listo' : ''}`}
                                aria-disabled={!puedeSeguir}
                                aria-description={!puedeSeguir ? motivoBloqueo : undefined}
                                cargando={esUltimo && guardando}
                                disabled={guardando}
                                // "Continúa, continúa": tres flechas que se
                                // encienden en cascada hacia delante (un ">"
                                // quieto no invitaba a seguir). Como ADORNO,
                                // fuera del texto: dentro, su vaivén lo
                                // recortaba a "Continuar…".
                                adorno={isTouch && puedeSeguir && !esUltimo && !guardando ? (
                                    <span className="alta-parcela__flechas" aria-hidden="true">
                                        <IonIcon icon={chevronForward} />
                                        <IonIcon icon={chevronForward} />
                                        <IonIcon icon={chevronForward} />
                                    </span>
                                ) : null}
                                onClick={puedeSeguir ? avanzar : avisarBloqueo}
                                data-chispa
                            >
                                {esUltimo && guardando ? textoTrabajando
                                    : !puedeSeguir ? motivoCorto : textoBoton}
                            </Boton>
                        </div>
                        {/* En táctil el motivo va dentro del botón: el pie
                            mide siempre lo mismo y nada salta encima del
                            mapa (reportado: "conforme salen cosas, se
                            mueven"). */}
                        {/* También en escritorio, el motivo va DENTRO del botón:
                            el renglón de abajo cambiaba el alto del pie y lo
                            descuadraba (reportado con captura). La ayuda ya
                            dice el detalle. */}
                    </IonToolbar>
                </IonFooter>
            )}

        </IonModal>
    );
};

export default NuevaParcelaModal;
