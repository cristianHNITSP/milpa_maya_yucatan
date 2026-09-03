import { useState, useRef } from 'react';
import { IonButton, IonIcon, IonNote, useIonAlert } from '@ionic/react';
import {
    addOutline, closeOutline, openOutline, pricetagOutline,
    eyeOffOutline, eyeOutline, refreshOutline, timeOutline, trashOutline,
} from 'ionicons/icons';
import {
    editarCandidato, eliminarFuenteCandidato, restaurarFuenteCandidato,
    eliminarFuenteCandidatoPermanente,
} from '../utils/catalogoAdmin';
import { avisoOk, avisoError } from '../utils/avisos';
import { confirmarDescarte } from '../utils/confirmarDescarte';
import './EnlacesProducto.css';

const pesos = (n) => `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;

const VACIO = { tienda: '', url: '', etiqueta: '' };

/**
 * Dónde se vio este candidato — la misma idea que `EnlacesProducto.jsx`
 * (varias tiendas, un precio cada una, baja reversible), pero sobre un
 * candidato que TODAVÍA no es un producto real: aquí no hay id de
 * EnlaceProducto ni tabla de historial de precios, solo la lista JSONB
 * `fuentes_adicionales` (ver `editar_candidato` y los tres endpoints
 * `/enlaces/<id>/...` en backend/app/catalogo/routes.py) más el enlace de
 * ORIGEN del candidato (`candidato.url`/`tienda`), que es su propia
 * identidad y no se deshabilita ni se borra desde aquí.
 *
 * Reportado: "de las tiendas también va aparte, como en el otro [...]
 * falta el sistema para deshabilitar enlaces o eliminar y el historial
 * como básicamente hace el catálogo".
 */
const EnlacesCandidato = ({ candidato, onCambio }) => {
    const [agregando, setAgregando] = useState(false);
    const [form, setForm] = useState(VACIO);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState(null);
    const [procesando, setProcesando] = useState(null); // id de la fuente en curso, o null
    const [verEliminadas, setVerEliminadas] = useState(false);
    const [verHistorial, setVerHistorial] = useState(false);
    const [presentAlert] = useIonAlert();
    const inicialRef = useRef(VACIO);

    const origen = {
        id: null,
        tienda: candidato.tienda || 'Tienda no especificada',
        url: candidato.url,
        precio_mxn: candidato.precio_mxn,
        encontrado_en: candidato.encontrado_en,
        origen: 'rutina',
        activo: true,
        // `enlace_activo === false` (no `undefined`): `null`/`undefined`
        // significa "todavía no se ha vuelto a comprobar", no "está
        // muerto" — ver `verificar_candidatos_pendientes` en tasks.py.
        muerto: candidato.enlace_activo === false,
    };
    const todas = [
        origen,
        ...(candidato.fuentes_adicionales || []).map((f) => ({
            id: f.id ?? null,
            tienda: f.tienda || f.etiqueta || 'Otra tienda',
            url: f.url,
            precio_mxn: f.precio_mxn,
            encontrado_en: f.encontrado_en,
            origen: f.agregado_a_mano ? 'manual' : 'rutina',
            // Entradas viejas (agregadas antes de que `activo` existiera)
            // se tratan como activas: no había forma de haberlas dado de
            // baja todavía.
            activo: f.activo !== false,
            muerto: Boolean(f.enlace_muerto_en),
        })),
    ];
    const activas = todas.filter((f) => f.activo);
    const eliminadas = todas.filter((f) => !f.activo);

    const precios = activas.filter((f) => f.precio_mxn != null).map((f) => f.precio_mxn);
    const barato = precios.length > 1 ? Math.min(...precios) : null;

    const abrirNuevo = () => {
        setForm(VACIO); inicialRef.current = VACIO;
        setError(null); setAgregando(true);
    };

    const cerrarFormulario = async () => {
        const cambio = Object.keys(inicialRef.current).some(
            (k) => String(form[k] ?? '') !== String(inicialRef.current[k] ?? ''),
        );
        if (cambio && !(await confirmarDescarte())) return;
        setAgregando(false);
    };

    const guardar = async () => {
        setError(null);
        const url = form.url.trim();
        if (!url) { setError('Falta el enlace.'); return; }
        setGuardando(true);
        try {
            await editarCandidato(candidato.id, {
                nueva_fuente: { url, tienda: form.tienda.trim() || null, etiqueta: form.etiqueta.trim() || null },
            });
            setAgregando(false);
            onCambio?.();
            avisoOk('Enlace agregado.');
        } catch (err) {
            if (err.status === 400 || err.status === 422) {
                setError(err.data?.detalle
                    ? Object.values(err.data.detalle).flat().map((t) => String(t).replace(/\.$/, '')).join('. ')
                    : err.data?.error || 'No se pudo guardar.');
            } else {
                avisoError(err, 'No se pudo agregar el enlace.');
            }
        } finally {
            setGuardando(false);
        }
    };

    // ANTES esto no existía: no había forma de sacar un enlace equivocado
    // sin perderlo para siempre. Ahora pasa por "Eliminadas", reversible,
    // igual que las tiendas del catálogo real.
    const eliminar = (f) => presentAlert({
        header: 'Eliminar enlace',
        message: `"${f.tienda}" pasará a "Eliminadas". Se puede restaurar después.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Eliminar',
                role: 'destructive',
                handler: async () => {
                    setProcesando(f.id);
                    try {
                        await eliminarFuenteCandidato(candidato.id, f.id);
                        onCambio?.();
                        avisoOk(`${f.tienda} eliminada. Se puede restaurar.`);
                    } catch (err) {
                        avisoError(err, 'No se pudo eliminar el enlace.');
                    } finally {
                        setProcesando(null);
                    }
                },
            },
        ],
    });

    const restaurar = async (f) => {
        setProcesando(f.id);
        try {
            await restaurarFuenteCandidato(candidato.id, f.id);
            onCambio?.();
            avisoOk(`${f.tienda} restaurada.`);
        } catch (err) {
            avisoError(err, 'No se pudo restaurar el enlace.');
        } finally {
            setProcesando(null);
        }
    };

    const borrarParaSiempre = (f) => presentAlert({
        header: 'Borrar para siempre',
        message: `"${f.tienda}" se borrará y no se podrá recuperar.`,
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            {
                text: 'Borrar para siempre',
                role: 'destructive',
                handler: async () => {
                    setProcesando(f.id);
                    try {
                        await eliminarFuenteCandidatoPermanente(candidato.id, f.id);
                        onCambio?.();
                        avisoOk(`${f.tienda} borrada definitivamente.`);
                    } catch (err) {
                        avisoError(err, 'No se pudo borrar el enlace.');
                    } finally {
                        setProcesando(null);
                    }
                },
            },
        ],
    });

    const campoTexto = (clave, etiqueta, placeholder = '') => (
        <label className="enlace-campo">
            <span className="enlace-campo__etiqueta">{etiqueta}</span>
            <input
                className="enlace-campo__input"
                type="text"
                value={form[clave]}
                placeholder={placeholder}
                onChange={(ev) => setForm((f) => ({ ...f, [clave]: ev.target.value }))}
            />
        </label>
    );

    // Ordenado del más reciente al más viejo — como cualquier historial,
    // se lee de arriba hacia abajo empezando por lo último que pasó.
    const historial = [...todas].sort((a, b) => (b.encontrado_en || '').localeCompare(a.encontrado_en || ''));

    return (
        <div className="enlaces">
            <div className="enlaces__cabecera">
                <span className="enlaces__titulo">Tiendas</span>
                <IonButton fill="clear" size="small" onClick={abrirNuevo}>
                    <IonIcon slot="start" icon={addOutline} />
                    Agregar enlace
                </IonButton>
                <IonButton fill="clear" size="small" onClick={() => setVerEliminadas((v) => !v)}>
                    <IonIcon slot="start" icon={verEliminadas ? eyeOutline : eyeOffOutline} />
                    {verEliminadas ? 'Ocultar eliminadas' : 'Eliminadas'}
                </IonButton>
                <IonButton fill="clear" size="small" onClick={() => setVerHistorial((v) => !v)}>
                    <IonIcon slot="start" icon={timeOutline} />
                    {verHistorial ? 'Ocultar historial' : 'Historial'}
                </IonButton>
            </div>

            {verEliminadas && (
                <div className="enlaces__panel">
                    <span className="enlaces__panel-titulo">Enlaces eliminados</span>
                    {eliminadas.length === 0 ? (
                        <IonNote className="enlaces__vacio">Ninguno. Nada que recuperar.</IonNote>
                    ) : eliminadas.map((f) => (
                        <div key={f.id} className="enlaces__fila-baja">
                            <div className="enlaces__fila-baja-datos">
                                <span className="enlaces__fila-baja-tienda">{f.tienda}</span>
                                <IonNote>{f.precio_mxn != null ? pesos(f.precio_mxn) : 'sin precio'}</IonNote>
                            </div>
                            <IonButton fill="clear" size="small" disabled={procesando === f.id} onClick={() => restaurar(f)}>
                                <IonIcon slot="start" icon={refreshOutline} />
                                Restaurar
                            </IonButton>
                            <IonButton fill="clear" size="small" color="danger" disabled={procesando === f.id}
                                       onClick={() => borrarParaSiempre(f)}>
                                <IonIcon slot="icon-only" icon={trashOutline} />
                            </IonButton>
                        </div>
                    ))}
                </div>
            )}

            {verHistorial && (
                <div className="enlaces__panel">
                    <span className="enlaces__panel-titulo">Cuándo se vio cada precio</span>
                    {historial.map((f, i) => (
                        <div key={f.id ?? `origen-${i}`} className="enlaces__fila-historial">
                            <span className="enlaces__hist-fecha">
                                {f.encontrado_en
                                    ? new Date(f.encontrado_en).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: '2-digit' })
                                    : '·'}
                            </span>
                            <span className="enlaces__hist-tienda" title={f.tienda}>{f.tienda}</span>
                            <span className="enlaces__hist-precio">
                                {f.precio_mxn != null ? pesos(f.precio_mxn) : 'Sin precio'}
                            </span>
                            <span className="enlaces__hist-descuento enlaces__hist-vacio">
                                {!f.activo ? 'eliminado' : ''}
                            </span>
                            <IonNote className="enlaces__hist-origen">
                                {f.origen === 'manual' ? 'a mano' : f.id === null ? 'búsqueda original' : 'rutina'}
                            </IonNote>
                        </div>
                    ))}
                </div>
            )}

            {activas.length === 0 && !agregando && (
                <IonNote className="enlaces__vacio">Sin enlaces activos.</IonNote>
            )}

            <ul className="enlaces__lista">
                {activas.map((f) => (
                    <li key={f.id ?? 'origen'} className="enlace">
                        <div className="enlace__datos">
                            <span className="enlace__tienda">
                                {f.tienda}
                                {f.origen === 'rutina' && (
                                    <span className="enlace__marca-origen" title="Lo encontró la búsqueda automática">
                                        auto
                                    </span>
                                )}
                                {f.muerto && (
                                    <span className="enlace__marca-origen" title="La última verificación no pudo abrir este enlace">
                                        no responde
                                    </span>
                                )}
                            </span>
                            <span className="enlace__meta">
                                {f.precio_mxn != null ? (
                                    <span className={`enlace__precio${f.precio_mxn === barato ? ' enlace__precio--barato' : ''}`}>
                                        <IonIcon icon={pricetagOutline} aria-hidden="true" />{' '}
                                        {pesos(f.precio_mxn)}
                                        {f.precio_mxn === barato && ', el más barato'}
                                    </span>
                                ) : (
                                    <span className="enlace__precio enlace__precio--sin">Sin precio</span>
                                )}
                            </span>
                        </div>
                        <div className="enlace__acciones">
                            {f.url && (
                                <a
                                    className="enlace__ir"
                                    href={f.url}
                                    target="_blank"
                                    rel="noreferrer noopener"
                                    aria-label={`Abrir ${f.tienda} en otra pestaña`}
                                >
                                    <IonIcon icon={openOutline} />
                                </a>
                            )}
                            {/* El enlace de ORIGEN (f.id === null) es la
                                identidad del candidato — no se deshabilita
                                por su cuenta, para eso está "Descartar"
                                sobre el candidato entero. */}
                            {f.id !== null && (
                                <IonButton fill="clear" size="small" color="danger" className="sin-medallon"
                                           disabled={procesando === f.id} aria-label="Quitar enlace" onClick={() => eliminar(f)}>
                                    <IonIcon slot="icon-only" icon={trashOutline} />
                                </IonButton>
                            )}
                        </div>
                    </li>
                ))}
            </ul>

            {agregando && (
                <div className="enlaces__form">
                    <div className="enlaces__form-campos">
                        {campoTexto('url', 'Enlace *', 'https://…')}
                        {campoTexto('tienda', 'Tienda', 'Amazon México, Ferretería local…')}
                        {campoTexto('etiqueta', 'Qué es (opcional)', 'Ficha técnica, otra tienda…')}
                    </div>
                    {error && <p className="enlaces__error" role="alert">{error}</p>}
                    <div className="enlaces__form-acciones">
                        <IonButton fill="clear" size="small" onClick={cerrarFormulario}>
                            <IonIcon slot="start" icon={closeOutline} />
                            Cancelar
                        </IonButton>
                        <IonButton size="small" disabled={guardando} onClick={guardar}>
                            {guardando ? 'Guardando…' : 'Guardar enlace'}
                        </IonButton>
                    </div>
                </div>
            )}
        </div>
    );
};

export default EnlacesCandidato;
