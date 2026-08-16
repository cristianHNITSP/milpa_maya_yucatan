import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    IonAvatar,
    IonInput,
    IonList,
    IonListHeader,
    IonItem,
    IonLabel,
    IonButton,
    IonButtons,
    IonIcon,
    IonNote,
    IonChip,
    IonBadge,
    IonSkeletonText,
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonSelect,
    IonSelectOption,
    useIonAlert,
    useIonToast,
    useIonActionSheet,
} from '@ionic/react';
import {
    cameraOutline,
    saveOutline,
    trashOutline,
    imagesOutline,
    closeOutline,
    checkmarkCircle,
    lockClosedOutline,
    phonePortraitOutline,
    logOutOutline,
    leafOutline,
    documentTextOutline,
    createOutline,
} from 'ionicons/icons';

import AppLayout from '../components/AppLayout';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import AvatarImg from '../components/ui/AvatarImg';
import LqBtn from '../components/ui/LqBtn';
import { SkeletonList } from '../components/LoadingSkeletons';
import { useSimulatedLoad } from '../hooks/useSimulatedLoad';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import { validar, requerido, correoValido, telefonoValido, longitudMin, hayCambios } from '../utils/validacion';
import { USUARIO, ROLES, RESUMEN_CUENTA, SESIONES } from './data/perfil.data';
import './ProfilePage.css';

// Municipios de ejemplo. Cuando exista el endpoint de GIS, esta lista sale de
// /api/gis (la forma del objeto no cambia: { clave, nombre }).
const MUNICIPIOS = ['Motul', 'Mérida', 'Tizimín', 'Valladolid', 'Ticul', 'Umán'];

// Reglas del formulario. Solo dan forma: el backend recomputa y valida.
const REGLAS = {
    usuario: (v) => requerido(v, 'El usuario') ?? longitudMin(v, 3, 'El usuario'),
    nombres: (v) => requerido(v, 'El nombre'),
    apellidoPaterno: (v) => requerido(v, 'El apellido paterno'),
    correo: (v) => requerido(v, 'El correo') ?? correoValido(v),
    telefono: (v) => telefonoValido(v),
};

const CAMPOS_FORM = [
    'usuario', 'nombres', 'apellidoPaterno', 'apellidoMaterno',
    'correo', 'telefono', 'organizacion', 'municipio',
];

const soloForm = (u) => Object.fromEntries(CAMPOS_FORM.map((k) => [k, u[k] ?? '']));

/* ── Modal de cambio de contraseña ──────────────────────────────────────────
   En móvil es un bottom-sheet nativo (breakpoints de IonModal); en escritorio,
   un modal centrado. No se implementa un sheet propio (§8). */
