import { forwardRef, useImperativeHandle, useState } from 'react';
import { IonButton, IonInput, IonSelect, IonSelectOption, IonNote, IonIcon } from '@ionic/react';
import {
    alertCircle, closeOutline, personAddOutline,
    eyeOutline, eyeOffOutline, copyOutline, refreshOutline,
} from 'ionicons/icons';
import './EditarUsuarioPanel.css';
import { confirmarDescarte } from '../utils/confirmarDescarte';
import { generarContrasenaSegura } from '../utils/contrasena';
import { avisoOk, avisoError } from '../utils/avisos';

/**
 * Dar de alta un usuario, DESPLEGADO en la propia lista — mismo patrón que
 * `EditarUsuarioPanel.jsx` (acordeón, sin tapar el listado), no el
 * `IonAlert` que había antes.
 *
 * Reportado tal cual: "en usuario ahí sí es un modal culero, usa el
 * panel" — el `IonAlert` no valida nada mientras escribes (el límite de
 * caracteres solo se notaba al fallar contra el servidor), no tiene
 * selector de rol (se tecleaba "admin, tecnico o agricultor" a mano, sin
 * corrección), y es visualmente inconsistente con el resto de la
 * administración, que ya usa este mismo acordeón para todo lo demás.
 *
 * No reutiliza `EditarUsuarioPanel` porque las formas son distintas: un
 * alta necesita contraseña (una edición no) y nace SIEMPRE editable (no
 * hay nada que "leer" todavía, a diferencia de editar una cuenta que ya
 * existe).
 */
