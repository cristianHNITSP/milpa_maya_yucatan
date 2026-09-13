import { useState, useRef, useEffect } from 'react';
import { avisoOk, avisoError } from '../utils/avisos';
import { IonButton, IonIcon, IonNote, IonSpinner, useIonAlert } from '@ionic/react';
import {
    addOutline, closeOutline, openOutline, callOutline,
    pricetagOutline, checkmarkCircle, trashOutline, createOutline,
    eyeOffOutline, eyeOutline, refreshOutline, timeOutline,
} from 'ionicons/icons';
import {
    listarEnlaces, crearEnlace, actualizarEnlace, eliminarEnlace,
    restaurarEnlace, eliminarEnlacePermanente, historialEnlaces,
    candidatosPendientesDeProducto,
} from '../utils/catalogoAdmin';
import './EnlacesProducto.css';
import { confirmarDescarte } from '../utils/confirmarDescarte';
import TablaComparativaCandidatos from './TablaComparativaCandidatos';
import { RECURSOS_CATALOGO } from '../pages/data/catalogoCampos.data';

const pesos = (n) => `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;

// Cómo se supo del descuento — se enseña junto al porcentaje para que se
// pueda juzgar cuánto confiar. 'api_ml' es el más sólido: lo afirma la
// propia tienda hoy, no se dedujo comparando con una captura anterior.
const ORIGEN_DESCUENTO = {
    api_ml: 'precio de lista de la tienda (API de Mercado Libre)',
    jsonld: 'datos publicados por la tienda, contra el precio anterior',
    meta: 'datos publicados por la tienda, contra el precio anterior',
};

const VACIO = {
    tienda: '', url: '', telefono: '', precio_mxn: '', principal: false, nota: '',
    descuento_pct: '', descuento_precio_antes_mxn: '', descuento_vigente_hasta: '',
};

/**
 * Dónde comprar un producto del catálogo — VARIAS tiendas, con su precio
 * cada una.
 *
 * Vive en la lista del catálogo y no dentro de `CatalogoItemPanel` a
 * propósito: un enlace cuelga de un producto que ya existe (la ruta es
 * `/<recurso>/<id>/enlaces`), así que no hay dónde colgarlo mientras se
 * captura un producto nuevo que todavía no tiene id.
 *
 * El precio de cada tienda lo puede escribir una persona o llenarlo solo la
 * tarea diaria de verificación (backend/app/tasks.py) — de ahí el "verificado"
 * y el porcentaje de descuento, que solo salen cuando vienen de esa tarea.
 */
const EnlacesProducto = ({ recurso, producto, onCambio }) => {
    // La lista llega DENTRO del producto (el backend la manda en su
    // `to_dict()`), así que no se copia a estado ni se vuelve a pedir al
    // abrir: se lee de la prop. `recargados` solo la sustituye después de
    // crear/editar/borrar, que es cuando esta vista sabe algo que la lista
    // de arriba todavía no. Copiarla a estado con un useEffect era además
    // un setState síncrono dentro de un efecto (react-hooks/set-state-in-effect).
    const [recargados, setRecargados] = useState(null);
    const enlaces = recargados ?? producto.enlaces ?? [];
    const [cargando, setCargando] = useState(false);
    const [editando, setEditando] = useState(null); // id, o 'nuevo', o null
    const [form, setForm] = useState(VACIO);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState(null);
    const [presentAlert] = useIonAlert();
    // Vista de eliminados e historial: ninguna de las dos se pide hasta que
    // alguien la abre — son datos que la mayoría de las veces nadie mira.
    const [eliminados, setEliminados] = useState(null);
    const [historial, setHistorial] = useState(null);

    // ── Hallazgos de "Buscar más tiendas", pendientes de revisión ───────
    //
    // A diferencia de Eliminados/Historial (que se piden solo al abrirlos),
    // esto se carga EN CUANTO se abre el panel de tiendas: es justo lo que
    // "Buscar más tiendas" dejó pendiente para ESTE producto, y esconderlo
    // detrás de otro botón más sería el mismo problema que se está
    // arreglando —una cosa relacionada, un clic de más para verla—.
    //
    // Reportado tal cual: "no quiero que se vaya a candidato, candidato es
    // otra cosa, no tienen nada que ver con eso". Antes de esto, revisar un
    // hallazgo de un producto YA en el catálogo obligaba a ir a la pestaña
    // Candidatos (que es para productos NUEVOS sin descubrir todavía) y
    // encontrarlo ahí, mezclado con los que sí lo son.
    const [candidatosPendientes, setCandidatosPendientes] = useState(null);
    // La tabla comparativa arranca abierta (es justo lo que "Buscar más
    // tiendas" dejó pendiente), pero se puede cerrar como cualquier panel —
    // reportado: "no puede cerrarse".
    const [revisionAbierta, setRevisionAbierta] = useState(true);

    const cargarCandidatosPendientes = () => {
        candidatosPendientesDeProducto(recurso, producto.id)
            .then(setCandidatosPendientes)
            .catch(() => setCandidatosPendientes([]));
    };

    useEffect(() => {
        cargarCandidatosPendientes();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [recurso, producto.id]);

    const recargar = async () => {
        setCargando(true);
        try {
            setRecargados(await listarEnlaces(recurso, producto.id));
            onCambio?.();
        } catch {
            // Se deja lo que ya había: no se vacía una lista buena por un
            // fallo de red.
        } finally {
            setCargando(false);
        }
    };

    // Los valores con los que se abrió el formulario, para saber si de verdad
    // cambió algo antes de avisar al cerrar. En un ref y no en estado: solo se
    // consulta al salir, no participa en el render.
    const inicialRef = useRef(VACIO);

    const abrirNuevo = () => {
        setForm(VACIO); inicialRef.current = VACIO;
        setError(null); setEditando('nuevo');
    };
    const abrirEditar = (e) => {
        setForm({
            tienda: e.tienda ?? '',
            url: e.url ?? '',
            telefono: e.telefono ?? '',
            precio_mxn: e.precio_mxn ?? '',
            nota: e.nota ?? '',
            principal: Boolean(e.principal),
            descuento_pct: e.descuento_pct ?? '',
            descuento_precio_antes_mxn: e.descuento_precio_antes_mxn ?? '',
            descuento_vigente_hasta: e.descuento_vigente_hasta ?? '',
        });
        inicialRef.current = {
            tienda: e.tienda ?? '', url: e.url ?? '', telefono: e.telefono ?? '',
            precio_mxn: e.precio_mxn ?? '', nota: e.nota ?? '',
            principal: Boolean(e.principal), descuento_pct: e.descuento_pct ?? '',
            descuento_precio_antes_mxn: e.descuento_precio_antes_mxn ?? '',
            descuento_vigente_hasta: e.descuento_vigente_hasta ?? '',
        };
        setError(null);
        setEditando(e.id);
    };

    // Cerrar el formulario de tienda pierde lo escrito, así que pasa por el
    // mismo aviso que el resto de los CRUD. Sin cambios cierra directo.
    const cerrarFormulario = async () => {
        const cambio = Object.keys(inicialRef.current).some(
            (k) => String(form[k] ?? '') !== String(inicialRef.current[k] ?? ''),
        );
        if (cambio && !(await confirmarDescarte())) return;
        setEditando(null);
    };

    const guardar = async () => {
        setError(null);
        const datos = {
            tienda: form.tienda.trim(),
            url: form.url.trim() || null,
            telefono: form.telefono.trim() || null,
            precio_mxn: form.precio_mxn === '' ? null : Number(form.precio_mxn),
            nota: form.nota.trim() || null,
            principal: form.principal,
            // El descuento se puede capturar a mano: casi ninguna tienda lo
            // publica en el marcado, lo anuncia en el texto de la promoción.
            descuento_pct: form.descuento_pct === '' ? null : Number(form.descuento_pct),
            descuento_precio_antes_mxn:
                form.descuento_precio_antes_mxn === '' ? null : Number(form.descuento_precio_antes_mxn),
            descuento_vigente_hasta: form.descuento_vigente_hasta || null,
        };
        if (!datos.tienda) { setError('Falta el nombre de la tienda.'); return; }
        setGuardando(true);
        try {
            const esNuevo = editando === 'nuevo';
            if (esNuevo) await crearEnlace(recurso, producto.id, datos);
            else await actualizarEnlace(recurso, producto.id, editando, datos);
            setEditando(null);
            await recargar();
            // Se avisa DESPUÉS del await: si la petición hubiera fallado,
            // `apiCliente` habría lanzado y esta línea no se alcanza. O sea que
            // llegar aquí ya es la confirmación de un 200/201 real.
            avisoOk(esNuevo ? `${datos.tienda} agregada.` : 'Tienda actualizada.');
        } catch (err) {
            // El error de VALIDACIÓN se queda en el formulario, junto al campo
            // que hay que corregir. Lo demás (permiso, red, servidor) va en
            // aviso: no es algo que se arregle editando el formulario.
            if (err.status === 400 || err.status === 422) {
                setError(err.data?.detalle
                    ? Object.values(err.data.detalle).flat().map((t) => String(t).replace(/\.$/, '')).join('. ')
                    : err.data?.error || 'No se pudo guardar.');
            } else {
                avisoError(err, 'No se pudo guardar la tienda.');
            }
        } finally {
            setGuardando(false);
        }
    };

    // Acepta el precio que la rutina observó pero no aplicó. Es la persona
    // quien decide: por eso es un botón y no algo que pase solo.
    const aceptarSugerencia = async (e) => {
        try {
            await actualizarEnlace(recurso, producto.id, e.id, { precio_mxn: e.precio_observado_mxn });
            await recargar();
            avisoOk('Precio aplicado.');
        } catch (err) {
            avisoError(err, 'No se pudo aplicar el precio.');
        }
    };

    const cargarEliminados = async () => {
        try {
            setEliminados(await listarEnlaces(recurso, producto.id, { eliminados: true }));
        } catch (err) {
            avisoError(err, 'No se pudieron cargar las tiendas eliminadas.');
        }
    };

    const cargarHistorial = async () => {
        try {
            setHistorial(await historialEnlaces(recurso, producto.id));
        } catch (err) {
            avisoError(err, 'No se pudo cargar el historial.');
        }
    };

    // ANTES esto borraba sin preguntar y sin vuelta atrás. Así se perdió un
    // enlace real con su descuento: un toque de más y no había dónde ir a
    // buscarlo. Ahora confirma y la baja es reversible.
    const borrar = (e) => presentAlert({
        header: 'Eliminar tienda',
        message: `"${e.tienda}" pasará a "Eliminadas", junto con su precio y su descuento. Se puede restaurar después.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Eliminar',
                role: 'destructive',
                handler: async () => {
                    try {
                        await eliminarEnlace(recurso, producto.id, e.id);
                        await recargar();
                        if (eliminados) await cargarEliminados();
                        avisoOk(`${e.tienda} eliminada. Se puede restaurar.`);
                    } catch (err) {
                        avisoError(err, 'No se pudo eliminar la tienda.');
                    }
                },
            },
        ],
    });

    const restaurar = async (e) => {
        try {
            await restaurarEnlace(recurso, producto.id, e.id);
            await recargar();
            await cargarEliminados();
            avisoOk(`${e.tienda} restaurada.`);
        } catch (err) {
            avisoError(err, 'No se pudo restaurar la tienda.');
        }
    };

    const borrarParaSiempre = (e) => presentAlert({
        header: 'Borrar para siempre',
        message: `"${e.tienda}" se borrará de la base de datos y no se podrá recuperar. Su historial de precios y descuentos SÍ se conserva.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Borrar para siempre',
                role: 'destructive',
                handler: async () => {
                    try {
                        await eliminarEnlacePermanente(recurso, producto.id, e.id);
                        await cargarEliminados();
                        avisoOk(`${e.tienda} borrada definitivamente.`);
                    } catch (err) {
                        avisoError(err, 'No se pudo borrar la tienda.');
                    }
                },
            },
        ],
    });

    // Los dos campos del descuento se completan MUTUAMENTE: con el precio
    // vigente y uno de los dos, el otro sale por despeje. Antes había que
    // escribir los dos a mano y nada comprobaba que cuadraran, así que se
    // podía guardar "−31.51 %" con un precio de lista que no daba ese
    // porcentaje — y así estaba el dato que se reportó.
    const vistaPrevia = (() => {
        const final = Number(form.precio_mxn);
        if (!final || final <= 0) return null;
        const pct = form.descuento_pct === '' ? null : Number(form.descuento_pct);
        const antes = form.descuento_precio_antes_mxn === '' ? null : Number(form.descuento_precio_antes_mxn);
        if (pct == null && antes == null) return null;

        let lista;
        if (antes != null && antes > 0) {
            if (antes <= final) {
                return { error: 'El precio de lista tiene que ser MAYOR que el precio con oferta.' };
            }
            lista = antes;
        } else {
            if (!(pct > 0 && pct < 100)) {
                return { error: 'El descuento tiene que estar entre 0 y 100 %.' };
            }
            lista = final / (1 - pct / 100);
        }
        return {
            final,
            lista: Math.round(lista * 100) / 100,
            ahorro: Math.round((lista - final) * 100) / 100,
            pct: Math.round((1 - final / lista) * 1000) / 10,
        };
    })();

    // El más barato se marca aparte: es la razón de tener varias tiendas.
    const precios = enlaces.filter((e) => e.precio_mxn != null).map((e) => e.precio_mxn);
    const barato = precios.length ? Math.min(...precios) : null;

    const campoTexto = (clave, etiqueta, tipo = 'text', placeholder = '') => (
        <label className="enlace-campo">
            <span className="enlace-campo__etiqueta">{etiqueta}</span>
            <input
                className="enlace-campo__input"
                type={tipo}
                value={form[clave]}
                placeholder={placeholder}
                onChange={(ev) => setForm((f) => ({ ...f, [clave]: ev.target.value }))}
            />
        </label>
    );

    return (
        <div className="enlaces">
            <div className="enlaces__cabecera">
                <span className="enlaces__titulo">Dónde comprarlo</span>
                {cargando && <IonSpinner name="dots" />}
                <IonButton fill="clear" size="small" onClick={abrirNuevo}>
                    <IonIcon slot="start" icon={addOutline} />
                    Agregar tienda
                </IonButton>
                {/* Las dos vistas se piden solo al abrirlas: la mayoría de
                    las veces nadie las mira, y cargarlas siempre serían dos
                    peticiones de más por producto abierto. */}
                <IonButton
                    fill="clear"
                    size="small"
                    onClick={() => (eliminados ? setEliminados(null) : cargarEliminados())}
                >
                    <IonIcon slot="start" icon={eliminados ? eyeOutline : eyeOffOutline} />
                    {eliminados ? 'Ocultar eliminadas' : 'Eliminadas'}
                </IonButton>
                <IonButton
                    fill="clear"
                    size="small"
                    onClick={() => (historial ? setHistorial(null) : cargarHistorial())}
                >
                    <IonIcon slot="start" icon={timeOutline} />
                    {historial ? 'Ocultar historial' : 'Historial'}
                </IonButton>
            </div>

            {/* Siempre visible en cuanto hay algo, no detrás de un tercer
                botón de "abrir": es justo lo que "Buscar más tiendas" dejó
                pendiente para ESTE producto, y esconderlo sería el mismo
                problema que esta sección existe para arreglar.

                La tabla comparativa reemplaza el "Revisar y aprobar" de uno
                en uno — pedido explícito: "el sistema estaba muy
                incompleto... una tabla comparativa para decir qué quiero
                usar de cada tienda que se encontró, aparte de qué tiendas
                sí saldrá". Ver TablaComparativaCandidatos.jsx. */}
            {candidatosPendientes?.length > 0 && (
                <div className="enlaces__panel enlaces__panel--revision">
                    <button
                        type="button"
                        className="enlaces__panel-titulo enlaces__panel-titulo--boton"
                        onClick={() => setRevisionAbierta((v) => !v)}
                        aria-expanded={revisionAbierta}
                    >
                        Por revisar ({candidatosPendientes.length})
                    </button>
                    <TablaComparativaCandidatos
                        producto={producto}
                        candidatos={candidatosPendientes}
                        tipoProducto={RECURSOS_CATALOGO[recurso].tipoProducto}
                        campos={RECURSOS_CATALOGO[recurso].campos}
                        abierto={revisionAbierta}
                        onCerrar={() => setRevisionAbierta(false)}
                        onGuardado={() => { cargarCandidatosPendientes(); recargar(); }}
                    />
                </div>
            )}

            {eliminados && (
                <div className="enlaces__panel">
                    <span className="enlaces__panel-titulo">Tiendas eliminadas</span>
                    {eliminados.length === 0 ? (
                        <IonNote className="enlaces__vacio">Ninguna. Nada que recuperar.</IonNote>
                    ) : eliminados.map((e) => (
                        <div key={e.id} className="enlaces__fila-baja">
                            <div className="enlaces__fila-baja-datos">
                                <span className="enlaces__fila-baja-tienda">{e.tienda}</span>
                                <IonNote>
                                    {e.precio_mxn != null ? pesos(e.precio_mxn) : 'sin precio'}
                                    {e.descuento_pct != null && ` (−${e.descuento_pct}%)`}
                                </IonNote>
                            </div>
                            <IonButton fill="clear" size="small" onClick={() => restaurar(e)}>
                                <IonIcon slot="start" icon={refreshOutline} />
                                Restaurar
                            </IonButton>
                            <IonButton fill="clear" size="small" color="danger"
                                       onClick={() => borrarParaSiempre(e)}>
                                <IonIcon slot="icon-only" icon={trashOutline} />
                            </IonButton>
                        </div>
                    ))}
                </div>
            )}

            {historial && (
                <div className="enlaces__panel">
                    <span className="enlaces__panel-titulo">Precios y descuentos anteriores</span>
                    {historial.length === 0 ? (
                        <IonNote className="enlaces__vacio">Todavía no hay capturas.</IonNote>
                    ) : historial.map((h) => (
                        <div key={h.id} className="enlaces__fila-historial">
                            <span className="enlaces__hist-fecha">
                                {new Date(h.capturado_en).toLocaleDateString('es-MX',
                                    { day: '2-digit', month: 'short', year: '2-digit' })}
                            </span>
                            <span className="enlaces__hist-tienda" title={h.tienda}>{h.tienda}</span>
                            <span className="enlaces__hist-precio">
                                {h.precio_mxn != null ? pesos(h.precio_mxn) : 'Sin precio'}
                            </span>
                            {/* El descuento se marca aparte porque es el dato que
                                se viene a buscar aquí: qué ofertas hubo y hasta
                                cuándo valían. */}
                            {h.descuento_pct != null ? (
                                <span className="enlaces__hist-descuento">
                                    −{h.descuento_pct}%
                                    {h.descuento_vigente_hasta && ` hasta ${h.descuento_vigente_hasta}`}
                                </span>
                            ) : <span className="enlaces__hist-descuento enlaces__hist-vacio">sin descuento</span>}
                            {/* Quién escribió la fila: una persona o el bot. Un
                                precio confirmado por teléfono y uno raspado de
                                una página no valen lo mismo. */}
                            <IonNote className="enlaces__hist-origen">
                                {h.origen === 'manual' ? 'a mano'
                                    : h.origen === 'baja' ? 'al eliminar' : 'rutina'}
                            </IonNote>
                        </div>
                    ))}
                </div>
            )}

            {enlaces.length === 0 && editando === null && (
                <IonNote className="enlaces__vacio">
                    Sin tiendas registradas. Nadie puede saber dónde conseguirlo.
                </IonNote>
            )}

            <ul className="enlaces__lista">
                {enlaces.map((e) => (
                    <li key={e.id} className="enlace">
                        <div className="enlace__datos">
                            <span className="enlace__tienda">
                                {e.tienda}
                                {e.principal && (
                                    <IonIcon
                                        className="enlace__oficial"
                                        icon={checkmarkCircle}
                                        title="Enlace oficial del producto"
                                    />
                                )}
                                {e.origen === 'rutina' && (
                                    <span className="enlace__marca-origen" title="Lo encontró la búsqueda automática; la rutina lo mantiene al día">
                                        auto
                                    </span>
                                )}
                            </span>
                            {e.nota && (
                                /* Contexto que antes se metía dentro del nombre
                                   de la tienda y lo volvía ilegible ("Aquatienda.mx
                                   / Deriego.com (distribuidores...)"). Aquí no
                                   estorba y no hace creer que el enlace lleva a
                                   varias tiendas. */
                                <span className="enlace__nota">{e.nota}</span>
                            )}
                            <span className="enlace__meta">
                                {/* El precio TACHADO va antes del vigente,
                                    que es como se lee una oferta. Antes solo
                                    salía "$6,026 −31.51%" y no había forma de
                                    saber desde qué precio: el número de la
                                    izquierda ya era el REBAJADO. */}
                                {e.descuento_vigente && e.precio_lista_mxn != null && (
                                    <span className="enlace__precio-lista">{pesos(e.precio_lista_mxn)}</span>
                                )}
                                {e.precio_mxn != null ? (
                                    <span
                                        className={`enlace__precio${e.precio_mxn === barato ? ' enlace__precio--barato' : ''}`}
                                    >
                                        {pesos(e.precio_mxn)}
                                        {e.precio_mxn === barato && precios.length > 1 && ', el más barato'}
                                    </span>
                                ) : (
                                    <span className="enlace__precio enlace__precio--sin">Sin precio</span>
                                )}
                                {e.descuento_pct != null && (
                                    <span className={`enlace__descuento${e.descuento_vigente ? '' : ' enlace__descuento--vencido'}`}>
                                        <IonIcon icon={pricetagOutline} aria-hidden="true" />
                                        −{Number(e.descuento_pct).toFixed(0)}%
                                        {/* Un descuento terminado NO se borra: se
                                            dice cuándo terminó. Así queda el
                                            registro de que ese producto estuvo
                                            en oferta, sin anunciarla como viva. */}
                                        {!e.descuento_vigente && (
                                            e.descuento_termino_en
                                                ? `, terminó el ${e.descuento_termino_en}`
                                                : ' (vencido)'
                                        )}
                                    </span>
                                )}
                                {e.descuento_vigente && e.precio_lista_mxn != null && e.precio_mxn != null && (
                                    <span className="enlace__ahorro">
                                        ahorras {pesos(e.precio_lista_mxn - e.precio_mxn)}
                                    </span>
                                )}
                                {e.precio_verificado_en && (
                                    <span className="enlace__verificado">
                                        verificado {new Date(e.precio_verificado_en).toLocaleDateString('es-MX')}
                                    </span>
                                )}
                                {/* Si la tienda publica en otra moneda se
                                    dice cuál y a qué tipo de cambio se
                                    convirtió: el precio en pesos es un
                                    cálculo nuestro, no lo que ese
                                    comercio cobra, y eso tiene que
                                    quedar claro antes de comparar. */}
                                {e.moneda && e.moneda !== 'MXN' && e.precio_original != null && (
                                    <span className="enlace__moneda">
                                        publicado en {e.precio_original.toLocaleString('es-MX')} {e.moneda}
                                        {e.tipo_cambio ? `, TC ${Number(e.tipo_cambio).toFixed(2)}` : ''}
                                        {e.tipo_cambio_fecha ? ` (${e.tipo_cambio_fecha})` : ''}
                                    </span>
                                )}
                            </span>
                            {/* El descuento, explicado. Un "−36%" suelto no
                                dice de qué precio bajó, en qué tienda, ni
                                con qué respaldo — y sin eso no hay forma de
                                saber si conviene o si es un error de
                                lectura de la página. */}
                            {/* La rutina vio otro precio pero NO lo aplicó:
                                este enlace lo capturó una persona y su dato
                                manda. Se enseña como sugerencia con un botón
                                para aceptarla, que es "corregir" sin
                                "sobreponer". */}
                            {e.origen === 'manual' && e.precio_observado_mxn != null
                                && e.precio_mxn != null
                                && Math.abs(e.precio_observado_mxn - e.precio_mxn) > 0.01 && (
                                <span className="enlace__sugerencia">
                                    La tienda ahora marca {pesos(e.precio_observado_mxn)}
                                    {e.precio_observado_en
                                        ? ` (${new Date(e.precio_observado_en).toLocaleDateString('es-MX')})`
                                        : ''}
                                    <button
                                        type="button"
                                        className="enlace__aceptar"
                                        onClick={() => aceptarSugerencia(e)}
                                    >
                                        Usar ese precio
                                    </button>
                                </span>
                            )}
                            {e.descuento_pct != null && (
                                <span className="enlace__origen">
                                    {e.descuento_precio_antes_mxn != null && (
                                        <>de <s>{pesos(e.descuento_precio_antes_mxn)}</s> a {pesos(e.precio_mxn)} </>
                                    )}
                                    en {e.tienda}
                                    {e.descuento_vigente_hasta
                                        ? `, ${e.descuento_vigente ? 'vence' : 'venció'} el ${e.descuento_vigente_hasta}`
                                        : ', sin fecha de vencimiento publicada'}
                                    {ORIGEN_DESCUENTO[e.descuento_metodo] && `, ${ORIGEN_DESCUENTO[e.descuento_metodo]}`}
                                </span>
                            )}
                        </div>
                        <div className="enlace__acciones">
                            {e.url && (
                                <a
                                    className="enlace__ir"
                                    href={e.url}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    aria-label={`Abrir ${e.tienda} en otra pestaña`}
                                >
                                    <IonIcon icon={openOutline} />
                                </a>
                            )}
                            {e.telefono && (
                                <a className="enlace__ir" href={`tel:${e.telefono}`} aria-label={`Llamar a ${e.tienda}`}>
                                    <IonIcon icon={callOutline} />
                                </a>
                            )}
                            <IonButton fill="clear" size="small" className="sin-medallon" aria-label="Editar tienda" onClick={() => abrirEditar(e)}>
                                <IonIcon slot="icon-only" icon={createOutline} />
                            </IonButton>
                            <IonButton fill="clear" size="small" color="danger" className="sin-medallon" aria-label="Quitar tienda" onClick={() => borrar(e)}>
                                <IonIcon slot="icon-only" icon={trashOutline} />
                            </IonButton>
                        </div>
                    </li>
                ))}
            </ul>

            {editando !== null && (
                <div className="enlaces__form">
                    <div className="enlaces__form-campos">
                        {campoTexto('tienda', 'Tienda *', 'text', 'Amazon México, Ferretería local…')}
                        {campoTexto('url', 'Enlace', 'url', 'https://…')}
                        {campoTexto('telefono', 'Teléfono', 'tel', '999 123 4567')}
                        {campoTexto('precio_mxn', 'Precio (MXN)', 'number', '')}
                    </div>
                    {/* Descuento de ESTE enlace. Va aquí y no en el producto
                        porque una oferta es de una tienda concreta: el mismo
                        modelo puede estar rebajado en una y a precio de lista
                        en otra. */}
                    <p className="enlaces__subtitulo">Descuento en esta tienda (opcional)</p>
                    <div className="enlaces__form-campos">
                        {campoTexto('descuento_pct', 'Descuento (%)', 'number', '')}
                        {campoTexto('descuento_precio_antes_mxn', 'Precio de lista (antes de la oferta)', 'number', 'se calcula solo')}
                        {campoTexto('descuento_vigente_hasta', 'La oferta vence el', 'date', '')}
                    </div>
                    <div className="enlaces__form-campos">
                        {/* UNA tienda por enlace: el registro tiene un solo
                            `url`, y poner varias hacía que el nombre no
                            correspondiera con a dónde lleva. El backend lo
                            rechaza; lo demás va aquí. */}
                        {campoTexto('nota', 'Nota (otras tiendas, contexto, cómo se confirmó)', 'text', '')}
                    </div>
                    {/* Lo que se está capturando, en pesos y ya calculado.
                        Antes había dos casillas sueltas —"%" y "precio antes"—
                        y ninguna decía en cuánto queda: se reportó como
                        "poniendo 30 debería salir de 6000 a 5700 y no está". */}
                    {vistaPrevia && (
                        <p className="enlaces__previo" aria-live="polite">
                            {vistaPrevia.error ?? (
                                <>
                                    Queda en <b>{pesos(vistaPrevia.final)}</b>, desde{' '}
                                    <s>{pesos(vistaPrevia.lista)}</s> →{' '}
                                    ahorro de {pesos(vistaPrevia.ahorro)} ({vistaPrevia.pct}%)
                                </>
                            )}
                        </p>
                    )}
                    <label className="enlace-campo enlace-campo--check">
                        <input
                            type="checkbox"
                            checked={form.principal}
                            onChange={(ev) => setForm((f) => ({ ...f, principal: ev.target.checked }))}
                        />
                        <span>Es el enlace oficial del fabricante</span>
                    </label>
                    {error && <p className="enlaces__error" role="alert">{error}</p>}
                    <div className="enlaces__form-acciones">
                        <IonButton fill="clear" size="small" onClick={cerrarFormulario}>
                            <IonIcon slot="start" icon={closeOutline} />
                            Cancelar
                        </IonButton>
                        <IonButton size="small" disabled={guardando} onClick={guardar}>
                            {guardando ? 'Guardando…' : 'Guardar tienda'}
                        </IonButton>
                    </div>
                </div>
            )}

        </div>
    );
};

export default EnlacesProducto;