const CambiarPasswordModal = ({ isOpen, onDidDismiss, esMobile }) => {
    const [form, setForm] = useState({ actual: '', nueva: '', confirma: '' });
    const [tocado, setTocado] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [presentToast] = useIonToast();

    const errores = {
        actual: requerido(form.actual, 'La contraseña actual'),
        nueva: requerido(form.nueva, 'La nueva contraseña') ?? longitudMin(form.nueva, 8, 'La nueva contraseña'),
        confirma:
            form.confirma && form.confirma !== form.nueva
                ? 'Las contraseñas no coinciden.'
                : requerido(form.confirma, 'La confirmación'),
    };
    const valido = !Object.values(errores).some(Boolean);

    const cerrar = () => {
        setForm({ actual: '', nueva: '', confirma: '' });
        setTocado(false);
        onDidDismiss();
    };

    const enviar = async () => {
        setTocado(true);
        if (!valido) return;
        setGuardando(true);
        // TODO: POST /api/auth/password (cookies HttpOnly + X-CSRF-TOKEN).
        await new Promise((r) => setTimeout(r, 900));
        setGuardando(false);
        presentToast({
            message: 'Contraseña actualizada.',
            duration: 2400,
            position: 'bottom',
            color: 'success',
        });
        cerrar();
    };

    const campo = (clave, label, autocomplete) => (
        <IonItem>
            <IonInput
                type="password"
                label={label}
                labelPlacement="floating"
                autocomplete={autocomplete}
                value={form[clave]}
                className={tocado && errores[clave] ? 'ion-invalid ion-touched' : ''}
                errorText={tocado ? errores[clave] ?? undefined : undefined}
                onIonInput={(e) => setForm((f) => ({ ...f, [clave]: e.detail.value }))}
            />
        </IonItem>
    );

    return (
        <IonModal
            isOpen={isOpen}
            onDidDismiss={cerrar}
            breakpoints={esMobile ? [0, 0.75, 0.95] : undefined}
            initialBreakpoint={esMobile ? 0.75 : undefined}
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Cambiar contraseña</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={cerrar} aria-label="Cerrar">
                            <IonIcon slot="icon-only" icon={closeOutline} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
            </IonHeader>
            <IonContent>
                <div className="lq-stagger">
                    <IonList inset>
                        {campo('actual', 'Contraseña actual', 'current-password')}
                        {campo('nueva', 'Nueva contraseña', 'new-password')}
                        {campo('confirma', 'Confirmar nueva contraseña', 'new-password')}
                    </IonList>
                    <div className="ion-padding">
                        <IonNote className="perfil-nota">
                            Usa al menos 8 caracteres. Al cambiarla se cierran las demás sesiones activas.
                        </IonNote>
                        <LqBtn
                            expand="block"
                            className="ion-margin-top"
                            icon={lockClosedOutline}
                            label="Actualizar contraseña"
                            loading={guardando}
                            onClick={enviar}
                        />
                    </div>
                </div>
            </IonContent>
        </IonModal>
    );
};