const NuevoUsuarioPanel = forwardRef(({ abierto, rolesAsignables, puedeAsignarAdmin, onGuardar, onCerrar, error }, ref) => {
    const vacio = { nombre: '', apellidoPaterno: '', apellidoMaterno: '', email: '', password: '', rol: '' };
    const [form, setForm] = useState(vacio);
    const [guardando, setGuardando] = useState(false);
    // Reportado tal cual: el campo no dejaba ver lo que se estaba
    // tecleando — sin ojo no hay forma de comprobar un error de dedo antes
    // de dar de alta la cuenta con una contraseña que nadie llegó a leer.
    const [verPassword, setVerPassword] = useState(false);

    const hayCambios = Object.values(form).some((v) => v.trim() !== '');

    const cerrarConAviso = async () => {
        if (hayCambios && !(await confirmarDescarte())) return;
        setForm(vacio);
        onCerrar();
    };

    // Misma pieza que CatalogoItemPanel.jsx: le da al botón "Dar de alta"
    // (que en AdminResumenPage cambia de contexto a "Cerrar" mientras el
    // panel está abierto) una forma de cerrar que SÍ pasa por el aviso de
    // descartar cambios, en vez de apagar `abierto` a ciegas desde fuera.
    useImperativeHandle(ref, () => ({ cerrar: cerrarConAviso }));

    const set = (clave) => (e) => setForm((f) => ({ ...f, [clave]: e.detail.value ?? '' }));

    // Genera una y la deja a la vista de una vez (`setVerPassword(true)`):
    // si se quedara oculta detrás de puntos, la única forma de comprobar
    // que se copió bien sería copiarla igual — mostrarla es lo que hace
    // útil al botón de al lado.
    const generarPassword = () => {
        setForm((f) => ({ ...f, password: generarContrasenaSegura() }));
        setVerPassword(true);
    };

    const copiarPassword = async () => {
        if (!form.password) return;
        try {
            await navigator.clipboard.writeText(form.password);
            avisoOk('Contraseña copiada.');
        } catch (err) {
            // La Clipboard API puede fallar por permisos (sobre todo fuera
            // de un gesto directo del usuario, o sin TLS) — se avisa en vez
            // de fallar en silencio; con el ojo abierto la contraseña sigue
            // ahí para copiarla a mano.
            avisoError(err, 'No se pudo copiar. Cópiala a mano del campo.');
        }
    };

    const nombreVacio = !form.nombre.trim();
    const emailVacio = !form.email.trim();
    // Mismo mínimo que exige el backend (auth/schemas.py) — se avisa aquí
    // para no ir y volver al servidor solo para enterarse.
    const passwordCorta = form.password.length > 0 && form.password.length < 8;
    const passwordVacia = !form.password;
    const opciones = rolesAsignables.filter((r) => r !== 'admin' || puedeAsignarAdmin);
    const puedeGuardar = !nombreVacio && !emailVacio && !passwordVacia && !passwordCorta;

    const guardar = async () => {
        setGuardando(true);
        try {
            await onGuardar(form);
            setForm(vacio);
        } finally {
            setGuardando(false);
        }
    };

    return (
        <div className={`panel-edicion${abierto ? ' panel-edicion--abierto' : ''}`}>
            <div className="panel-edicion__caja">
                {abierto && (
                    <div className="panel-edicion__cuerpo">
                        <header className="panel-edicion__cabecera">
                            <p className="panel-edicion__quien">Dar de alta usuario</p>
                            <IonButton
                                fill="clear"
                                size="small"
                                className="sin-medallon"
                                aria-label="Cerrar el alta"
                                onClick={cerrarConAviso}
                            >
                                <IonIcon slot="icon-only" icon={closeOutline} />
                            </IonButton>
                        </header>

                        <div className="panel-edicion__campos">
                            <label className="campo">
                                <span className="campo__etiqueta">Nombre<span aria-hidden="true"> *</span></span>
                                <IonInput
                                    value={form.nombre}
                                    maxlength={150}
                                    onIonInput={set('nombre')}
                                    className={nombreVacio ? 'ion-invalid ion-touched' : ''}
                                />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Apellido paterno</span>
                                <IonInput value={form.apellidoPaterno} maxlength={100} onIonInput={set('apellidoPaterno')} />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Apellido materno</span>
                                <IonInput value={form.apellidoMaterno} maxlength={100} onIonInput={set('apellidoMaterno')} />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Correo<span aria-hidden="true"> *</span></span>
                                <IonInput
                                    type="email"
                                    inputmode="email"
                                    autocapitalize="off"
                                    value={form.email}
                                    maxlength={254}
                                    onIonInput={set('email')}
                                    className={emailVacio ? 'ion-invalid ion-touched' : ''}
                                />
                            </label>

                            <label className="campo">
                                <span className="campo__etiqueta">Contraseña (mín. 8 caracteres)<span aria-hidden="true"> *</span></span>
                                <div className="campo__fila">
                                    <IonInput
                                        type={verPassword ? 'text' : 'password'}
                                        autocomplete="new-password"
                                        value={form.password}
                                        maxlength={128}
                                        onIonInput={set('password')}
                                        className={passwordVacia || passwordCorta ? 'ion-invalid ion-touched' : ''}
                                    />
                                    {/* Botón nativo y no IonButton, mismo motivo que
                                        LoginPage.jsx: IonButton mete su propia caja
                                        de 44px y desalinea el campo. */}
                                    <button
                                        type="button"
                                        className="campo__boton-icono"
                                        onClick={() => setVerPassword((v) => !v)}
                                        aria-label={verPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                    >
                                        <IonIcon icon={verPassword ? eyeOffOutline : eyeOutline} aria-hidden="true" />
                                    </button>
                                </div>
                                {/* Generar y copiar, uno al lado del otro: pedido
                                    explícito — "que el sistema genere
                                    automáticamente una contraseña segura y poder
                                    copiarla... con un botón". Generar además
                                    DESTAPA el campo (ver `generarPassword`): no
                                    tendría sentido generar algo que se queda oculto
                                    detrás de puntos. */}
                                <div className="campo__acciones-secundarias">
                                    <button type="button" className="campo__enlace" onClick={generarPassword}>
                                        <IonIcon icon={refreshOutline} aria-hidden="true" />
                                        Generar segura
                                    </button>
                                    <button
                                        type="button"
                                        className="campo__enlace"
                                        onClick={copiarPassword}
                                        disabled={!form.password}
                                    >
                                        <IonIcon icon={copyOutline} aria-hidden="true" />
                                        Copiar
                                    </button>
                                </div>
                            </label>

                            <label className="campo campo--select">
                                <span className="campo__etiqueta">Rol</span>
                                <IonSelect
                                    value={form.rol}
                                    placeholder="Agricultor (por defecto)"
                                    interface="action-sheet"
                                    cancelText="Cancelar"
                                    onIonChange={set('rol')}
                                >
                                    {opciones.map((r) => (
                                        <IonSelectOption key={r} value={r}>{r}</IonSelectOption>
                                    ))}
                                </IonSelect>
                            </label>
                        </div>

                        {(passwordCorta || error) && (
                            <p className="panel-edicion__error" role="alert">
                                <IonIcon icon={alertCircle} aria-hidden="true" />
                                {passwordCorta ? 'La contraseña necesita al menos 8 caracteres.' : error}
                            </p>
                        )}

                        <div className="panel-edicion__pie">
                            <IonNote className="panel-edicion__nota">
                                Los campos con <span aria-hidden="true">*</span> son obligatorios.
                            </IonNote>
                            <div className="panel-edicion__acciones">
                                <IonButton fill="clear" size="small" onClick={cerrarConAviso}>Cancelar</IonButton>
                                <IonButton size="small" disabled={!puedeGuardar || guardando} onClick={guardar}>
                                    <IonIcon slot="start" icon={personAddOutline} />
                                    Dar de alta
                                </IonButton>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
});

NuevoUsuarioPanel.displayName = 'NuevoUsuarioPanel';

export default NuevoUsuarioPanel;
