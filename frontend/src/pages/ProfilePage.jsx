import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { presentarAviso, avisoOk, avisoError, AVISO_DESCARTABLE } from '../utils/avisos';
import Paginador from '../components/Paginador';
import { usePaginaLocal } from '../utils/paginarLocal';
import {
    IonAvatar,
    IonInput,
    IonList,
    IonListHeader,
    IonItem,
    IonLabel,
    IonButton,
    IonSpinner,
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
    useIonAlert,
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
    chevronDownOutline,
    locateOutline,
    eyeOutline,
    eyeOffOutline,
} from 'ionicons/icons';

import AppLayout from '../components/AppLayout';
import MunicipioPickerModal from '../components/MunicipioPickerModal';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import AvatarImg from '../components/ui/AvatarImg';
import LqBtn from '../components/ui/LqBtn';
import { SkeletonList } from '../components/LoadingSkeletons';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { useLogoutConfirm } from '../utils/useLogoutConfirm';
import { validar, requerido, correoValido, telefonoValido, longitudMin, longitudMax, hayCambios } from '../utils/validacion';

// Mismo tope que el backend (PASSWORD_MAX en auth/schemas.py).
const PASSWORD_MAX = 128;
import { apiFetch } from '../utils/apiCliente';
import { municipios as obtenerMunicipios } from '../utils/buscarLugar';
import {
    ubicarYGuardarMunicipio, mensajeDeUbicacion, recordarPuntoParaElMapa,
} from '../utils/ubicarUsuario';
import { ESTADO as ESTADO_UBIC } from '../utils/permisoUbicacion';
import { ROLES, TONO_RESUMEN } from './data/perfil.data';
import './ProfilePage.css';
import { useHistory } from 'react-router-dom';

// Topes de longitud — mismos que PerfilUpdateSchema (auth/schemas.py),
// espejo de las columnas reales de `Usuario` (auth/models.py). Sin esto el
// error solo llegaba al guardar, con el mensaje crudo del servidor.
const USUARIO_MAX = 150;
const NOMBRE_MAX = 150;
const APELLIDO_MAX = 100;
const EMAIL_MAX = 254;

// Reglas del formulario. Solo dan forma: el backend recomputa y valida.
// `nombres`/`apellidoPaterno`/`apellidoMaterno` NO llevan regla — son de
// SOLO LECTURA en este formulario (ver los `campo(..., { readonly: true })`
// más abajo y PerfilUpdateSchema en el backend, que ya ni los acepta), así
// que no hay nada que validar ahí.
const REGLAS = {
    usuario: (v) => requerido(v, 'El usuario') ?? longitudMin(v, 3, 'El usuario') ?? longitudMax(v, USUARIO_MAX, 'El usuario'),
    correo: (v) => requerido(v, 'El correo') ?? correoValido(v) ?? longitudMax(v, EMAIL_MAX, 'El correo'),
    telefono: (v) => telefonoValido(v),
};

const CAMPOS_FORM = [
    'usuario', 'nombres', 'apellidoPaterno', 'apellidoMaterno',
    'correo', 'telefono', 'organizacion', 'municipio',
];

// Placeholder con las 3 claves reales (mismo orden que GET
// /api/auth/me/resumen) — sin esto `resumen` arrancaba `[]` y el `.map()`
// de la tarjeta de resumen no tenía nada sobre qué pintar el skeleton
// mientras `cargandoResumen` era `true`: la tarjeta pasaba directo de
// "nada" a "0", sin que el esqueleto llegara a mostrarse ni un frame.
const RESUMEN_INICIAL = [
    { clave: 'parcelas', label: 'Parcelas', valor: 0 },
    { clave: 'propuestas', label: 'Propuestas', valor: 0 },
    { clave: 'borradores', label: 'Borradores', valor: 0 },
];

const soloForm = (u) => Object.fromEntries(CAMPOS_FORM.map((k) => [k, u[k] ?? '']));

// El backend (GET /api/auth/me) manda snake_case y nombres de campo propios
// (username/nombre/email, no usuario/nombres/correo) — este es el único
// sitio que traduce entre las dos formas, para no tocar `CAMPOS_FORM`/
// `REGLAS`/el resto del formulario, que ya estaban terminados.
// "Ahora" / "Hace 2 días" — mismo texto que ya mostraba el mock, ahora
// calculado de una fecha real (GET /api/auth/sessions da un ISO).
const FORMATO_RELATIVO = new Intl.RelativeTimeFormat('es-MX', { numeric: 'auto' });
const relativo = (iso) => {
    const ms = new Date(iso).getTime() - Date.now();
    const min = Math.round(ms / 60000);
    if (Math.abs(min) < 1) return 'Ahora';
    if (Math.abs(min) < 60) return FORMATO_RELATIVO.format(min, 'minute');
    const horas = Math.round(min / 60);
    if (Math.abs(horas) < 24) return FORMATO_RELATIVO.format(horas, 'hour');
    const dias = Math.round(horas / 24);
    if (Math.abs(dias) < 30) return FORMATO_RELATIVO.format(dias, 'day');
    return FORMATO_RELATIVO.format(Math.round(dias / 30), 'month');
};