const ProfilePage = () => {
    const [cargando, handleRefresh] = useSimulatedLoad();
    const { esInvitado } = useAuth();
    const { isMobile } = useBreakpoint();
    const [presentAlert] = useIonAlert();
    const [presentToast] = useIonToast();
    const [presentActionSheet] = useIonActionSheet();
    const confirmLogout = useLogoutConfirm();

    // `original` es lo último confirmado por el servidor; `form` lo que edita
    // el usuario. La diferencia entre ambos es lo que hace al formulario sucio.
    const [original, setOriginal] = useState(() => soloForm(USUARIO));
    const [form, setForm] = useState(() => soloForm(USUARIO));
    const [tocados, setTocados] = useState({});
    const [guardando, setGuardando] = useState(false);
    const [foto, setFoto] = useState(null);
    const [passwordAbierto, setPasswordAbierto] = useState(false);
    const [sesiones, setSesiones] = useState(SESIONES);
    const inputFoto = useRef(null);

    const errores = useMemo(() => validar(form, REGLAS), [form]);
    const sucio = useMemo(() => hayCambios(form, original), [form, original]);
    const valido = Object.keys(errores).length === 0;
    const rol = ROLES[USUARIO.rol] ?? ROLES.productor;

    const set = (clave) => (e) => setForm((f) => ({ ...f, [clave]: e.detail.value ?? '' }));
    const marcarTocado = (clave) => () => setTocados((t) => ({ ...t, [clave]: true }));

    // Aviso del navegador al recargar/cerrar con cambios sin guardar. En la
    // navegación interna el aviso lo damos nosotros (botón Descartar).
    useEffect(() => {
        if (!sucio) return undefined;
        const onBeforeUnload = (e) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [sucio]);

    const guardar = useCallback(async () => {
        // Al intentar guardar, todos los campos pasan a "tocados" para que los
        // errores dejen de estar escondidos.
        setTocados(Object.fromEntries(CAMPOS_FORM.map((k) => [k, true])));
        if (!valido) {
            presentToast({
                message: 'Revisa los campos marcados antes de guardar.',
                duration: 2600,
                position: 'bottom',
                color: 'danger',
            });
            return;
        }
        setGuardando(true);
        // TODO: PUT /api/auth/perfil (cookies HttpOnly + X-CSRF-TOKEN).
        await new Promise((r) => setTimeout(r, 900));
        setOriginal(form);
        setGuardando(false);
        presentToast({
            message: 'Perfil actualizado.',
            duration: 2400,
            position: 'bottom',
            color: 'success',
        });
    }, [valido, form, presentToast]);

    const descartar = () =>
        presentAlert({
            header: 'Descartar cambios',
            message: 'Se perderán las modificaciones que no has guardado.',
            buttons: [
                { text: 'Seguir editando', role: 'cancel' },
                {
                    text: 'Descartar',
                    role: 'destructive',
                    handler: () => {
                        setForm(original);
                        setTocados({});
                    },
                },
            ],
        });

    const abrirOpcionesFoto = () =>
        presentActionSheet({
            header: 'Foto de perfil',
            buttons: [
                {
                    text: 'Elegir de la galería',
                    icon: imagesOutline,
                    handler: () => inputFoto.current?.click(),
                },
                ...(foto
                    ? [{ text: 'Quitar foto', icon: trashOutline, role: 'destructive', handler: () => setFoto(null) }]
                    : []),
                { text: 'Cancelar', role: 'cancel' },
            ],
        });

    const onArchivo = (e) => {
        const archivo = e.target.files?.[0];
        if (!archivo) return;
        if (!archivo.type.startsWith('image/')) {
            presentToast({ message: 'Elige un archivo de imagen.', duration: 2400, color: 'danger' });
            return;
        }
        if (archivo.size > 4 * 1024 * 1024) {
            presentToast({ message: 'La imagen no debe pasar de 4 MB.', duration: 2600, color: 'danger' });
            return;
        }
        const lector = new FileReader();
        lector.onload = () => setFoto(lector.result);
        lector.readAsDataURL(archivo);
        // Permite volver a elegir el MISMO archivo (si no, no dispara change).
        e.target.value = '';
    };

    const cerrarSesionRemota = (ses) =>
        presentAlert({
            header: 'Cerrar sesión',
            message: `Se cerrará la sesión de ${ses.dispositivo}.`,
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Cerrar',
                    role: 'destructive',
                    handler: () => {
                        setSesiones((s) => s.filter((x) => x.id !== ses.id));
                        presentToast({ message: 'Sesión cerrada.', duration: 2000, color: 'success' });
                    },
                },
            ],
        });

    // Campo de texto del formulario, con su error solo cuando ya fue tocado.
    const campo = (clave, label, props = {}) => (
        <IonItem>
            <IonInput
                label={label}
                labelPlacement="floating"
                value={form[clave]}
                className={tocados[clave] && errores[clave] ? 'ion-invalid ion-touched' : ''}
                errorText={tocados[clave] ? errores[clave] ?? undefined : undefined}
                onIonInput={set(clave)}
                onIonBlur={marcarTocado(clave)}
                {...props}
            />
        </IonItem>
    );

    // Sin cuenta no hay perfil que mostrar. Se pinta el bloqueo dentro de la
    // pantalla (no una redirección) para que el invitado vea que la sección
    // existe — ver components/ui/RequiereCuenta.
    if (esInvitado) {
        return (
            <AppLayout title="Mi perfil" search={false}>
                <RequiereCuenta
                    titulo="Entraste sin cuenta"
                    mensaje="Tu perfil guarda tus datos, tu municipio y tus parcelas. Entra con tu cuenta para verlo."
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout title="Mi perfil" onRefresh={handleRefresh} search={false} loading={cargando}>
            {/* Input real de archivo, oculto: lo dispara el action sheet.
                Funciona igual en web y en la WebView de Capacitor. */}
            <input
                ref={inputFoto}
                type="file"
                accept="image/*"
                hidden
                onChange={onArchivo}
                aria-hidden="true"
                tabIndex={-1}
            />

            {/* ── Cabecera de identidad ───────────────────────────────────── */}
            <section className="perfil-head lq-enter">
                <div className="perfil-head__avatar">
                    <IonAvatar className="perfil-avatar">
                        <AvatarImg
                            alt={`Foto de ${form.nombres}`}
                            src={foto ?? 'https://ionicframework.com/docs/img/demos/avatar.svg'}
                            cargando={cargando}
                        />
                    </IonAvatar>
                    <IonButton
                        className="perfil-avatar__btn"
                        size="small"
                        shape="round"
                        onClick={abrirOpcionesFoto}
                        disabled={cargando}
                        aria-label="Cambiar foto de perfil"
                    >
                        <IonIcon slot="icon-only" icon={cameraOutline} />
                    </IonButton>
                </div>

                {cargando ? (
                    <IonSkeletonText animated style={{ width: '45%', height: 22, margin: '0.5rem auto' }} />
                ) : (
                    <h2 className="perfil-head__nombre">
                        {form.nombres} {form.apellidoPaterno} {form.apellidoMaterno}
                    </h2>
                )}

                <div className="meta-tags perfil-head__meta">
                    <IonChip className={`chip-tint chip-tint--${rol.tono}`}>{rol.label}</IonChip>
                    {USUARIO.verificado && (
                        <IonChip className="chip-tint chip-tint--success">
                            <IonIcon icon={checkmarkCircle} aria-hidden="true" />
                            <IonLabel>Verificado</IonLabel>
                        </IonChip>
                    )}
                    <span className="id-tag">
                        <span className="id-tag__lbl">Usuario</span>
                        <span className="id-tag__val">{USUARIO.id}</span>
                    </span>
                </div>
            </section>

            {/* ── Resumen de la cuenta (dimensionamiento, no telemetría) ──── */}
            <div className="perfil-resumen lq-stagger">
                {RESUMEN_CUENTA.map(({ clave, label, valor, tono }) => (
                    <div key={clave} className="perfil-kpi card-mate">
                        <span className={`ident-ic ident-ic--${tono}`}>
                            <IonIcon icon={clave === 'parcelas' ? leafOutline : documentTextOutline} />
                        </span>
                        {cargando ? (
                            <IonSkeletonText animated style={{ width: 32, height: 22 }} />
                        ) : (
                            <strong className="perfil-kpi__valor mono">{valor}</strong>
                        )}
                        <span className="perfil-kpi__label">{label}</span>
                    </div>
                ))}
            </div>

            {/* ── Datos personales ────────────────────────────────────────── */}
            {cargando ? (
                <SkeletonList title="Datos personales" rows={4} />
            ) : (
                <IonList inset className="lq-enter">
                    <IonListHeader>
                        <IonLabel>Datos personales</IonLabel>
                    </IonListHeader>
                    {campo('usuario', 'Usuario', { autocomplete: 'username', autocapitalize: 'off' })}
                    {campo('nombres', 'Nombres', { autocapitalize: 'words' })}
                    {campo('apellidoPaterno', 'Apellido paterno', { autocapitalize: 'words' })}
                    {campo('apellidoMaterno', 'Apellido materno', { autocapitalize: 'words' })}
                </IonList>
            )}

            {/* ── Contacto ────────────────────────────────────────────────── */}
            {cargando ? (
                <SkeletonList title="Contacto" rows={4} />
            ) : (
                <IonList inset className="lq-enter">
                    <IonListHeader>
                        <IonLabel>Contacto</IonLabel>
                    </IonListHeader>
                    {campo('correo', 'Correo electrónico', {
                        type: 'email',
                        inputmode: 'email',
                        autocomplete: 'email',
                        autocapitalize: 'off',
                    })}
                    {campo('telefono', 'Teléfono', {
                        type: 'tel',
                        inputmode: 'tel',
                        autocomplete: 'tel',
                        placeholder: '999 123 4567',
                    })}
                    {campo('organizacion', 'Organización', { placeholder: 'Opcional' })}
                    <IonItem lines="none">
                        <IonSelect
                            label="Municipio"
                            labelPlacement="floating"
                            value={form.municipio}
                            interface={isMobile ? 'action-sheet' : 'popover'}
                            onIonChange={set('municipio')}
                        >
                            {MUNICIPIOS.map((m) => (
                                <IonSelectOption key={m} value={m}>
                                    {m}
                                </IonSelectOption>
                            ))}
                        </IonSelect>
                    </IonItem>
                </IonList>
            )}

            {/* ── Seguridad y sesiones ────────────────────────────────────── */}
            {cargando ? (
                <SkeletonList title="Seguridad" rows={3} />
            ) : (
                <IonList inset className="lq-enter">
                    <IonListHeader>
                        <IonLabel>Seguridad</IonLabel>
                        <IonBadge color="medium">{sesiones.length}</IonBadge>
                    </IonListHeader>

                    <IonItem button detail onClick={() => setPasswordAbierto(true)}>
                        <IonIcon slot="start" icon={lockClosedOutline} color="medium" aria-hidden="true" />
                        <IonLabel>Cambiar contraseña</IonLabel>
                    </IonItem>

                    {sesiones.map((ses) => (
                        <IonItem key={ses.id}>
                            <IonIcon slot="start" icon={phonePortraitOutline} color="medium" aria-hidden="true" />
                            <IonLabel>
                                <h3>{ses.dispositivo}</h3>
                                <div className="chain">
                                    <span className="chain__seg">{ses.ubicacion}</span>
                                    <span className="chain__seg">{ses.ultimoAcceso}</span>
                                    {ses.actual && <span className="chain__tag">Esta sesión</span>}
                                </div>
                            </IonLabel>
                            {!ses.actual && (
                                <IonButton
                                    slot="end"
                                    fill="clear"
                                    color="danger"
                                    size="small"
                                    onClick={() => cerrarSesionRemota(ses)}
                                    aria-label={`Cerrar la sesión de ${ses.dispositivo}`}
                                >
                                    <IonIcon slot="icon-only" icon={closeOutline} />
                                </IonButton>
                            )}
                        </IonItem>
                    ))}

                    <IonItem button detail={false} lines="none" onClick={() => confirmLogout()}>
                        <IonIcon slot="start" icon={logOutOutline} color="danger" aria-hidden="true" />
                        <IonLabel color="danger">Salir de este dispositivo</IonLabel>
                    </IonItem>
                </IonList>
            )}

            <div className="ion-padding perfil-legal">
                <IonNote className="perfil-nota">
                    Tus datos se usan únicamente para gestionar tu cuenta dentro de la plataforma
                    SIMDES y no se comparten con terceros.
                </IonNote>
            </div>

            {/* ── Barra de guardado ───────────────────────────────────────────
                Solo aparece cuando hay cambios. Se ancla abajo con safe area
                para no quedar bajo la barra de gestos ni la tab bar. */}
            {sucio && !cargando && (
                <div className="perfil-guardar lq-sheet">
                    <div className="perfil-guardar__info">
                        <IonIcon icon={createOutline} aria-hidden="true" />
                        <span>Tienes cambios sin guardar</span>
                    </div>
                    <div className="perfil-guardar__acciones">
                        <IonButton fill="clear" size="small" onClick={descartar} disabled={guardando}>
                            Descartar
                        </IonButton>
                        <LqBtn
                            size="small"
                            icon={saveOutline}
                            label="Guardar"
                            loading={guardando}
                            onClick={guardar}
                        />
                    </div>
                </div>
            )}

            <CambiarPasswordModal
                isOpen={passwordAbierto}
                onDidDismiss={() => setPasswordAbierto(false)}
                esMobile={isMobile}
            />
        </AppLayout>
    );
};

export default ProfilePage;
