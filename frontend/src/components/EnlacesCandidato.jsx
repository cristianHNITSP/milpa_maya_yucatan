import { useState, useRef } from 'react';
import { IonIcon } from '@ionic/react';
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
import HoldButton from './bits/HoldButton';
import './EnlacesProducto.css';
import FuseButton from './bits/FuseButton';
import { Nota } from './bits/Seccion';
import Boton from './bits/Boton';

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
    // A la papelera sin alerta: el botón es de MECHA (bits/FuseButton): se puede
    // deshacer mientras arde, y esto corre cuando se consume.
    const eliminar = async (f) => {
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
    };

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

    // Mantener pulsado = confirmado (bits/HoldButton), sin alerta.
    const borrarParaSiempre = async (f) => {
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
    };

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
                <Boton variante="claro" tam="sm" icono={addOutline} onClick={abrirNuevo}>
                    
                    Agregar enlace
                </Boton>
                <Boton variante="claro" tam="sm" icono={verEliminadas ? eyeOutline : eyeOffOutline} onClick={() => setVerEliminadas((v) => !v)}>
                    
                    {verEliminadas ? 'Ocultar eliminadas' : 'Eliminadas'}
                </Boton>
                <Boton variante="claro" tam="sm" icono={timeOutline} onClick={() => setVerHistorial((v) => !v)}>
                    
                    {verHistorial ? 'Ocultar historial' : 'Historial'}
                </Boton>
            </div>

            {verEliminadas && (
                <div className="enlaces__panel">
                    <span className="enlaces__panel-titulo">Enlaces eliminados</span>
                    {eliminadas.length === 0 ? (
                        <Nota className="enlaces__vacio">Ninguno. Nada que recuperar.</Nota>
                    ) : eliminadas.map((f) => (
                        <div key={f.id} className="enlaces__fila-baja">
                            <div className="enlaces__fila-baja-datos">
                                <span className="enlaces__fila-baja-tienda">{f.tienda}</span>
                                <Nota>{f.precio_mxn != null ? pesos(f.precio_mxn) : 'sin precio'}</Nota>
                            </div>
                            <Boton variante="claro" tam="sm" icono={refreshOutline} disabled={procesando === f.id} onClick={() => restaurar(f)}>
                                
                                Restaurar
                            </Boton>
                            <HoldButton
                                soloIcono
                                size="sm"
                                disabled={procesando === f.id}
                                icon={<IonIcon icon={trashOutline} aria-hidden="true" />}
                                aria-label={`Mantén pulsado para borrar para siempre ${f.tienda}`}
                                onHold={() => borrarParaSiempre(f)}
                            />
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
                            <Nota className="enlaces__hist-origen">
                                {f.origen === 'manual' ? 'a mano' : f.id === null ? 'búsqueda original' : 'rutina'}
                            </Nota>
                        </div>
                    ))}
                </div>
            )}

            {activas.length === 0 && !agregando && (
                <Nota className="enlaces__vacio">Sin enlaces activos.</Nota>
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
                                <FuseButton soloIcono size="sm" disabled={procesando === f.id} aria-label="Quitar enlace" onCommit={() => eliminar(f)} />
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
                        <Boton variante="claro" tam="sm" icono={closeOutline} onClick={cerrarFormulario}>
                            
                            Cancelar
                        </Boton>
                        <Boton tam="sm" disabled={guardando} onClick={guardar}>
                            {guardando ? 'Guardando…' : 'Guardar enlace'}
                        </Boton>
                    </div>
                </div>
            )}
        </div>
    );
};

export default EnlacesCandidato;