const usuarioAForm = (u) => soloForm({
    usuario: u.username,
    nombres: u.nombre,
    apellidoPaterno: u.apellido_paterno,
    apellidoMaterno: u.apellido_materno,
    correo: u.email,
    telefono: u.telefono,
    organizacion: u.organizacion,
    municipio: u.municipio,
});

// Camino inverso — lo que manda `guardar()` a PATCH /api/auth/me. Solo los
// campos que de verdad cambiaron respecto a `original` (mismo criterio que
// ya usa `sucio`/`hayCambios`, aquí campo por campo): mandar el formulario
// entero cada vez pisaría con `null` un campo que otra pantalla (o el
// backend) hubiera puesto, sin que el usuario tocara nada de eso aquí.
const formAPerfil = (form, original) => {
    // Sin `nombres`/`apellidoPaterno`/`apellidoMaterno` a propósito — son de
    // solo lectura (ver REGLAS más arriba); ni el backend los acepta ya en
    // PerfilUpdateSchema, así que da igual si `form` difiere de `original`
    // en esas claves, nunca se manda.
    const mapa = {
        usuario: 'username',
        correo: 'email',
        telefono: 'telefono',
        organizacion: 'organizacion',
        municipio: 'municipio',
    };
    const payload = {};
    for (const [campoForm, campoApi] of Object.entries(mapa)) {
        if (form[campoForm] !== original[campoForm]) payload[campoApi] = form[campoForm];
    }
    return payload;
};

/* ── Modal de cambio de contraseña ──────────────────────────────────────────
   En móvil es un bottom-sheet nativo (breakpoints de IonModal); en escritorio,
   un modal centrado. No se implementa un sheet propio (§8). */
