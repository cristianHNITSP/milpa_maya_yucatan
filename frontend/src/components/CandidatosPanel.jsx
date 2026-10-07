import { Fragment, useEffect, useState, useCallback, useRef, startTransition } from 'react';
import { IonIcon, useIonAlert } from '@ionic/react';
import SpringCheck from './bits/SpringCheck';
import { ConDeslizar } from './bits/SwipeRow';
import { punteroFino } from '../utils/puntero';
import {
    checkmarkCircleOutline, checkmarkDoneOutline, closeCircleOutline, locationOutline,
    pricetagOutline, alertCircleOutline, refreshOutline, openOutline, searchOutline,
    timeOutline, warningOutline,
} from 'ionicons/icons';
import { Hueso, SkeletonList } from './LoadingSkeletons';
import Cargado from './bits/Cargado';
import ListaVacia from './ListaVacia';
import Paginador from './Paginador';
import BarraSeleccionMasiva from './BarraSeleccionMasiva';
import useSeleccionMasiva from '../hooks/useSeleccionMasiva';
import './CandidatosPanel.css';
import CatalogoItemPanel from './CatalogoItemPanel';
import TablaComparativaCandidatos from './TablaComparativaCandidatos';
import FilaDesplegable from './FilaDesplegable';
import EnlacesCandidato from './EnlacesCandidato';
import EstadoBusquedaTiendas from './EstadoBusquedaTiendas';
import LqBtn from './ui/LqBtn';
import HistorialCandidato from './HistorialCandidato';
import useBusquedaTiendas from '../hooks/useBusquedaTiendas';
import {
    listarCandidatos, descartarCandidato, descartarVariosCandidatos, aprobarCandidato,
    editarCandidato, listarCatalogo, buscarMasTiendasCandidato,
} from '../utils/catalogoAdmin';
import { RECURSOS_CATALOGO } from '../pages/data/catalogoCampos.data';
import { avisarResultadoMasivo } from '../utils/accionMasiva';
import { avisoOk, avisoError } from '../utils/avisos';
import { consumirFiltroCandidatos, onSeccionAdmin, onCandidatosCambiados } from '../utils/busquedasEnCurso';
import { cuando } from '../utils/formatoAviso';
import GlideSelect, { Opcion } from './bits/GlideSelect';
import { Seccion, SeccionTitulo, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';
import Pastilla from './bits/Pastilla';
import OpcionFiltro from './bits/OpcionFiltro';
import Counter from './bits/Counter';
import { recargarTrasQuitar } from '../utils/paginacion';

// tipo_producto (backend, singular) → recurso (frontend, plural) — mismo
// mapeo que _RECURSOS en backend/app/catalogo/routes.py, del lado del
// cliente, porque RECURSOS_CATALOGO/catalogoAdmin.js ya hablan en plural.
const RECURSO_DE_TIPO = {
    bomba: 'bombas', panel_solar: 'paneles', controlador: 'controladores', tuberia: 'tuberias',
};

// "Hace 2 días" — mismo formateador que ya usa MiResumenPage.jsx/ProfilePage.jsx.
const FORMATO_RELATIVO = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' });
function relativo(iso) {
    if (!iso) return '';
    const diffMs = new Date(iso).getTime() - Date.now();
    const dias = Math.round(diffMs / 86_400_000);
    if (dias === 0) return 'hoy';
    if (Math.abs(dias) < 30) return FORMATO_RELATIVO.format(dias, 'day');
    const meses = Math.round(dias / 30);
    return FORMATO_RELATIVO.format(meses, 'month');
}

const ETIQUETA_TIPO = {
    bomba: 'Bomba', panel_solar: 'Panel solar', controlador: 'Controlador', tuberia: 'Tubería/manguera',
};

/**
 * Qué le falta a un candidato para poder aprobarse tal cual está —
 * cruzando los campos OBLIGATORIOS del recurso real (los mismos que exige
 * el formulario de alta) contra lo que ya trae: marca/modelo/precio_mxn de
 * la fila, el resto en `specs_detectadas`. Aparte del componente para que
 * la insignia de cada tarjeta y el filtro "Listos para aprobar" (que va al
 * servidor, ver `_condicion_candidato_completo` en catalogo/routes.py)
 * describan el mismo criterio, aunque uno viva en Python y este en JS.
 */
function camposFaltantes(c) {
    const recurso = RECURSO_DE_TIPO[c.tipo_producto];
    const campos = RECURSOS_CATALOGO[recurso]?.campos ?? [];
    const enFila = { marca: c.marca, modelo: c.modelo, precio_mxn: c.precio_mxn };
    return campos
        .filter((campo) => campo.requerido)
        .filter((campo) => {
            const valor = campo.clave in enFila ? enFila[campo.clave] : c.specs_detectadas?.[campo.clave];
            return valor === undefined || valor === null || valor === '';
        })
        .map((campo) => campo.label);
}

// Campos del panel "Completar" — mismo componente (CatalogoItemPanel) y
// misma mecánica que el resto de Administración: acordeón bajo la fila,
// modo lectura hasta dar "Editar", aviso de descartar cambios al cerrar.
// Reportado: "usar el panel que ya usamos en todas las secciones [...]
// misma funcionalidad". NO es el alta/edición del catálogo real —
// `onGuardar` va a `editarCandidato` (PATCH), que deja el candidato
// 'pendiente'.
// Los enlaces (el que trajo el bot + los que se agreguen a mano) viven
// ahora en su propio botón "Tiendas (N)", con el mismo trato que Catálogo
// (ver EnlacesCandidato.jsx) — no aquí. Reportado: "de las tiendas también
// va aparte, como en el otro".
const CAMPOS_BASE_CANDIDATO = [
    { clave: 'marca', label: 'Marca', tipo: 'texto' },
    { clave: 'modelo', label: 'Modelo', tipo: 'texto' },
    { clave: 'precio_mxn', label: 'Precio (MXN)', tipo: 'numero' },
    { clave: 'tienda', label: 'Tienda', tipo: 'texto' },
    { clave: 'nota_revision', label: 'Nota para quien lo revise', tipo: 'textarea' },
];
const _CLAVES_BASE = new Set(CAMPOS_BASE_CANDIDATO.map((c) => c.clave));

// Reportado: "si es tubería en el candidato debo poder modificar el
// diámetro, costo [...] todo esto yo manualmente" — antes solo se podían
// tocar los cinco campos de arriba, y cualquier dato propio del catálogo
// real (diámetro, potencia, voltaje MPP…) había que esperar hasta el
// modal final de "Revisar y aprobar". Ahora se agregan aquí, tomados de
// la MISMA lista `RECURSOS_CATALOGO[recurso].campos` que ya usa
// `camposFaltantes()` para el badge "Faltan N datos" — lo que el badge
// dice que falta es exactamente lo que se puede rellenar aquí.
//
// Se excluyen tres tipos de campo que no aplican a algo que todavía NO es
// un producto real: `clave` (derivada al aprobar, exigirla aquí dejaría
// TODO candidato sin poder completarse — mismo motivo que
// `_CAMPOS_OBLIGATORIOS_CANDIDATO` en catalogo/routes.py la deja fuera),
// los campos `derivado` (dependen de otro que no está en este formulario)
// y los `toggle` de ciclo de vida del catálogo real (activo/descontinuado/
// riesgo de acabarse) — no significan nada antes de que el candidato sea
// un producto de verdad.
function camposEditarCandidato(tipoProducto) {
    const recurso = RECURSO_DE_TIPO[tipoProducto];
    const extra = (RECURSOS_CATALOGO[recurso]?.campos ?? [])
        .filter((c) => !_CLAVES_BASE.has(c.clave))
        .filter((c) => c.clave !== 'clave' && c.tipo !== 'derivado' && c.tipo !== 'toggle');
    return [...CAMPOS_BASE_CANDIDATO, ...extra];
}

/**
 * Revisión de candidatos — lo que `descubrir_productos_candidatos`
 * (app/tasks.py) encontró buscando en la web abierta. Ver el docstring de
 * `ProductoCandidato` (backend/app/catalogo/models.py): nunca se promueve
 * solo, siempre pasa por aquí (o por el equivalente de admin real, aunque
 * ese panel es solo de consulta — ver admin_panel.py).
 *
 * Reutiliza CatalogoItemPanel (el MISMO formulario que ya usa el alta/
 * edición manual del catálogo) en TRES modos:
 *   · Revisar y aprobar, sin `producto_relacionado_id`: alta NUEVA,
 *     prellenada con lo que el candidato trajo.
 *   · Revisar y aprobar, con `producto_relacionado_id`: EDICIÓN sobre el
 *     producto real ya existente — "¿aplico este cambio de ficha?".
 *   · Completar (sin aprobar): edita el CANDIDATO mismo (marca/modelo/
 *     precio/enlaces), se queda 'pendiente'.
 */
const CandidatosPanel = ({ onCambio } = {}) => {
    // Lo cargado lleva la FIRMA de los filtros con que se pidió: mientras
    // no coincida con los filtros de ahora, se está cargando. Antes la
    // bandera se encendía en un microtask y la lista del filtro anterior
    // se veía un cuadro bajo los controles nuevos (y entraba animada,
    // como si fuera la nueva). Derivado, no hay cuadro de más.
    const [cargado, setCargado] = useState({ firma: null, candidatos: [], meta: null });
    const candidatos = cargado.candidatos;
    const meta = cargado.meta;
    const [pagina, setPagina] = useState(1);
    // Filtros — reportado tal cual: "no me muestra filtros de candidatos".
    // Los tres van al SERVIDOR (ver `cargar` más abajo), no recortan en
    // memoria lo que ya se había cargado — con paginado de 10 en 10, un
    // filtro de cliente solo ve los diez de la página actual. Reportado
    // tal cual: "el filtrado es a nivel frontend y no backend [...]
    // páginas de 10 en 10 los resultados filtrados".
    // ── Los de UNA búsqueda ─────────────────────────────────────────────
    //
    // Al llegar desde el aviso de una búsqueda de categoría ("Ver en
    // Candidatos"), la pestaña abría la cola ENTERA y había que adivinar
    // cuáles eran los tres recién encontrados. Reportado tal cual: "al
    // presionar ver candidatos no hay una sección que me los filtre
    // mejor". El aviso deja pedido `{ tipoProducto, desde }`
    // (`pedirSeccionAdmin` en utils/busquedasEnCurso.js): se aplica al
    // montar, o en el acto si el panel ya estaba abierto. `desde` va al
    // servidor (`?desde=`), como los demás filtros: es un corte por
    // `encontrado_en`, no un recorte de la página que ya se ve.
    const inicial = consumirFiltroCandidatos();
    const [tipoFiltro, setTipoFiltro] = useState(inicial?.tipoProducto || '');
    const [desde, setDesde] = useState(inicial?.desde || null);
    const [soloPeninsula, setSoloPeninsula] = useState(false);
    const [soloListos, setSoloListos] = useState(false);
    const [soloVariasTiendas, setSoloVariasTiendas] = useState(false);
    useEffect(() => onSeccionAdmin((valor, filtro) => {
        if (valor !== 'candidatos' || !filtro) return;
        consumirFiltroCandidatos();
        setTipoFiltro(filtro.tipoProducto || '');
        setDesde(filtro.desde || null);
        setPagina(1);
    }), []);
    const [enRevision, setEnRevision] = useState(null); // { candidato, item, prefill, modo, recurso }
    // El panel de revisión es UNA sola instancia compartida, renderizada
    // DESPUÉS de la lista entera (ver más abajo) — no "debajo de su fila"
    // como haría CatalogoItemPanel en el catálogo normal, porque aquí hay
    // un candidato distinto en cada fila y solo se abre uno a la vez. Con
    // una lista larga, tocar "Revisar y aprobar" en una fila que no es la
    // última abre el panel BIEN ABAJO, fuera de lo que se ve en pantalla
    // — reportado tal cual: "presiono para aceptar... no sale nada,
    // no se quita" (sí pasaba algo, solo que fuera de vista). Se lleva la
    // vista ahí solo, apenas se abre.
    const revisionRef = useRef(null);
    useEffect(() => {
        if (!enRevision) return;
        const menosMovimiento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        // `nearest`: solo se mueve si el panel quedó FUERA de la vista, y lo
        // justo para que asome; si ya se ve, la pantalla no se toca.
        revisionRef.current?.scrollIntoView({ behavior: menosMovimiento ? 'auto' : 'smooth', block: 'nearest' });
    }, [enRevision]);
    // id (del producto real) → producto, SOLO para los candidatos de la
    // página actual que sugieren una actualización. No es un veredicto —
    // el propio `_producto_relacionado` del backend ya avisa que es una
    // seña de texto, no una certeza (ver su docstring) — es lo que
    // permite mostrar "$actual → $candidato" en la tarjeta en vez de que
    // el técnico tenga que abrir la revisión solo para enterarse de si
    // el precio nuevo conviene.
    const [productosRelacionados, setProductosRelacionados] = useState({});
    const [presentAlert] = useIonAlert();

    // `Promise.resolve().then(...)` antes del primer `setState`: difiere la
    // actualización a un microtask DESPUÉS de que el cuerpo del efecto ya
    // devolvió — mismo patrón que `cargarCatalogo` en AdminResumenPage.jsx,
    // para no disparar un setState sincrónico dentro del efecto.
    //
    // SIEMPRE con `pagina`: sin ese parámetro `paginar()` (backend) devuelve
    // la lista ENTERA de un tirón en vez de recortarla de diez en diez (ver
    // el docstring de backend/app/common/paginacion.py) — con cientos de
    // candidatos pendientes eso es una respuesta enorme y una lista que no
    // termina de bajar. Mismo criterio que `cargarCatalogo` en
    // AdminResumenPage.jsx: `pagina` por argumento, no leído de un cierre
    // viejo, para poder recargar la MISMA página tras aprobar/descartar.
    // ── Solo la ÚLTIMA petición pinta ────────────────────────────────────
    //
    // Cada filtro dispara su propia petición y nada impedía que la de un
    // filtro ANTERIOR llegara después: dos toques seguidos (Península
    // encendido y apagado, o tipo + Península) dejaban en pantalla el
    // resultado del filtro viejo con los controles ya en el nuevo — casi
    // siempre "Ningún candidato cumple estos filtros" con la lista llena
    // detrás. Reportado tal cual: "me entrega como que no hay datos pero
    // realmente sí los hay y debo volver a filtrar hasta que ya captura
    // todo". Cada llamada toma un número; al llegar, si ya no es el
    // último, se tira. Lo mismo para el esqueleto: la primera respuesta
    // en llegar apagaba `cargando` con la segunda todavía en vuelo.
    const turnoRef = useRef(0);
    // La recarga de fondo (el bot guardó un candidato, ver
    // `onCandidatosCambiados`) pide con la MISMA firma, así que no voltea la
    // lista a esqueleto bajo las manos de quien está revisando.
    const firmaFiltros = JSON.stringify([pagina, tipoFiltro, soloPeninsula, soloListos, soloVariasTiendas, desde]);
    const cargando = cargado.firma !== firmaFiltros;
    const cargar = useCallback((p = pagina) => {
        const turno = ++turnoRef.current;
        const esVigente = () => turno === turnoRef.current;
        const firma = JSON.stringify([p, tipoFiltro, soloPeninsula, soloListos, soloVariasTiendas, desde]);
        return listarCandidatos({
            estado: 'pendiente', pagina: p,
            tipoProducto: tipoFiltro || null,
            enPeninsula: soloPeninsula,
            completo: soloListos,
            masDeUnaTienda: soloVariasTiendas,
            desde,
        })
            .then(({ candidatos: filas, meta: m }) => {
                if (!esVigente()) return;
                // En transición: diez fichas son la tarea larga que congelaba
                // el indicador de secciones al llegar a mitad de su animación.
                startTransition(() => setCargado({ firma, candidatos: filas, meta: m }));
            })
            .catch((err) => {
                if (!esVigente()) return;
                avisoError(err, 'No se pudieron cargar los candidatos.');
                // Que no se quede el esqueleto para siempre: lista vacía.
                setCargado((c) => (c.firma === firma ? c : { firma, candidatos: [], meta: null }));
            });
    }, [pagina, tipoFiltro, soloPeninsula, soloListos, soloVariasTiendas, desde]);

    useEffect(() => { cargar(pagina); }, [pagina, tipoFiltro, soloPeninsula, soloListos, soloVariasTiendas, desde]); // eslint-disable-line react-hooks/exhaustive-deps

    // Tras quitar `n` candidatos de esta lista (descartar, aprobar): la
    // misma página si sigue existiendo, la anterior si esta se vació
    // (utils/paginacion.js) — nunca una hoja en blanco con el "siguiente"
    // apagado.
    const trasQuitar = (n = 1) => recargarTrasQuitar({ meta, quitados: n, pagina, irAPagina: setPagina, recargar: cargar });
    // Lo que el bot va guardando mientras se mira la cola, sin refrescar
    // a mano (reportado: "debo refrescar yo manual").
    useEffect(() => onCandidatosCambiados(() => cargar()), [cargar]);

    // Cambiar un filtro y quedarse en la página 3 de un resultado que ya
    // no existe deja la lista vacía sin explicación — se vuelve a la 1.
    const cambiarTipoFiltro = (v) => { setTipoFiltro(v); setPagina(1); };
    // Cuántos filtros hay puestos, y quitarlos todos de una vez.
    const filtrosActivos = [tipoFiltro, desde, soloPeninsula, soloListos, soloVariasTiendas].filter(Boolean).length;
    const quitarFiltros = () => {
        setTipoFiltro('');
        setDesde(null);
        setSoloPeninsula(false);
        setSoloListos(false);
        setSoloVariasTiendas(false);
        setPagina(1);
    };

    // Un `listarCatalogo` por RECURSO presente en esta página (no por
    // candidato — varios candidatos del mismo tipo comparten la misma
    // lista), solo cuando de verdad hay algún `producto_relacionado_id`
    // que mostrar. Se descarta al cambiar de página: son datos de
    // consulta, no hace falta acumularlos.
    useEffect(() => {
        const tipos = [...new Set(
            candidatos.filter((c) => c.producto_relacionado_id).map((c) => c.tipo_producto),
        )];
        if (tipos.length === 0) {
            Promise.resolve().then(() => setProductosRelacionados({}));
            return;
        }
        let cancelado = false;
        Promise.all(tipos.map((tipo) =>
            listarCatalogo(RECURSO_DE_TIPO[tipo]).then(({ items }) => [tipo, items])))
            .then((pares) => {
                if (cancelado) return;
                // Clave compuesta `tipo:id` — Bomba #5 y PanelSolar #5 son
                // productos DISTINTOS con el mismo id (cada tabla tiene su
                // propia secuencia); un mapa plano por id los pisaría entre
                // sí.
                const porClave = {};
                for (const [tipo, items] of pares) {
                    for (const it of items) porClave[`${tipo}:${it.id}`] = it;
                }
                setProductosRelacionados(porClave);
            })
            .catch(() => {}); // silencioso: es un dato EXTRA (comparación de precio), no bloquea la revisión
        return () => { cancelado = true; };
    }, [candidatos]);

    // Selección masiva — misma pieza que Catálogo (checkbox por fila,
    // barra de acciones al pie). Se vacía sola al cambiar de página o de
    // filtro, igual que `selCatalogo` en AdminResumenPage.jsx: marcado que
    // ya no está a la vista no debería seguir "descartándose".
    const selCandidatos = useSeleccionMasiva(`${pagina}-${tipoFiltro}-${soloPeninsula}-${soloListos}-${soloVariasTiendas}`);

    const descartarSeleccionMasiva = () => presentAlert({
        header: `Descartar ${selCandidatos.cantidad} candidato${selCandidatos.cantidad === 1 ? '' : 's'}`,
        message: 'No se van a agregar al catálogo.',
        inputs: [{ name: 'nota', type: 'text', placeholder: 'Motivo (opcional, se aplica a todos)' }],
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Descartar',
                role: 'destructive',
                handler: async ({ nota }) => {
                    const ids = [...selCandidatos.seleccion];
                    const resultado = await descartarVariosCandidatos(ids, nota || '');
                    selCandidatos.limpiar();
                    avisarResultadoMasivo(resultado, 'descartados');
                    trasQuitar(resultado.ok?.length ?? ids.length);
                    onCambio?.();
                },
            },
        ],
    });

    // Con ratón, los botones de la fila; en táctil además el gesto de deslizar.
    const [conRaton] = useState(punteroFino);
    const confirmarDescarte = (candidato) => presentAlert({
        header: 'Descartar candidato',
        message: `"${candidato.titulo_pagina || candidato.modelo || candidato.url}" no se va a agregar al catálogo.`,
        inputs: [{ name: 'nota', type: 'text', placeholder: 'Motivo (opcional)' }],
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Descartar',
                role: 'destructive',
                handler: async ({ nota }) => {
                    try {
                        await descartarCandidato(candidato.id, nota || '');
                        avisoOk('Candidato descartado.');
                        // Recarga en vez de recortar la lista en memoria: con
                        // paginado de verdad, quitar uno a mano deja
                        // `meta.total` viejo y la hoja a medias.
                        trasQuitar(1);
                        onCambio?.();
                    } catch (err) {
                        avisoError(err, 'No se pudo descartar.');
                    }
                },
            },
        ],
    });

    // Completar un candidato a mano —típicamente un enlace que el bot no
    // encontró (ficha técnica, otra tienda)— SIN aprobarlo. Se guarda y
    // se queda 'pendiente', para revisar y aprobar después con más
    // información. Reportado: "los candidatos no pueden modificarse ahí
    // mismo [...] proporcionar links que se pueden traer y completar
    // [...] se guarda y ya luego se pasa para aprobarlos" — y, tras un
    // primer intento con un `IonAlert`: "usar el panel que ya usamos en
    // todas las secciones [...] misma funcionalidad". `idsCompletar` es
    // un Set (no un solo id) por el mismo motivo que el resto de
    // Administración: nada impide tener más de una fila desplegada a la
    // vez. `panelesCompletarRef` deja que el botón de "Completar" cierre
    // por el mismo camino de confirmar-si-hay-cambios que ya usa la X de
    // dentro del panel, en vez de cerrarlo a ciegas por fuera.
    const [idsCompletar, setIdsCompletar] = useState(() => new Set());
    const panelesCompletarRef = useRef(new Map());

    const alternarCompletar = (id) => {
        if (idsCompletar.has(id)) {
            panelesCompletarRef.current.get(id)?.cerrar();
        } else {
            setIdsCompletar((s) => new Set(s).add(id));
        }
    };
    const cerrarCompletar = (id) => setIdsCompletar((s) => {
        const siguiente = new Set(s);
        siguiente.delete(id);
        return siguiente;
    });

    const guardarCompletar = async (candidato, datos) => {
        // `CatalogoItemPanel` manda TODOS sus campos en un solo objeto
        // plano, sin distinguir cuáles son columnas reales de
        // `ProductoCandidato` y cuáles son specs propias del catálogo
        // (diámetro, potencia…) — el backend solo entiende las primeras
        // como campos de nivel superior; el resto va dentro de
        // `specs_detectadas` (ver `_CAMPOS_COLUMNA_CANDIDATO` en
        // catalogo/routes.py).
        const base = {};
        const specs = {};
        for (const [clave, valor] of Object.entries(datos)) {
            if (_CLAVES_BASE.has(clave)) base[clave] = valor;
            else specs[clave] = valor;
        }
        const payload = Object.keys(specs).length ? { ...base, specs_detectadas: specs } : base;
        await editarCandidato(candidato.id, payload);
        avisoOk('Candidato actualizado. Sigue pendiente de revisión.');
        cargar(pagina);
    };

    // "Tiendas (N)" — mismo patrón que Catálogo (`alternarEnlaces` en
    // AdminResumenPage.jsx): un id a la vez por fila, se despliega FUERA
    // del IonItem porque su shadow DOM con flex recorta cualquier bloque
    // que crezca más de una línea.
    const [enlacesAbiertos, setEnlacesAbiertos] = useState(() => new Set());
    const alternarEnlaces = (id) => setEnlacesAbiertos((s) => {
        const siguiente = new Set(s);
        if (siguiente.has(id)) siguiente.delete(id);
        else siguiente.add(id);
        return siguiente;
    });

    // "Historial" — eventos del candidato (HistorialCandidato.jsx), aparte
    // de "Tiendas" (que es el historial de PRECIOS por fuente, ya existía).
    const [historialAbiertos, setHistorialAbiertos] = useState(() => new Set());
    const alternarHistorial = (id) => setHistorialAbiertos((s) => {
        const siguiente = new Set(s);
        if (siguiente.has(id)) siguiente.delete(id);
        else siguiente.add(id);
        return siguiente;
    });

    // "Buscar más tiendas" a demanda — reportado: "no insiste en buscar
    // más links de un mismo producto". Es una búsqueda real (segundos,
    // no instantánea), por eso el estado de carga por fila y no un
    // spinner global: el resto de la lista sigue usándose mientras esta
    // fila busca.
    // El paso a paso, el recuento del final y el "estoy buscando" salen del
    // MISMO hook que usa la pestaña Catálogo: por dentro es la misma
    // búsqueda del servidor, y un botón que se comporta de dos maneras
    // según desde dónde se pulse es un botón distinto.
    const busquedaTiendas = useBusquedaTiendas();
    // La clave la fija el servidor al publicar. Lleva 'candidato:' delante
    // para que el candidato 14 no se coma el progreso del producto 14.
    const claveTiendas = (id) => `candidato:${id}`;
    const buscarMasTiendas = async (c) => {
        try {
            // `buscar` devuelve el AVISO FINAL, no la respuesta HTTP: la
            // búsqueda corre en el worker y la petición solo la encola.
            const r = await busquedaTiendas.buscar(
                claveTiendas(c.id), () => buscarMasTiendasCandidato(c.id),
                { titulo: `Tiendas de ${c.modelo || c.marca || `#${c.id}`}`,
                  destino: 'candidatos' });
            // Sin toast aquí: lo da utils/busquedasEnCurso.js al llegar el
            // aviso final, con el botón a la sección (ver el porqué en
            // AdminResumenPage, junto a la búsqueda por categoría). El
            // porqué de un cero se cuenta abajo, en el mini-estado de la
            // fila: cabe entero y no se desvanece a los tres segundos.
            // Se recarga igual con cero: la fila guarda la fecha del último
            // intento (`ultima_busqueda_manual_en`), que la ruta escribe AL
            // ENCOLAR y es lo que sostiene la espera de una hora entre
            // búsquedas. Solo si la búsqueda llegó a terminar: recargar tras
            // agotarse la espera pisaría el aviso con datos de antes.
            if (r) cargar(pagina);
        } catch (err) {
            avisoError(err, 'No se pudo buscar más tiendas.');
        }
    };

    const abrirRevision = async (candidato) => {
        const recurso = RECURSO_DE_TIPO[candidato.tipo_producto];
        // Mismo criterio que el resto de esta pantalla: un clic que no hace
        // nada visible es indistinguible de un botón roto (reportado tal
        // cual). `tipo_producto` no debería salir de las cuatro claves de
        // arriba nunca — pero si algún día lo hace, mejor un aviso que un
        // silencio total.
        if (!recurso) {
            avisoError(`Tipo de producto sin soporte: "${candidato.tipo_producto}".`);
            return;
        }

        if (candidato.producto_relacionado_id) {
            // El producto YA existe — se trae la lista completa y se busca
            // por id: no hay un GET de un solo producto en el backend
            // (ver app/catalogo/routes.py), y esta lista de todas formas
            // ya la pide el resto del panel de Catálogo.
            try {
                const { items } = await listarCatalogo(recurso);
                const producto = items.find((it) => it.id === candidato.producto_relacionado_id);
                if (!producto) {
                    avisoError('El producto que este candidato sugería actualizar ya no existe.');
                    return;
                }
                // `specs_detectadas` ENCIMA del producto real: es lo
                // SUGERIDO (p. ej. una ficha_tecnica_url que el producto
                // no tenía) — el técnico lo ve ya puesto en el formulario,
                // listo para confirmar o corregir, en vez de tener que
                // copiar el dato a mano desde la tarjeta del candidato.
                const item = { ...producto, ...(candidato.specs_detectadas || {}) };
                setEnRevision({ candidato, item, modo: 'actualizar_ficha', recurso });
            } catch (err) {
                avisoError(err, 'No se pudo cargar el producto relacionado.');
            }
            return;
        }

        // Alta nueva, prellenada con lo que el candidato ya trae —
        // `specs_detectadas` incluido (lo que la extracción sí pudo leer
        // de la página: diámetro, potencia, lo que sea según el tipo),
        // no solo marca/modelo/precio. Lo demás (clave, alimentación,
        // tipo_motor…) lo completa el técnico — el candidato no lo sabe,
        // y son justo los que el motor de dimensionamiento necesita.
        //
        // `prefill`, NO `item`: esto no es un producto que ya exista, es
        // un formulario en blanco con algo ya escrito. Pasarlo como
        // `item` hacía que CatalogoItemPanel naciera en modo LECTURA
        // (mismo trato que editar un producto real) — reportado: "no se
        // puede editar ahí mismo".
        setEnRevision({
            candidato,
            prefill: {
                marca: candidato.marca || '',
                modelo: candidato.modelo || candidato.titulo_pagina || '',
                precio_mxn: candidato.precio_mxn ?? '',
                ...(candidato.specs_detectadas || {}),
            },
            modo: 'nuevo',
            recurso,
        });
    };

    // Mismo criterio que `confirmarDescarte`: aprobar TAMBIÉN es una
    // decisión que no se deshace tan fácil (crea un producto real, o
    // cambia la ficha de uno que ya está en uso) — merece su propio "¿de
    // verdad?", no solo el clic en "Guardar" del formulario. Reportado:
    // "la aprobación necesita confirmación adicional como estar seguro si
    // agregarlo o descartarlo".
    const confirmarAprobacion = (modo) => new Promise((resolve) => {
        presentAlert({
            header: modo === 'nuevo' ? 'Agregar al catálogo' : 'Actualizar producto real',
            message: modo === 'nuevo'
                ? 'Este producto va a quedar en el catálogo real y va a poder proponerse en dimensionamientos nuevos.'
                : 'La ficha de un producto que ya está en uso va a cambiar con estos datos.',
            buttons: [
                { text: 'Seguir revisando', role: 'cancel', handler: () => resolve(false) },
                { text: 'Confirmar', handler: () => resolve(true) },
            ],
        });
    });

    const guardarRevision = async (datos) => {
        const { candidato, modo, item } = enRevision;
        if (!(await confirmarAprobacion(modo))) {
            // El panel de CatalogoItemPanel solo sabe cerrar (éxito) o
            // mostrar un error (se queda abierto, sin perder lo escrito)
            // — no existe un tercer estado de "cancelado, sigue aquí". Se
            // usa el segundo camino a propósito: lo que importa es que NO
            // se pierda la edición, el texto en rojo es el costo de no
            // tocar ese componente compartido por esto.
            throw new Error('Aprobación cancelada. Ajusta lo que haga falta y confirma cuando quieras guardar.');
        }
        if (modo === 'nuevo') {
            await aprobarCandidato(candidato.id, { modo: 'nuevo', datos });
        } else {
            await aprobarCandidato(candidato.id, {
                modo: 'actualizar_ficha', productoId: item.id, campos: datos,
            });
        }
        // Cuántas tiendas se llevó: la de origen más las activas que
        // "Buscar más tiendas" le encontró (`_enlaces_del_candidato`).
        const extra = (candidato.fuentes_adicionales || [])
            .filter((f) => f.activo !== false && !f.enlace_muerto_en && f.url && f.url !== candidato.url).length;
        avisoOk(extra ? `Candidato aprobado con ${1 + extra} tiendas.` : 'Candidato aprobado.');
        // Ver el comentario en `confirmarDescarte`: recarga la página en vez
        // de recortar la lista en memoria.
        trasQuitar(1);
        onCambio?.();
    };

    // Siempre visibles, incluso cargando o vacío — si un filtro deja la
    // lista en cero, tiene que quedar a la mano para quitarlo, no
    // desaparecer junto con la lista. Reportado: "no me muestra filtros
    // de candidatos".
    // Cada filtro es una TARJETA que se enciende (bits/OpcionFiltro): al
    // tocarla se hunde, echa chispas y vibra, y encendida queda tintada con
    // el icono relleno y su insignia ✓. Antes fue una fila con palomita y
    // luego un interruptor; ninguno daba retro suficiente al presionar
    // (reportado: "más que una simple palomita").
    // Las cifras ruedan al cambiar (bits/Counter) en vez de saltar.
    const filtros = (
        <Seccion>
            <SeccionTitulo>
                <Rotulo>
                    Filtros
                    {filtrosActivos > 0 && (
                        <Pastilla className="chip-tint chip-tint--primary filtro-cuenta">
                            <Counter value={filtrosActivos} /> {filtrosActivos === 1 ? 'activo' : 'activos'}
                        </Pastilla>
                    )}
                </Rotulo>
                {filtrosActivos > 0 && (
                    <Boton variante="claro" tam="sm" icono={closeCircleOutline} onClick={quitarFiltros}>
                        Quitar filtros
                    </Boton>
                )}
            </SeccionTitulo>
            <Renglon lines="none">
                <GlideSelect
                    label="Tipo de producto"
                    labelPlacement="start"
                    value={tipoFiltro}
                    placeholder="Todos"
                    onIonChange={(e) => cambiarTipoFiltro(e.detail.value)}
                >
                    <Opcion value="">Todos</Opcion>
                    {Object.entries(ETIQUETA_TIPO).map(([valor, etiqueta]) => (
                        <Opcion key={valor} value={valor}>{etiqueta}</Opcion>
                    ))}
                </GlideSelect>
            </Renglon>
            <div className="filtro-mosaico">
                {/* Solo aparece cuando se llegó desde el aviso de una
                    búsqueda; al apagarlo vuelve la cola entera. */}
                {desde && (
                    <OpcionFiltro
                        activo
                        onCambiar={(v) => { if (!v) { setDesde(null); setPagina(1); } }}
                        icono={searchOutline}
                        titulo="Solo los de la última búsqueda"
                        nota={`Encontrados desde ${cuando(desde)?.toLowerCase() ?? 'que arrancó'}. Apágalo para ver la cola entera.`}
                    />
                )}
                <OpcionFiltro
                    activo={soloPeninsula}
                    onCambiar={(v) => { setSoloPeninsula(v); setPagina(1); }}
                    icono={locationOutline}
                    titulo="Solo Península de Yucatán"
                />
                {/* La CUENTA, no solo el nombre del filtro: es el número que
                    decide a qué dedicar el rato. Un candidato completo se
                    aprueba de un tirón; uno incompleto pide salir a buscar
                    datos. */}
                <OpcionFiltro
                    activo={soloListos}
                    onCambiar={(v) => { setSoloListos(v); setPagina(1); }}
                    icono={checkmarkCircleOutline}
                    titulo="Listos para aprobar"
                    nota="Ya traen todos los datos obligatorios, sin nada que completar a mano."
                    // La pastilla está SIEMPRE: mientras llega la cuenta, su
                    // esqueleto del mismo tamaño. Antes aparecía de la nada y
                    // empujaba la nota hacia abajo (reportado).
                    extra={meta?.listos != null ? (
                        <Pastilla className={`chip-tint ${soloListos ? 'chip-tint--success' : ''} filtro-cuenta`}>
                            <Counter value={meta.listos} /> de <Counter value={meta.total ?? 0} />
                        </Pastilla>
                    ) : (
                        <Hueso ancho="5.6rem" alto={32} radio={999} />
                    )}
                />
                <OpcionFiltro
                    activo={soloVariasTiendas}
                    onCambiar={(v) => { setSoloVariasTiendas(v); setPagina(1); }}
                    icono={pricetagOutline}
                    titulo="Vistos en más de una tienda"
                    nota="Tienen al menos un enlace agregado además del que encontró la búsqueda automática."
                />
            </div>
        </Seccion>
    );

    // El esqueleto y la lista pasan por `Cargado` (bits/): fundido y el
    // alto acompañando, en vez de sustituirse de golpe — las filas reales
    // son del triple de alto que las del esqueleto (reportado con captura).
    // Tres renglones del esqueleto, con todo lo que trae una fila: icono,
    // chips y las acciones.
    const esqueleto = <SkeletonList title="Candidatos pendientes" rows={6} icono chip acciones={3} lineas={5} anchos={['70%', '62%', '74%', '58%', '66%', '72%']} />;

    if (cargando) {
        return (<>{filtros}<Cargado cargando esqueleto={esqueleto} /></>);
    }

    if (candidatos.length === 0) {
        // Mismo patrón que el resto de Administración (usuarios eliminados,
        // catálogo…): `ListaVacia` DENTRO de un `IonList inset`, no un `div`
        // centrado suelto — ese `div` traía solo `ion-padding` (16px) y se
        // veía diminuto junto al resto de pestañas, que sí tienen el alto y
        // el margen propios de una lista. Reportado tal cual, con captura.
        return (
            <>
                {filtros}
                <Cargado cargando={false} esqueleto={esqueleto}>
                <Seccion>
                    <ListaVacia icono={checkmarkCircleOutline} className="candidatos-vacio">
                        {tipoFiltro || soloPeninsula || soloListos || soloVariasTiendas
                            ? 'Ningún candidato pendiente cumple estos filtros.'
                            : 'No hay candidatos pendientes de revisión.'}
                    </ListaVacia>
                </Seccion>
                </Cargado>
            </>
        );
    }

    return (
        <>
            {filtros}
            <Cargado cargando={false} esqueleto={esqueleto}>
            <Seccion>
                <SeccionTitulo>
                    <Rotulo>Candidatos pendientes</Rotulo>
                    {candidatos.length > 0 && (
                        <Boton variante="claro" tam="sm" icono={checkmarkDoneOutline} onClick={() => selCandidatos.alternarTodos(candidatos.map((c) => c.id))}>
                            
                            {selCandidatos.cantidad === candidatos.length ? 'Ninguno' : 'Todos'}
                        </Boton>
                    )}
                </SeccionTitulo>
                {candidatos.map((c) => {
                    const faltantes = camposFaltantes(c);
                    // Un enlace a PDF es casi siempre la ficha técnica del
                    // fabricante, no una tienda — no tiene precio propio ni
                    // motivo para declarar a qué región envía nadie. Mismo
                    // criterio que las consultas "... ficha técnica pdf" en
                    // buscar_candidatos() (backend/app/scraping/busqueda_abierta.py).
                    const esFichaTecnica = (c.url || '').toLowerCase().split('?')[0].endsWith('.pdf');
                    return (
                    <Fragment key={c.id}>
                    {/* Mismo patrón que la fila de Catálogo (AdminResumenPage.jsx):
                        casilla de selección, título en h3, un renglón "chain" con
                        los datos cortos (precio/tienda/región), y la fila entera
                        es el botón que despliega el panel de edición — no hace
                        falta un ícono de lápiz aparte para eso. */}
                    {/* En táctil, deslizar a la izquierda: descartar (con su aviso) o
                        revisar — el mismo gesto que Usuarios y Catálogo. */}
                    <ConDeslizar
                        activo={!conRaton}
                        label={`Candidato ${c.marca ? `${c.marca} ` : ''}${c.modelo || c.titulo_pagina || ''}`.trim()}
                        actions={[
                            { id: 'descartar', label: 'Descartar', icon: closeCircleOutline, color: 'danger', onSelect: () => confirmarDescarte(c) },
                            { id: 'revisar', label: 'Revisar', icon: checkmarkCircleOutline, color: 'success', onSelect: () => abrirRevision(c) },
                        ]}
                    >
                    <Renglon
                        className="renglon--pie"
                        lines="full"
                        button
                        detail={false}
                        onClick={() => alternarCompletar(c.id)}
                    >
                        <SpringCheck
                            slot="start"
                            checked={selCandidatos.estaMarcado(c.id)}
                            onIonChange={(e) => { e.stopPropagation(); selCandidatos.alternar(c.id); }}
                            onClick={(e) => e.stopPropagation()}
                            aria-label={`Seleccionar ${c.marca ? `${c.marca} ` : ''}${c.modelo || c.titulo_pagina || 'candidato'}`}
                        />
                        <Rotulo className="ion-text-wrap">
                            <h3 style={{ fontWeight: 600 }}>
                                {c.marca ? `${c.marca} ` : ''}{c.modelo || c.titulo_pagina || 'Sin título'}
                                {c.reingresado && (
                                    <Pastilla color="tertiary" style={{ marginLeft: '0.4em' }}>
                                        <IonIcon icon={refreshOutline} style={{ verticalAlign: 'middle' }} /> Reingresado
                                    </Pastilla>
                                )}
                            </h3>
                            {/* Dos fechas distintas, dos etiquetas distintas — no
                                confundir "cambió un dato" con "se confirmó que el
                                enlace sigue vivo". Reportado: "no veo ninguna
                                actualización o una etiqueta que diga producto
                                actualizado con fecha". */}
                            <p style={{ margin: '2px 0 0' }}>
                                <Nota color="medium" style={{ fontSize: '0.75rem' }}>
                                    Actualizado {relativo(c.actualizado_en)}
                                    {c.enlace_verificado_en && <> · Verificado {relativo(c.enlace_verificado_en)}</>}
                                </Nota>
                            </p>
                            {/* Reportado: "veo muchos que tienen el link, pero
                                está muerto, de dónde sacaste la info si el link
                                está caído" — visible en la fila, no escondido
                                dentro de "Tiendas". */}
                            {c.enlace_activo === false && (
                                <p style={{ margin: '2px 0 0' }}>
                                    <IonIcon icon={warningOutline} color="danger" style={{ verticalAlign: 'middle' }} />{' '}
                                    <Nota color="danger">
                                        El enlace de origen no responde desde {relativo(c.enlace_verificado_en)}
                                    </Nota>
                                </p>
                            )}
                            {c.descuento_pct != null && (
                                <p style={{ margin: '2px 0 0' }}>
                                    <Pastilla color="success">
                                        -{c.descuento_pct}%
                                    </Pastilla>
                                    {' '}
                                    <Nota color="medium" style={{ fontSize: '0.75rem' }}>
                                        {c.descuento_precio_antes_mxn != null && (
                                            <>antes ${c.descuento_precio_antes_mxn.toLocaleString('es-MX')} MXN</>
                                        )}
                                        {c.descuento_vigente_hasta && <> · hasta {c.descuento_vigente_hasta}</>}
                                    </Nota>
                                </p>
                            )}
                            {/* El enlace de origen, directo desde la fila: antes había
                                que abrir "Tiendas" para llegar a él. `stopPropagation`
                                para no disparar el toggle de "Completar" de la fila
                                entera (mismo patrón que la casilla de arriba). */}
                            {c.url && (
                                <a
                                    href={c.url}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    onClick={(e) => e.stopPropagation()}
                                    style={{
                                        display: 'inline-flex', alignItems: 'center', gap: 4,
                                        fontSize: '0.8125rem', color: 'var(--ion-color-primary)',
                                    }}
                                >
                                    <IonIcon icon={openOutline} style={{ fontSize: '0.9em' }} />
                                    {c.tienda || 'Abrir enlace'}
                                </a>
                            )}
                            <div className="chain" style={{ marginTop: 2 }}>
                                <span className="chain__seg">{ETIQUETA_TIPO[c.tipo_producto] || c.tipo_producto}</span>
                                {esFichaTecnica ? (
                                    <span className="chain__seg">Ficha técnica: {c.tienda}</span>
                                ) : (
                                    <span className="chain__seg">
                                        {c.tienda}
                                        {c.precio_mxn != null && (
                                            <>
                                                &nbsp;<span className="mono" style={{ fontWeight: 700 }}>
                                                    ${c.precio_mxn.toLocaleString('es-MX')} MXN
                                                </span>
                                            </>
                                        )}
                                    </span>
                                )}
                                {c.en_peninsula && (
                                    <span className="chain__seg" style={{ color: 'var(--ion-color-success-shade)' }}>Península</span>
                                )}
                                {c.envia_zona_rural && (
                                    <span className="chain__seg" style={{ color: 'var(--ion-color-tertiary-shade)' }}>Envía zona rural</span>
                                )}
                                <span
                                    className="chain__seg"
                                    style={{ color: `var(--ion-color-${faltantes.length ? 'danger' : 'success'}-shade)` }}
                                >
                                    {faltantes.length ? `Faltan ${faltantes.length} dato${faltantes.length === 1 ? '' : 's'}` : 'Listo para aprobar'}
                                </span>
                            </div>
                            {c.specs_detectadas?.precio_referencia_por_metro_mxn != null && (
                                <p>
                                    <Nota color="warning">
                                        La tienda anuncia ${c.specs_detectadas.precio_referencia_por_metro_mxn.toLocaleString('es-MX')}
                                        {' '}MXN <strong>por metro</strong>, no el precio del catálogo (que es del
                                        tramo/rollo completo).
                                        {c.specs_detectadas?.precio_calculado_de_por_metro
                                            ? <> El precio de arriba (${c.precio_mxn?.toLocaleString('es-MX')} MXN) es un
                                                <strong> estimado calculado</strong> (precio/m × {c.specs_detectadas.longitud_tramo_m} m del
                                                rollo), verifica que el rollo real sea de ese largo antes de aprobar.</>
                                            : <> No se pudo calcular el total: la página no dice de cuántos metros es el rollo,
                                                así que no se puso ningún precio en el enlace a propósito.</>}
                                    </Nota>
                                </p>
                            )}
                            {esFichaTecnica ? (
                                <p>
                                    <Nota color="medium">
                                        Es la ficha técnica del fabricante, no una tienda.
                                        Útil para las especificaciones, no dice dónde
                                        comprarlo. Si otra fuente lo vende, aparece
                                        también en "Tiendas".
                                    </Nota>
                                </p>
                            ) : !c.en_peninsula && !c.envia_zona_rural && (
                                // Ausencia de señal, NO señal de "es extranjera" —
                                // clasificar_ubicacion() solo marca lo que la
                                // página SÍ dice; no decir nada no confirma lo
                                // contrario. Reportado: "tampoco me indica si se
                                // consigue en la península o no, si es extranjero".
                                <p>
                                    <IonIcon icon={locationOutline} style={{ verticalAlign: 'middle' }} />{' '}
                                    <Nota color="medium">
                                        Sin confirmar: la página no menciona la región ni
                                        declara envíos amplios, podría ser una tienda de
                                        fuera, o simplemente no lo dice.
                                    </Nota>
                                </p>
                            )}
                            {c.señas_ubicacion && (
                                <p>
                                    <Nota color="medium" className="ion-text-wrap">
                                        {c.señas_ubicacion}
                                    </Nota>
                                </p>
                            )}
                            {faltantes.length > 0 && (
                                <p>
                                    <IonIcon icon={alertCircleOutline} color="danger" style={{ verticalAlign: 'middle' }} />{' '}
                                    <Nota color="danger">
                                        Faltan datos obligatorios para aprobarlo: {faltantes.join(', ')}.
                                    </Nota>
                                </p>
                            )}
                            {/* Por qué "Buscar más tiendas" está apagado. Iba en
                                el `title` del botón, y un botón deshabilitado no
                                recibe el puntero (Ionic le pone pointer-events:
                                none), así que ese texto no salía NUNCA. Y la
                                marca no está en `faltantes` —no hace falta para
                                aprobar, pero sí para buscar dirigido—, así que la
                                fila parecía completa y el botón muerto sin motivo.
                                Reportado: "hay veces en las que no me deja dar
                                buscar en línea y no entiendo por qué". Pasa con
                                los que el bot guardó con el título de la página
                                como modelo y sin marca. */}
                            {(!c.marca || !c.modelo) && (
                                <p>
                                    <IonIcon icon={searchOutline} color="medium" style={{ verticalAlign: 'middle' }} />{' '}
                                    <Nota color="medium">
                                        {`Sin ${!c.marca && !c.modelo ? 'marca ni modelo' : !c.marca ? 'marca' : 'modelo'} `}
                                        no se puede buscar en más tiendas: la búsqueda dirigida va por
                                        «marca modelo». Complétal{!c.marca && !c.modelo ? 'os' : !c.marca ? 'a' : 'o'} en
                                        "Revisar y actualizar" y el botón se enciende.
                                    </Nota>
                                </p>
                            )}
                            {c.producto_relacionado_id && (() => {
                                const relacionado = productosRelacionados[`${c.tipo_producto}:${c.producto_relacionado_id}`];
                                const precioActual = relacionado?.precio_mxn;
                                // Comparación, no veredicto — mismo criterio que
                                // el propio backend (`_producto_relacionado` no
                                // decide, solo señala). Aquí solo se AÑADE el
                                // dato que faltaba (cuánto cuesta hoy lo que ya
                                // está en el catálogo) para que esa señal sea
                                // accionable sin abrir la revisión primero.
                                const hayComparacion = precioActual != null && c.precio_mxn != null;
                                return (
                                    <p>
                                        <IonIcon icon={alertCircleOutline} color="warning" style={{ verticalAlign: 'middle' }} />{' '}
                                        <Nota color="warning">
                                            {c.consulta_busqueda === 'ficha técnica'
                                                ? `Ficha técnica sugerida para el producto #${c.producto_relacionado_id}`
                                                : `Posible actualización del producto #${c.producto_relacionado_id}`}
                                            {relacionado ? ` (${relacionado.marca ?? ''} ${relacionado.modelo ?? ''}`.trim() + ')' : ''}
                                        </Nota>
                                        {hayComparacion && (
                                            <>
                                                {'. '}
                                                <Nota color={c.precio_mxn < precioActual ? 'success' : 'medium'}>
                                                    Catálogo ${precioActual.toLocaleString('es-MX')} MXN, candidato $
                                                    {c.precio_mxn.toLocaleString('es-MX')} MXN
                                                    {c.precio_mxn < precioActual && ', más barato'}
                                                </Nota>
                                            </>
                                        )}
                                    </p>
                                );
                            })()}
                            {c.consulta_busqueda && (
                                <p>
                                    <Nota color="medium">Encontrado buscando "{c.consulta_busqueda}"</Nota>
                                </p>
                            )}
                        </Rotulo>
                        <Boton variante="claro" tam="sm" icono={pricetagOutline} slot="end" onClick={(e) => { e.stopPropagation(); alternarEnlaces(c.id); }} aria-label={`Tiendas de ${c.marca ? `${c.marca} ` : ''}${c.modelo || c.titulo_pagina || 'candidato'}`}>
                            
                            Tiendas ({1 + (c.fuentes_adicionales?.filter((f) => f.activo !== false).length ?? 0)})
                        </Boton>
                        <Boton variante="claro" tam="sm" icono={timeOutline} slot="end" onClick={(e) => { e.stopPropagation(); alternarHistorial(c.id); }} aria-label={`Historial de ${c.marca ? `${c.marca} ` : ''}${c.modelo || c.titulo_pagina || 'candidato'}`}>
                            
                            Historial
                        </Boton>
                        {/* Con `keepLabel`: sin él, el botón se leía como
                            desaparecido junto a "Tiendas"/"Historial", aunque
                            el detalle ya esté contado abajo en
                            EstadoBusquedaTiendas. Reportado con captura. */}
                        <LqBtn
                            slot="end" fill="clear"
                            icon={searchOutline}
                            loading={busquedaTiendas.buscando(claveTiendas(c.id))}
                            keepLabel
                            disabled={!c.marca || !c.modelo}
                            onClick={(e) => { e.stopPropagation(); buscarMasTiendas(c); }}
                            aria-label={`Buscar más tiendas de ${c.marca ? `${c.marca} ` : ''}${c.modelo || c.titulo_pagina || 'candidato'}`}
                            label={busquedaTiendas.buscando(claveTiendas(c.id)) ? 'Buscando…' : 'Buscar más tiendas'}
                        />
                        {/* Antes iban con `slot="icon-only"`: junto a "Tiendas"/
                            "Historial"/"Buscar más tiendas" (que sí llevan texto),
                            dos íconos sueltos se leían como decorativos, no como
                            botones — mismo síntoma que ya se había diagnosticado
                            y arreglado en "Buscar más tiendas" con `keepLabel`
                            (ver el comentario ahí arriba). Reportado otra vez tal
                            cual: "presiono para aceptar al candidato... no pasa
                            nada" — sí pasaba (abría el panel), solo que el botón
                            no se veía como algo que se pudiera pulsar. */}
{/* Solo con ratón: en táctil, "Descartar" va al deslizar. */}
                        {conRaton && (
                        <Boton variante="claro" tam="sm" icono={closeCircleOutline} slot="end" onClick={(e) => { e.stopPropagation(); confirmarDescarte(c); }} aria-label="Descartar" className="boton--tinta-peligro">
                            
                            Descartar
                        </Boton>
                        )}
                        {/* La etiqueta dice DE ANTEMANO qué va a pasar al
                            tocarla — antes las dos rutas ("alta nueva" vs
                            "actualizar un producto que ya existe", ver el
                            docstring de este archivo) se escondían detrás
                            del mismo texto "Revisar y aprobar" hasta que se
                            abría el panel. Reportado: "no se entiende...
                            no sé si estoy actualizando un producto". */}
                        <Boton variante="claro" tam="sm" icono={checkmarkCircleOutline} slot="end" className="boton--tinta-exito" onClick={(e) => { e.stopPropagation(); abrirRevision(c); }} aria-label={c.producto_relacionado_id
                                ? 'Revisar y actualizar producto existente'
                                : 'Revisar y aprobar como producto nuevo'}>
                            
                            {c.producto_relacionado_id ? 'Revisar y actualizar' : 'Revisar y aprobar'}
                        </Boton>
                    </Renglon>
                    </ConDeslizar>

                    {/* Por dónde va la búsqueda y qué salió, bajo SU fila.
                        Fuera del <Renglon> a propósito: ion-item maqueta su
                        contenido con flex dentro de su shadow DOM y recorta
                        cualquier bloque que se le meta dentro — el mismo
                        motivo por el que el panel de enlaces del catálogo
                        tampoco va envuelto. */}
                    <EstadoBusquedaTiendas
                        {...(busquedaTiendas.estadoDe(claveTiendas(c.id)) || {})}
                        onCerrar={() => busquedaTiendas.limpiar(claveTiendas(c.id))}
                    />
                    {enlacesAbiertos.has(c.id) && (
                        <FilaDesplegable titulo="Tiendas" onCerrar={() => alternarEnlaces(c.id)}>
                            <EnlacesCandidato candidato={c} onCambio={() => cargar(pagina)} />
                        </FilaDesplegable>
                    )}
                    {historialAbiertos.has(c.id) && (
                        <FilaDesplegable titulo="Historial" onCerrar={() => alternarHistorial(c.id)}>
                            <HistorialCandidato candidatoId={c.id} />
                        </FilaDesplegable>
                    )}
                    <CatalogoItemPanel
                        ref={(el) => {
                            if (el) panelesCompletarRef.current.set(c.id, el);
                            else panelesCompletarRef.current.delete(c.id);
                        }}
                        abierto={idsCompletar.has(c.id)}
                        // `item` siempre trae algo (es un candidato que YA
                        // existe, no un alta) — el título real que se ve es
                        // `tituloEditar`, no `titulo` (ver el contrato en
                        // CatalogoItemPanel.jsx: usa uno u otro según si
                        // `item` es null).
                        tituloEditar={`Completar: ${c.marca ? `${c.marca} ` : ''}${c.modelo || c.titulo_pagina || 'candidato'}`}
                        campos={camposEditarCandidato(c.tipo_producto)}
                        // Specs propias del catálogo (diámetro, potencia…)
                        // viven en `c.specs_detectadas`, no a nivel
                        // superior del candidato — `CatalogoItemPanel` lee
                        // `item[clave]` tal cual, así que se aplanan aquí
                        // para que el formulario nazca con lo que el bot
                        // ya detectó.
                        item={{ ...c, ...(c.specs_detectadas || {}) }}
                        recurso="candidatos"
                        // Mismo motivo que en "Revisar y aprobar" más abajo:
                        // pulsar "Completar" ya es la intención de escribir
                        // algo, no de mirar — el modo lectura por defecto
                        // (correcto para el catálogo normal) aquí solo
                        // escondía el paso siguiente.
                        editarDeEntrada
                        // "Guardar" a secas, junto al "Aprobar"/"Actualizar
                        // producto real" de los otros dos paneles de esta
                        // misma fila, no decía que ESTE no toca el catálogo
                        // — reportado junto con la confusión de arriba.
                        // Este solo corrige lo que el candidato trae ANTES
                        // de aprobarlo; se queda 'pendiente' igual.
                        textoGuardar="Guardar (sigue pendiente)"
                        textoGuardando="Guardando…"
                        onGuardar={(datos) => guardarCompletar(c, datos)}
                        onCerrar={() => cerrarCompletar(c.id)}
                    />

                    {/* "Revisar y aprobar" — bajo SU fila, no al final de la
                        lista entera. Antes era una sola instancia después
                        del <Seccion>: pulsar en una fila que no fuera la
                        última abría el panel fuera de la pantalla y el
                        scroll "mandaba hasta abajo". Reportado tal cual.
                        Ahora sale acordeón bajo la fila, igual que
                        "Completar" y que el catálogo. */}
                    {enRevision?.candidato.id === c.id && (
                        <div ref={revisionRef} className="catalogo-enlaces-fila">
                            {enRevision.modo === 'actualizar_ficha' ? (
                                // El candidato SUGIERE cambiar un producto que
                                // ya existe → tabla comparativa Actual vs
                                // Candidato, un radio por campo, en vez del
                                // formulario plano. Es el MISMO componente que
                                // usa "Por revisar" del catálogo, con un solo
                                // candidato. Reportado: "si es para sustituir
                                // datos debería salir una comparativa... no veo
                                // comparativa mediante las tabs". Y así el
                                // precio sale antes→después solo, sin código
                                // aparte.
                                <TablaComparativaCandidatos
                                    key={`cmp-${c.id}`}
                                    producto={enRevision.item}
                                    candidatos={[enRevision.candidato]}
                                    tipoProducto={c.tipo_producto}
                                    campos={RECURSOS_CATALOGO[enRevision.recurso].campos}
                                    abierto
                                    onCerrar={() => setEnRevision(null)}
                                    onGuardado={() => {
                                        setEnRevision(null);
                                        trasQuitar(1);
                                        onCambio?.();
                                    }}
                                />
                            ) : (
                                <CatalogoItemPanel
                                    key={`candidato-rev-${c.id}`}
                                    abierto
                                    titulo={RECURSOS_CATALOGO[enRevision.recurso].nuevoTitulo}
                                    campos={RECURSOS_CATALOGO[enRevision.recurso].campos}
                                    item={null}
                                    prefill={enRevision.prefill}
                                    recurso={enRevision.recurso}
                                    editarDeEntrada
                                    // El clic no guarda un borrador, APRUEBA el
                                    // candidato — reportado: "el botón debería
                                    // decir aprobar no guardar".
                                    textoGuardar="Aprobar"
                                    textoGuardando="Aprobando…"
                                    onGuardar={guardarRevision}
                                    onCerrar={() => setEnRevision(null)}
                                />
                            )}
                        </div>
                    )}
                    </Fragment>
                    );
                })}
                <Paginador meta={meta} onPagina={setPagina} etiqueta="candidatos" />
            </Seccion>

            {selCandidatos.cantidad > 0 && (
                <BarraSeleccionMasiva
                    cantidad={selCandidatos.cantidad}
                    onCancelar={selCandidatos.limpiar}
                    acciones={[
                        {
                            clave: 'descartar',
                            etiqueta: `Descartar (${selCandidatos.cantidad})`,
                            icono: closeCircleOutline,
                            color: 'danger',
                            onClick: descartarSeleccionMasiva,
                        },
                    ]}
                />
            )}
            </Cargado>
        </>
    );
};

export default CandidatosPanel;
