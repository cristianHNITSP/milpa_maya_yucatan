import { useState } from 'react';
import { IonButton, IonIcon, IonNote, IonSpinner } from '@ionic/react';
import {
    addOutline, closeOutline, openOutline, callOutline,
    pricetagOutline, checkmarkCircle, trashOutline, createOutline,
} from 'ionicons/icons';
import {
    listarEnlaces, crearEnlace, actualizarEnlace, eliminarEnlace,
} from '../utils/catalogoAdmin';
import './EnlacesProducto.css';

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
    tienda: '', url: '', telefono: '', precio_mxn: '', principal: false,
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

    const abrirNuevo = () => { setForm(VACIO); setError(null); setEditando('nuevo'); };
    const abrirEditar = (e) => {
        setForm({
            tienda: e.tienda ?? '',
            url: e.url ?? '',
            telefono: e.telefono ?? '',
            precio_mxn: e.precio_mxn ?? '',
            principal: Boolean(e.principal),
            descuento_pct: e.descuento_pct ?? '',
            descuento_precio_antes_mxn: e.descuento_precio_antes_mxn ?? '',
            descuento_vigente_hasta: e.descuento_vigente_hasta ?? '',
        });
        setError(null);
        setEditando(e.id);
    };

    const guardar = async () => {
        setError(null);
        const datos = {
            tienda: form.tienda.trim(),
            url: form.url.trim() || null,
            telefono: form.telefono.trim() || null,
            precio_mxn: form.precio_mxn === '' ? null : Number(form.precio_mxn),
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
            if (editando === 'nuevo') await crearEnlace(recurso, producto.id, datos);
            else await actualizarEnlace(recurso, producto.id, editando, datos);
            setEditando(null);
            await recargar();
        } catch (err) {
            setError(err.data?.detalle
                ? Object.values(err.data.detalle).flat().join(' · ')
                : err.data?.error || 'No se pudo guardar.');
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
        } catch (err) {
            setError(err.data?.error || 'No se pudo aplicar el precio.');
        }
    };

    const borrar = async (e) => {
        try {
            await eliminarEnlace(recurso, producto.id, e.id);
            await recargar();
        } catch (err) {
            setError(err.data?.error || 'No se pudo eliminar.');
        }
    };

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
            </div>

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
                            <span className="enlace__meta">
                                {e.precio_mxn != null ? (
                                    <span
                                        className={`enlace__precio${e.precio_mxn === barato ? ' enlace__precio--barato' : ''}`}
                                    >
                                        {pesos(e.precio_mxn)}
                                        {e.precio_mxn === barato && precios.length > 1 && ' · el más barato'}
                                    </span>
                                ) : (
                                    <span className="enlace__precio enlace__precio--sin">Sin precio</span>
                                )}
                                {e.descuento_pct != null && (
                                    <span className={`enlace__descuento${e.descuento_vigente ? '' : ' enlace__descuento--vencido'}`}>
                                        <IonIcon icon={pricetagOutline} aria-hidden="true" />
                                        −{e.descuento_pct}%
                                        {!e.descuento_vigente && ' (vencido)'}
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
                                        {e.tipo_cambio ? ` · TC ${Number(e.tipo_cambio).toFixed(2)}` : ''}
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
                                        ? ` · ${e.descuento_vigente ? 'vence' : 'venció'} el ${e.descuento_vigente_hasta}`
                                        : ' · sin fecha de vencimiento publicada'}
                                    {ORIGEN_DESCUENTO[e.descuento_metodo] && ` · ${ORIGEN_DESCUENTO[e.descuento_metodo]}`}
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
                        {campoTexto('descuento_precio_antes_mxn', 'Precio antes de la oferta', 'number', '')}
                        {campoTexto('descuento_vigente_hasta', 'La oferta vence el', 'date', '')}
                    </div>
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
                        <IonButton fill="clear" size="small" onClick={() => setEditando(null)}>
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