const CambiarPasswordModal = ({ isOpen, onDidDismiss, esMobile }) => {
    const [form, setForm] = useState({ actual: '', nueva: '', confirma: '' });
    const [tocado, setTocado] = useState(false);
    const [guardando, setGuardando] = useState(false);
    const [error, setError] = useState(null);
    // Los tres campos ocultos y sin forma de comprobar lo que se tecleó —
    // reportado tal cual. Un solo interruptor para los tres, no uno por
    // campo: mismo criterio que ya usa RegistroPage.jsx para su par
    // contraseña/repite — dos ojos independientes invitan a dejar uno
    // visible y otro no, justo cuando se cuelan las erratas que este juego
    // de campos existe para atrapar.
    const [verPassword, setVerPassword] = useState(false);
    const presentToast = presentarAviso; // Sileo, ver utils/avisos.js

    const errores = {
        actual: requerido(form.actual, 'La contraseña actual'),
        nueva: requerido(form.nueva, 'La nueva contraseña')
            ?? longitudMin(form.nueva, 8, 'La nueva contraseña')
            ?? longitudMax(form.nueva, PASSWORD_MAX, 'La nueva contraseña')
            // Mismo aviso que el backend (auth/routes.py::cambiar_password
            // compara contra el hash real) — esta comparación en texto
            // plano es solo la vista previa; la que de verdad decide es la
            // del servidor, que si acá se dejó pasar algo, lo rechaza igual.
            ?? (form.actual && form.nueva === form.actual
                ? 'La nueva contraseña debe ser diferente de la actual.'
                : null),
        confirma:
            form.confirma && form.confirma !== form.nueva
                ? 'Las contraseñas no coinciden.'
                : requerido(form.confirma, 'La confirmación'),
    };
    const valido = !Object.values(errores).some(Boolean);

    const cerrar = () => {
        setForm({ actual: '', nueva: '', confirma: '' });
        setTocado(false);
        setError(null);
        onDidDismiss();
    };

    const enviar = async () => {
        setTocado(true);
        setError(null);
        if (!valido) return;
        setGuardando(true);
        try {
            await apiFetch('/api/auth/password', {
                method: 'POST',
                body: JSON.stringify({ actual: form.actual, nueva: form.nueva }),
            });
            presentToast({
                message: 'Contraseña actualizada. Tus demás sesiones se cerraron.',
                duration: 2800,
                position: 'top',
                color: 'success',
                ...AVISO_DESCARTABLE,
            });
            cerrar();
        } catch (err) {
            // 401 (actual incorrecta) y 400 (misma contraseña) traen un
            // mensaje del backend ya listo para mostrar tal cual — ninguno
            // de los dos filtra nada sensible, son reglas de formato/
            // identidad que el usuario ya ve en el propio formulario.
            setError(err.data?.error || 'No se pudo cambiar la contraseña. Intenta de nuevo.');
        } finally {
            setGuardando(false);
        }
    };

    // `conOjo` solo en el PRIMER campo del grupo: el botón alterna los tres
    // a la vez (mismo `verPassword`), así que repetirlo en cada fila no
    // sumaría nada más que ruido — ver el comentario junto a `verPassword`.
    const campo = (clave, label, autocomplete, conOjo = false) => (
        <IonItem>
            <IonInput
                type={verPassword ? 'text' : 'password'}
                label={label}
                labelPlacement="floating"
                autocomplete={autocomplete}
                maxlength={PASSWORD_MAX}
                value={form[clave]}
                className={tocado && errores[clave] ? 'ion-invalid ion-touched' : ''}
                errorText={tocado ? errores[clave] ?? undefined : undefined}
                onIonInput={(e) => setForm((f) => ({ ...f, [clave]: e.detail.value }))}
            />
            {conOjo && (
                <IonButton
                    slot="end"
                    fill="clear"
                    size="small"
                    onClick={() => setVerPassword((v) => !v)}
                    aria-label={verPassword ? 'Ocultar las contraseñas' : 'Mostrar las contraseñas'}
                >
                    <IonIcon slot="icon-only" icon={verPassword ? eyeOffOutline : eyeOutline} />
                </IonButton>
            )}
        </IonItem>
    );

    return (
        <IonModal
            isOpen={isOpen}
            onDidDismiss={cerrar}
            /* `expandToScroll={false}` — sin esto la hoja se arrastra DESDE EL
                CONTENIDO y baja de golpe a media lectura. No es un ajuste de
                gusto, es una condición del código de Ionic: en
                `modal/gestures/sheet.js` la comprobación de "solo empieza el
                arrastre si el contenido está arriba del todo" vive dentro de
                `if (currentBreakpoint === 1)`. Con un tope de 0.95 esa rama
                nunca entra, así que el gesto arranca en cualquier sitio —a la
                vez que el contenido hace scroll— y salen los dos movimientos
                peleando.

                Con `expandToScroll` en falso, Ionic aplica esa misma
                comprobación en CUALQUIER breakpoint (misma función, unas líneas
                más arriba). El gesto de bajar la hoja sigue existiendo desde el
                asa y desde el contenido ya arrastrado hasta arriba, que es donde
                se espera. */
            expandToScroll={false}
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
                        {campo('actual', 'Contraseña actual', 'current-password', true)}
                        {campo('nueva', 'Nueva contraseña', 'new-password')}
                        {campo('confirma', 'Confirmar nueva contraseña', 'new-password')}
                    </IonList>
                    <div className="ion-padding">
                        {error && (
                            <p className="ion-no-margin ion-text-wrap" style={{ color: 'var(--ion-color-danger)', fontSize: '0.85rem', marginBottom: 8 }} role="alert">
                                {error}
                            </p>
                        )}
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
    const { esInvitado, perfil, actualizarPerfil } = useAuth();
    const { isMobile } = useBreakpoint();
    const [presentAlert] = useIonAlert();
    const presentToast = presentarAviso; // Sileo, ver utils/avisos.js
    const [presentActionSheet] = useIonActionSheet();
    const confirmLogout = useLogoutConfirm();

    // `original` es lo último confirmado por el servidor; `form` lo que edita
    // el usuario. La diferencia entre ambos es lo que hace al formulario sucio.
    // `perfil` (useAuth()) ya viene cargado desde que arrancó la app (el
    // mismo /api/auth/me que resuelve la sesión) — no hace falta otro fetch
    // ni un estado "cargando" propio para esto.
    const [original, setOriginal] = useState(() => usuarioAForm(perfil ?? {}));
    const [form, setForm] = useState(() => usuarioAForm(perfil ?? {}));
    // Ajustar estado mientras se renderiza (patrón documentado de React,
    // "Adjusting state when a prop changes") en vez de un efecto — evita el
    // roundtrip de un render de más y no cae en el lint
    // react-hooks/set-state-in-effect (no es una suscripción a algo
    // externo, es sincronizar con un valor que YA llegó por props/contexto).
    const [perfilSincronizado, setPerfilSincronizado] = useState(perfil);
    if (perfil && perfil !== perfilSincronizado) {
        setPerfilSincronizado(perfil);
        const desdeServidor = usuarioAForm(perfil);
        setOriginal(desdeServidor);
        setForm(desdeServidor);
    }
    const [tocados, setTocados] = useState({});
    const [guardando, setGuardando] = useState(false);
    const [foto, setFoto] = useState(null);
    const [passwordAbierto, setPasswordAbierto] = useState(false);


    // Municipios reales (GET /api/gis/municipios, vía utils/buscarLugar.js —
    // mismo catálogo que ya usa el buscador del mapa, una sola descarga
    // cacheada en memoria) — antes era una lista fija de 6 nombres a mano.
    const [listaMunicipios, setListaMunicipios] = useState([]);
    useEffect(() => { obtenerMunicipios().then(setListaMunicipios); }, []);
    const [municipioAbierto, setMunicipioAbierto] = useState(false);

    // Detectar el municipio desde la ubicación, sin salir de aquí.
    //
    // Escribe el nombre en el formulario en vez de guardarlo por su cuenta:
    // este campo se guarda con el resto del perfil, y que un botón guardara
    // solo lo suyo dejaría el formulario diciendo una cosa y la base otra.
    const [detectando, setDetectando] = useState(false);
    const detectarMunicipio = async () => {
        setDetectando(true);
        let r;
        try {
            r = await ubicarYGuardarMunicipio();
        } finally {
            setDetectando(false);
        }
        if (r.municipio) {
            setForm((f) => ({ ...f, municipio: r.municipio }));
            if (r.perfil) actualizarPerfil(r.perfil);
            if (r.punto) recordarPuntoParaElMapa(r.punto);
            avisoOk(`Estás en ${r.municipio}.`);
            return;
        }
        // Sin municipio hay dos motivos distintos, y llevan a sitios
        // distintos: o no se pudo leer la posición, o se leyó y cae fuera de
        // Yucatán. En los dos, la salida es la lista de arriba — y se dice,
        // que es lo que faltaba.
        const m = mensajeDeUbicacion(r);
        avisoError(
            r.estado === ESTADO_UBIC.CONCEDIDO
                ? 'Tu ubicación no cae en ningún municipio de Yucatán. Elígelo en la lista.'
                : `${m.texto} Mientras tanto puedes elegirlo en la lista.`,
            'No se pudo detectar tu municipio.',
            { texto: 'Elegirlo', onClick: () => setMunicipioAbierto(true) },
        );
    };

    // Resumen de la cuenta (GET /api/auth/me/resumen) y sesiones activas
    // (GET /api/auth/sessions) — cada uno con su propio `cargando`: son dos
    // peticiones independientes, así que un error en una no debe tapar la
    // otra con un skeleton eterno.
    const [resumen, setResumen] = useState(RESUMEN_INICIAL);
    const [cargandoResumen, setCargandoResumen] = useState(true);
    const [sesiones, setSesiones] = useState([]);
    // De diez en diez como el resto de la app. Se pagina aquí y no en el
    // servidor porque la insignia del encabezado cuenta TODAS las sesiones
    // abiertas, no las de la página.
    const paginaSesiones = usePaginaLocal(sesiones);
    const [cargandoSesiones, setCargandoSesiones] = useState(true);

    // Sin `setCargando...(true)` al principio a propósito: ya arrancan en
    // `true` (useState de arriba) para el primer montaje; quien pida un
    // refresco DESPUÉS de eso (`handleRefresh`, un manejador de evento, no
    // un efecto) es quien vuelve a poner `true` — así el cuerpo de estas
    // funciones nunca llama a setState de forma síncrona y alcanzable
    // directamente desde un efecto (lint react-hooks/set-state-in-effect).
    const cargarResumen = useCallback(() => apiFetch('/api/auth/me/resumen')
        .then(({ resumen: r }) => setResumen(r))
        .catch(() => setResumen([]))
        .finally(() => setCargandoResumen(false)), []);
    const cargarSesiones = useCallback(() => apiFetch('/api/auth/sessions')
        .then(({ sesiones: s }) => setSesiones(
            s.map((ses) => ({ ...ses, ultimoAcceso: relativo(ses.ultimo_acceso) })),
        ))
        .catch(() => setSesiones([]))
        .finally(() => setCargandoSesiones(false)), []);
    useEffect(() => {
        if (esInvitado) return;
        cargarResumen();
        cargarSesiones();
    }, [esInvitado, cargarResumen, cargarSesiones]);

    const cargando = cargandoResumen; // el skeleton de cabecera solo espera al perfil/resumen
    const handleRefresh = (event) => {
        setCargandoResumen(true);
        setCargandoSesiones(true);
        Promise.all([cargarResumen(), cargarSesiones()]).finally(() => event?.detail?.complete?.());
    };

    const inputFoto = useRef(null);

    const errores = useMemo(() => validar(form, REGLAS), [form]);
    const history = useHistory();
    const sucio = useMemo(() => hayCambios(form, original), [form, original]);
    const valido = Object.keys(errores).length === 0;
    const rol = perfil ? (ROLES[perfil.rol] ?? { label: perfil.rol, tono: 'medium' }) : null;
    // El rol no se le muestra a un agricultor en su propio perfil — es
    // información de interés para tecnico/admin, no para quien solo
    // gestiona sus propias parcelas (pedido explícito).
    const mostrarRol = perfil && perfil.rol !== 'agricultor';

    const set = (clave) => (e) => setForm((f) => ({ ...f, [clave]: e.detail.value ?? '' }));
    const marcarTocado = (clave) => () => setTocados((t) => ({ ...t, [clave]: true }));

    // ── Salir con cambios sin guardar ───────────────────────────────────────
    //
    // Dos caminos distintos, y solo uno se puede controlar:
    //
    //   · CERRAR O RECARGAR la pestaña: `beforeunload`. El diálogo lo dibuja el
    //     navegador y no hay forma de sustituirlo — ignora cualquier mensaje
    //     propio a propósito, para que una página no pueda inventarse un aviso
    //     del sistema. Se deja porque es lo único que hay ahí.
    //
    //   · NAVEGAR DENTRO de la app: `history.block`. Este sí es nuestro. Antes
    //     no existía: se podía irse a otra pestaña con el formulario a medias y
    //     los cambios se perdían sin decir nada. El botón "Descartar" avisaba,
    //     pero solo si te acordabas de pulsarlo.
    //
    // El diálogo que sale es el de la app: `getUserConfirmation` está puesto en
    // el router (App.jsx), así que este bloqueo no dibuja un `window.confirm`.
    useEffect(() => {
        if (!sucio) return undefined;
        const onBeforeUnload = (e) => {
            e.preventDefault();
            e.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        const soltarBloqueo = history.block(
            'Tienes cambios en tu perfil sin guardar. Si sales ahora se perderán.',
        );
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            soltarBloqueo();
        };
    }, [sucio, history]);

    // `passwordConfirm`: solo llega cuando username o correo cambiaron (ver
    // `intentarGuardar`, más abajo) — el backend la exige para esos dos
    // casos (auth/routes.py::actualizar_perfil): son la identidad con la
    // que se entra a la cuenta, datos sensibles que merecen confirmarse
    // aparte del resto del perfil.
    const guardar = useCallback(async (passwordConfirm) => {
        // Al intentar guardar, todos los campos pasan a "tocados" para que los
        // errores dejen de estar escondidos.
        setTocados(Object.fromEntries(CAMPOS_FORM.map((k) => [k, true])));
        if (!valido) {
            presentToast({
                message: 'Revisa los campos marcados antes de guardar.',
                duration: 2600,
                position: 'top',
                color: 'danger',
                ...AVISO_DESCARTABLE,
            });
            return;
        }
        setGuardando(true);
        try {
            const payload = formAPerfil(form, original);
            if (passwordConfirm) payload.password = passwordConfirm;
            const { user } = await apiFetch('/api/auth/me', {
                method: 'PATCH',
                body: JSON.stringify(payload),
            });
            actualizarPerfil(user);
            setOriginal(usuarioAForm(user));
            presentToast({
                message: 'Perfil actualizado.',
                duration: 2400,
                position: 'top',
                color: 'success',
                ...AVISO_DESCARTABLE,
            });
        } catch (err) {
            presentToast({
                message: err.status === 401
                    ? 'Contraseña incorrecta.'
                    : err.status === 409
                        ? (err.data?.error ?? 'Ese usuario o correo ya está en uso.')
                        : 'No se pudo guardar. Intenta de nuevo.',
                duration: 3000,
                position: 'top',
                color: 'danger',
                ...AVISO_DESCARTABLE,
            });
        } finally {
            setGuardando(false);
        }
    }, [valido, form, original, actualizarPerfil, presentToast]);

    // Cambiar el nombre de usuario O el correo pide confirmar la contraseña
    // ANTES de mandar el PATCH — mismo criterio que el backend (rechaza los
    // dos cambios sin ella, ver actualizar_perfil()). El resto del perfil
    // (teléfono, municipio, etc.) se guarda directo, sin este paso extra.
    const intentarGuardar = () => {
        const usernameCambio = form.usuario !== original.usuario;
        const correoCambio = form.correo !== original.correo;
        if (!usernameCambio && !correoCambio) {
            guardar();
            return;
        }
        presentAlert({
            header: 'Confirma tu contraseña',
            message: usernameCambio && correoCambio
                ? 'Cambiar tu usuario y tu correo requiere tu contraseña actual.'
                : usernameCambio
                    ? 'Cambiar tu nombre de usuario requiere tu contraseña actual.'
                    : 'Cambiar tu correo requiere tu contraseña actual.',
            inputs: [
                { name: 'password', type: 'password', placeholder: 'Contraseña actual' },
            ],
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                { text: 'Confirmar', handler: (data) => guardar(data.password) },
            ],
        });
    };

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
            presentToast({ message: 'Elige un archivo de imagen.', duration: 2400, position: 'top', color: 'danger', ...AVISO_DESCARTABLE });
            return;
        }
        if (archivo.size > 4 * 1024 * 1024) {
            presentToast({ message: 'La imagen no debe pasar de 4 MB.', duration: 2600, position: 'top', color: 'danger', ...AVISO_DESCARTABLE });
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
                    handler: async () => {
                        try {
                            await apiFetch(`/api/auth/sessions/${ses.id}`, { method: 'DELETE' });
                            setSesiones((s) => s.filter((x) => x.id !== ses.id));
                            avisoOk('Sesión cerrada.');
                        } catch {
                            presentToast({ message: 'No se pudo cerrar la sesión.', duration: 2400, position: 'top', color: 'danger', ...AVISO_DESCARTABLE });
                        }
                    },
                },
            ],
        });

    // "Cerrar todas las demás sesiones" — mismo endpoint bulk que ya usa
    // el cambio de contraseña por dentro (DELETE /api/auth/sessions, sin
    // id), expuesto aquí como botón explícito. La sesión ACTUAL nunca se
    // toca (la excluye el propio backend por `sid`), así que el filtro
    // local solo necesita quedarse con `ses.actual`.
    const cerrarOtrasSesiones = () =>
        presentAlert({
            header: 'Cerrar todas las demás sesiones',
            message: 'Se cerrará tu sesión en todos los demás dispositivos. Esta sesión (la que estás usando ahora) no se toca.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Cerrar todas',
                    role: 'destructive',
                    handler: async () => {
                        try {
                            await apiFetch('/api/auth/sessions', { method: 'DELETE' });
                            setSesiones((s) => s.filter((x) => x.actual));
                            avisoOk('Se cerraron las demás sesiones.');
                        } catch {
                            presentToast({ message: 'No se pudieron cerrar las demás sesiones.', duration: 2400, position: 'top', color: 'danger', ...AVISO_DESCARTABLE });
                        }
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


            {/* ── Dos columnas, con reparto EXPLÍCITO ─────────────────────────
                Qué va en cada una lo decide esta estructura, no el flujo
                automático: a la izquierda quién eres —la cabecera de identidad
                con el avatar, los indicadores y los datos personales—, a la
                derecha cómo se te contacta y cómo entras (contacto, contraseña
                y sesiones).

                La cabecera va DENTRO de la primera columna, no cruzándolas: la
                pantalla son dos columnas de arriba abajo, no una cabecera
                centrada con dos columnas colgando debajo.

                Con multicolumna el navegador reparte por altura y el corte cae
                donde le toca, así que un grupo puede acabar en la columna que no
                es. Aquí son dos columnas de verdad, cada una con su contenido
                puesto a mano. En móvil se apilan en el orden natural. */}
            <div className="perfil-cols col-completa">
            <div className="perfil-col">

            {/* ── Cabecera de identidad ───────────────────────────────────── */}
            <section className="perfil-head lq-enter">
                <div className="perfil-head__avatar">
                    <IonAvatar className="perfil-avatar">
                        <AvatarImg
                            alt={`Foto de ${form.nombres}`}
                            src={foto ?? perfil?.avatar_url ?? 'https://ionicframework.com/docs/img/demos/avatar.svg'}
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
                    {mostrarRol && rol && (
                        <IonChip className={`chip-tint chip-tint--${rol.tono}`}>{rol.label}</IonChip>
                    )}
                    {perfil?.email_verificado && (
                        <IonChip className="chip-tint chip-tint--success">
                            <IonIcon icon={checkmarkCircle} aria-hidden="true" />
                            <IonLabel>Verificado</IonLabel>
                        </IonChip>
                    )}
                    <span className="id-tag">
                        <span className="id-tag__lbl">Usuario</span>
                        <span className="id-tag__val">{perfil?.username}</span>
                    </span>
                </div>
            </section>

            {/* ── Resumen de la cuenta (dimensionamiento, no telemetría) ──── */}
            <div className="perfil-resumen lq-stagger">
                {resumen.map(({ clave, label, valor }) => (
                    <div key={clave} className="perfil-kpi card-mate">
                        <span className={`ident-ic ident-ic--${TONO_RESUMEN[clave] ?? 'medium'}`}>
                            <IonIcon icon={clave === 'parcelas' ? leafOutline : documentTextOutline} />
                        </span>
                        {cargandoResumen ? (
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
                    {campo('usuario', 'Usuario', { autocomplete: 'username', autocapitalize: 'off', maxlength: USUARIO_MAX })}
                    {/* ── Los tres campos que el backend NO deja tocar ────────
                        `PerfilUpdateSchema` (backend/app/auth/schemas.py) acepta
                        exactamente cinco: username, email, telefono,
                        organizacion y municipio. El nombre y los dos apellidos
                        no están, y marshmallow los rechaza como campos
                        desconocidos — o sea que aunque el formulario los
                        mandara, la petición entera fallaría con 400.

                        `disabled` y no `readonly`, que es lo que había. Un
                        `readonly` de Ionic SIGUE recibiendo el foco: se podía
                        pinchar, la etiqueta se ponía azul y salía el cursor
                        parpadeando dentro (reportado con captura). O sea, se
                        veía editable y luego no pasaba nada al escribir, que es
                        la peor combinación. `disabled` no recibe foco, no entra
                        en el recorrido del tabulador y se anuncia como
                        deshabilitado a un lector de pantalla. */}
                    {campo('nombres', 'Nombres', { disabled: true, maxlength: NOMBRE_MAX })}
                    {campo('apellidoPaterno', 'Apellido paterno', { disabled: true, maxlength: APELLIDO_MAX })}
                    {campo('apellidoMaterno', 'Apellido materno', { disabled: true, maxlength: APELLIDO_MAX })}
                </IonList>
            )}

            {!cargando && (
                /* Por qué esos tres están apagados. Sin decirlo, un campo gris
                   se lee como un fallo de la app, no como una decisión. */
                <IonNote className="perfil-nota-grupo">
                    Tu nombre y apellidos vienen de tu cuenta y no se cambian desde aquí.
                </IonNote>
            )}

            </div>

            <div className="perfil-col">

            {/* ── Contacto ────────────────────────────────────────────────── */}
            {/* El aviso de ubicación, ANTES del bloque de contacto: aquí es
                donde vive el campo de municipio, así que conceder la ubicación
                tiene un efecto inmediato y visible — se rellena el campo que
                tienes delante. Es el sitio donde el permiso se entiende sin
                explicaciones. */}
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
                        maxlength: EMAIL_MAX,
                    })}
                    {campo('telefono', 'Teléfono', {
                        type: 'tel',
                        inputmode: 'tel',
                        autocomplete: 'tel',
                        placeholder: '999 123 4567',
                        maxlength: 20,
                    })}
                    {campo('organizacion', 'Organización', { placeholder: 'Opcional', maxlength: 200 })}
                    {/* Buscador en vez de una lista plana de 106 municipios de
                        un tirón (MunicipioPickerModal.jsx) — mismo patrón de
                        hoja/bottom-sheet que el resto de pickers secundarios
                        del sistema de diseño (§8). El campo en sí es un
                        IonInput de solo lectura para conservar el look de
                        floating label del resto del formulario; el tap abre
                        el buscador real. */}
                    <IonItem
                        button
                        detail={false}
                        lines="none"
                        disabled={listaMunicipios.length === 0}
                        onClick={() => setMunicipioAbierto(true)}
                    >
                        <IonInput
                            label="Municipio"
                            labelPlacement="floating"
                            value={listaMunicipios.length === 0 ? 'Cargando…' : (form.municipio || 'Sin municipio')}
                            readonly
                        />
                        <IonIcon slot="end" icon={chevronDownOutline} color="medium" aria-hidden="true" />
                    </IonItem>
                    {/* ── Detectarlo, aquí ────────────────────────────────
                        La única forma de poner el municipio era buscarlo en
                        una lista de 106 y elegirlo a mano. Y el aviso que
                        ofrecía detectarlo desaparece en cuanto el permiso
                        está dado, así que quien lo concedía y se quedaba sin
                        señal se encontraba sin ninguna manera de volver a
                        intentarlo.

                        Este botón está SIEMPRE: es el campo del municipio,
                        y es donde se busca. */}
                    <IonItem lines="none">
                        <IonButton
                            size="small"
                            fill="clear"
                            disabled={detectando}
                            onClick={detectarMunicipio}
                        >
                            {detectando
                                ? <IonSpinner name="dots" />
                                : (
                                    <>
                                        <IonIcon slot="start" icon={locateOutline} />
                                        Detectarlo con mi ubicación
                                    </>
                                )}
                        </IonButton>
                    </IonItem>
                </IonList>
            )}

            <MunicipioPickerModal
                isOpen={municipioAbierto}
                onDidDismiss={() => setMunicipioAbierto(false)}
                municipios={listaMunicipios}
                value={form.municipio}
                onSeleccionar={(nombre) => setForm((f) => ({ ...f, municipio: nombre }))}
            />

            {/* ── Contraseña ──────────────────────────────────────────────────
                Grupo propio, y no dentro de "Seguridad" junto a las sesiones.
                Se reportó que ahí "de plano no va", y con razón: cambiar la
                contraseña es un dato de TU CUENTA —del mismo orden que el correo
                o el usuario de arriba—, mientras que la lista de sesiones es un
                registro de dónde estás conectado. Mezclarlos ponía una acción de
                credenciales en medio de un historial. */}
            {!cargando && (
                <IonList inset className="lq-enter">
                    <IonListHeader>
                        <IonLabel>Contraseña</IonLabel>
                    </IonListHeader>
                    <IonItem button detail lines="none" onClick={() => setPasswordAbierto(true)}>
                        <IonIcon slot="start" icon={lockClosedOutline} color="medium" aria-hidden="true" />
                        <IonLabel>Cambiar contraseña</IonLabel>
                    </IonItem>
                </IonList>
            )}

            {/* ── Sesiones activas ────────────────────────────────────────────
                Dónde está tu cuenta abierta ahora mismo.

                "Cerrar todas las demás" va ARRIBA, no al final. Es la acción en
                bloque de esta lista: puesta al final quedaba después de las
                sesiones Y después de "Salir de este dispositivo", así que había
                que leerse el grupo entero para descubrir que existía —y quedaba
                pegada a una acción que hace algo distinto—. Encabezando lo que
                afecta, se entiende de un vistazo sobre qué actúa. */}
            {cargandoSesiones ? (
                <SkeletonList title="Sesiones activas" rows={3} />
            ) : (
                <IonList inset className="lq-enter">
                    <IonListHeader>
                        <IonLabel>Sesiones activas</IonLabel>
                        {/* `chip-tint` y no el `color="medium"` de fábrica: es
                            el vocabulario de la app para contadores y
                            etiquetas (theme/info-patterns.css §chips
                            tintados), el mismo que ya llevan el rol del perfil
                            y el de la cabecera. El gris sólido de Ionic queda
                            fuera de ese sistema — se lee como un badge de
                            plantilla, no como una pieza de esta interfaz.

                            Tinte PRIMARIO y no neutro porque es un dato vivo:
                            cuántos sitios tienen tu cuenta abierta ahora
                            mismo. El contraste lo garantiza el par de tokens
                            (`--tint-primary` de fondo con `--tint-primary-fg`
                            de texto), que la paleta redefine en oscuro y en
                            alto contraste. */}
                        <IonBadge className="chip-tint chip-tint--primary">
                            {sesiones.length}
                        </IonBadge>
                    </IonListHeader>

                    {/* Solo tiene sentido si hay algo más que cerrar además de
                        esta misma sesión. */}
                    {sesiones.filter((s) => !s.actual).length > 0 && (
                        <IonItem button detail={false} onClick={cerrarOtrasSesiones}>
                            <IonIcon slot="start" icon={closeOutline} color="danger" aria-hidden="true" />
                            <IonLabel color="danger">Cerrar todas las demás sesiones</IonLabel>
                        </IonItem>
                    )}

                    {paginaSesiones.items.map((ses, i) => (
                        <IonItem key={ses.id} lines={i === paginaSesiones.items.length - 1 ? 'none' : 'full'}>
                            <IonIcon slot="start" icon={phonePortraitOutline} color="medium" aria-hidden="true" />
                            <IonLabel>
                                <h3>{ses.dispositivo}</h3>
                                <div className="chain">
                                    {/* Sin geolocalización de IP por ahora — ver
                                        auth/routes.py::listar_sesiones. */}
                                    <span className="chain__seg">{ses.ubicacion ?? 'Ubicación no disponible'}</span>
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
                    <Paginador
                        meta={paginaSesiones.meta}
                        onPagina={paginaSesiones.irAPagina}
                        etiqueta="sesiones"
                    />
                </IonList>
            )}

            {/* Salir, solo. No es "seguridad" ni administra sesiones ajenas:
                termina la tuya. Aislado al final es donde iOS y Material ponen
                la salida, y así no se confunde con las acciones de la lista de
                arriba. */}
            {!cargando && (
                <IonList inset className="lq-enter">
                    <IonItem button detail={false} lines="none" onClick={() => confirmLogout()}>
                        <IonIcon slot="start" icon={logOutOutline} color="danger" aria-hidden="true" />
                        <IonLabel color="danger">Salir de este dispositivo</IonLabel>
                    </IonItem>
                </IonList>
            )}

            </div>
            </div>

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
                            onClick={intentarGuardar}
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
