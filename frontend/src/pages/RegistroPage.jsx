import { useState } from 'react';
import {
    IonPage,
    IonContent,
    IonInput,
    IonIcon,
    IonText,
    IonCheckbox,
} from '@ionic/react';
import {
    mailOutline,
    lockClosedOutline,
    eyeOutline,
    eyeOffOutline,
    alertCircle,
    personOutline,
    arrowBackOutline,
} from 'ionicons/icons';
import LqBtn from '../components/ui/LqBtn';
import { useAuth } from '../context/AuthContext';
import logoCicy from '../assets/logo-cicy.png';
import './LoginPage.css';

// Mismos topes que el backend (auth/schemas.py) — sin esto, alguien podía
// escribir un valor de sobra largo en el formulario y enterarse recién al
// enviar, con el error de marshmallow crudo.
const PASSWORD_MAX = 128;
const NOMBRE_MAX = 150;
const APELLIDO_MAX = 100;
const EMAIL_MAX = 254;

/**
 * Pantalla de REGISTRO — conectada a POST /api/auth/register
 * (AuthContext.jsx::registrarse). Validación en el cliente ANTES de mandar
 * nada, para el error de dedo evidente; el servidor manda el mensaje real
 * si algo se le escapa a esta validación (correo duplicado, etc.).
 *
 * ── Por qué reutiliza LoginPage.css ─────────────────────────────────────────
 *
 * Acceso y registro son la MISMA pantalla en dos momentos: mismo logo, misma
 * caja, mismos campos, mismas tres pieles (iOS, Material y escritorio). Darles
 * hojas separadas garantizaba que se separaran con el primer retoque a una de
 * las dos. Las clases nuevas de aquí (`login__volver`, `login__legal`) viven en
 * esa misma hoja, junto a las que extienden.
 */
const RegistroPage = ({ onVolver }) => {
    const { registrarse, esInvitado, cerrarSesion } = useAuth();
    const [nombre, setNombre] = useState('');
    const [apellidoPaterno, setApellidoPaterno] = useState('');
    const [apellidoMaterno, setApellidoMaterno] = useState('');
    const [correo, setCorreo] = useState('');
    const [password, setPassword] = useState('');
    const [repetir, setRepetir] = useState('');
    const [acepta, setAcepta] = useState(false);
    const [verPass, setVerPass] = useState(false);
    const [error, setError] = useState(null);
    const [enviando, setEnviando] = useState(false);

    // Validación en el cliente ANTES de mandar nada. El orden de las
    // comprobaciones va de lo más evidente a lo más sutil, para que el primer
    // mensaje sea siempre el más útil.
    const enviar = async (e) => {
        e?.preventDefault();
        setError(null);

        if (!nombre.trim()) return setError('Escribe tu nombre.');
        if (!correo.trim()) return setError('Escribe tu correo.');
        // Comprobación deliberadamente laxa: aquí solo se atrapa el error de
        // dedo evidente. Validar correos con una expresión estricta rechaza
        // direcciones legítimas, y la de verdad la hace el servidor mandando
        // un mensaje.
        if (!correo.includes('@') || !correo.includes('.')) {
            return setError('Ese correo no parece completo.');
        }
        if (password.length < 8) return setError('La contraseña necesita al menos 8 caracteres.');
        if (password.length > PASSWORD_MAX) return setError(`La contraseña no puede pasar de ${PASSWORD_MAX} caracteres.`);
        if (password !== repetir) return setError('Las dos contraseñas no coinciden.');
        // Sin aceptar no hay cuenta, pero eso NO es un callejón sin salida y el
        // mensaje tiene que decirlo. Lo que se acepta es justo lo que una cuenta
        // hace —guardar tus parcelas y tu contacto—, así que a quien no quiera
        // eso no le sirve una cuenta: le sirve entrar sin ella, que la app
        // permite y donde el mapa y las medidas funcionan igual.
        if (!acepta) {
            return setError(
                'Para crear una cuenta hay que aceptar el uso de tus datos. '
                + 'Si prefieres no hacerlo, puedes entrar sin cuenta: verás el mapa y '
                + 'podrás medir, solo que nada se guardará.',
            );
        }

        setEnviando(true);
        const r = await registrarse(nombre, apellidoPaterno, apellidoMaterno, correo, password, acepta);
        if (!r.ok) {
            setError(r.error);
            setEnviando(false);
        }
        // Si sale bien no se apaga `enviando`: la sesión ya quedó iniciada
        // (registrarse() la deja lista, igual que iniciarSesion()) y este
        // componente se desmonta al reemplazarse por la app.
    };

    return (
        <IonPage>
            <IonContent fullscreen>
                <div className="login">
                    <form className="login__caja lq-enter" onSubmit={enviar}>
                        {/* Vuelta al acceso. Va DENTRO de la caja y arriba del
                            todo: es la salida de este formulario, no una acción
                            de la app — fuera de la caja quedaba flotando sobre
                            el fondo sin pertenecer a nada.

                            `onVolver` (apaga `enRegistro`, ver App.jsx) SOLO
                            lleva al login cuando no hay sesión — es lo que le
                            pasa a quien llega aquí sin cuenta y sin haber
                            entrado como invitado. Un INVITADO, en cambio, ya
                            tiene sesión (real, con cookie propia — ver el
                            comentario grande en App.jsx sobre por qué el
                            registro se le enseña CON la sesión puesta), así
                            que apagar `enRegistro` no descubre ningún login:
                            `haySesion` sigue siendo cierto y App.jsx cae
                            directo a la app, de vuelta al modo invitado sin
                            avisar. Reportado tal cual: "le doy a 'ya tengo
                            cuenta'... me envía a la app en vez de al login".

                            El camino real para que un invitado entre con una
                            cuenta YA existente es el mismo que ya usa
                            `RequiereCuenta.jsx` en el resto de la app:
                            `cerrarSesion()` — cierra la sesión de invitado y
                            eso sí vuelve `haySesion` falso. Pero SOLO con
                            eso `AccesoShell` seguía mostrando este mismo
                            registro (`enRegistro` se queda en `true`, App.jsx
                            no lo apaga solo porque cambió la sesión) —
                            reportado tal cual: "salí del modo invitado pero
                            no me redirigió al login". Hace falta llamar A
                            LAS DOS: `cerrarSesion()` para que `haySesion`
                            deje de ser cierto, y `onVolver()` para que
                            `enRegistro` ya esté en `false` cuando
                            `AccesoShell` se vuelva a montar y le toque
                            elegir entre login y registro. */}
                        <button
                            type="button"
                            className="login__volver"
                            onClick={() => {
                                if (esInvitado) cerrarSesion();
                                onVolver();
                            }}
                        >
                            <IonIcon icon={arrowBackOutline} aria-hidden="true" />
                            Ya tengo cuenta
                        </button>

                        <header className="login__marca">
                            <img
                                src={logoCicy}
                                alt="Centro de Investigación Científica de Yucatán"
                                className="login__logo"
                                width="96"
                                height="96"
                            />
                            <h1 className="login__titulo">Crear cuenta</h1>
                            <IonText>
                                <p className="login__sub">
                                    Para guardar tus parcelas y tus propuestas de riego
                                </p>
                            </IonText>
                        </header>

                        <div className="login__campos">
                            <label className="login__campo">
                                <IonIcon className="login__campo-ic" icon={personOutline} aria-hidden="true" />
                                <IonInput
                                    type="text"
                                    label="Nombre"
                                    labelPlacement="floating"
                                    autocomplete="name"
                                    autocapitalize="words"
                                    maxlength={NOMBRE_MAX}
                                    value={nombre}
                                    onIonInput={(e) => setNombre(e.detail.value ?? '')}
                                />
                            </label>

                            {/* Apellidos por separado (convención mexicana:
                                paterno + materno) — ambos opcionales, igual
                                que en Mi Perfil (PerfilUpdateSchema), quien no
                                los tenga puede dejarlos en blanco. */}
                            <label className="login__campo">
                                <IonIcon className="login__campo-ic" icon={personOutline} aria-hidden="true" />
                                <IonInput
                                    type="text"
                                    label="Apellido paterno"
                                    labelPlacement="floating"
                                    autocomplete="family-name"
                                    autocapitalize="words"
                                    maxlength={APELLIDO_MAX}
                                    value={apellidoPaterno}
                                    onIonInput={(e) => setApellidoPaterno(e.detail.value ?? '')}
                                />
                            </label>

                            <label className="login__campo">
                                <IonIcon className="login__campo-ic" icon={personOutline} aria-hidden="true" />
                                <IonInput
                                    type="text"
                                    label="Apellido materno"
                                    labelPlacement="floating"
                                    autocomplete="additional-name"
                                    autocapitalize="words"
                                    maxlength={APELLIDO_MAX}
                                    value={apellidoMaterno}
                                    onIonInput={(e) => setApellidoMaterno(e.detail.value ?? '')}
                                />
                            </label>

                            <label className="login__campo">
                                <IonIcon className="login__campo-ic" icon={mailOutline} aria-hidden="true" />
                                <IonInput
                                    type="email"
                                    label="Correo"
                                    labelPlacement="floating"
                                    autocomplete="email"
                                    inputmode="email"
                                    maxlength={EMAIL_MAX}
                                    value={correo}
                                    onIonInput={(e) => setCorreo(e.detail.value ?? '')}
                                />
                            </label>

                            <label className="login__campo">
                                <IonIcon className="login__campo-ic" icon={lockClosedOutline} aria-hidden="true" />
                                <IonInput
                                    type={verPass ? 'text' : 'password'}
                                    label="Contraseña"
                                    labelPlacement="floating"
                                    autocomplete="new-password"
                                    maxlength={PASSWORD_MAX}
                                    value={password}
                                    onIonInput={(e) => setPassword(e.detail.value ?? '')}
                                />
                                {/* Un solo ojo para los dos campos: alterna el
                                    tipo de ambos. Dos ojos independientes
                                    invitan a dejar uno visible y otro no, que es
                                    justo cuando se cuelan las erratas que este
                                    par de campos existe para evitar. */}
                                <button
                                    type="button"
                                    className="login__ojo"
                                    onClick={() => setVerPass((v) => !v)}
                                    aria-label={verPass ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
                                >
                                    <IonIcon icon={verPass ? eyeOffOutline : eyeOutline} />
                                </button>
                            </label>

                            <label className="login__campo">
                                <IonIcon className="login__campo-ic" icon={lockClosedOutline} aria-hidden="true" />
                                <IonInput
                                    type={verPass ? 'text' : 'password'}
                                    label="Repite la contraseña"
                                    labelPlacement="floating"
                                    autocomplete="new-password"
                                    maxlength={PASSWORD_MAX}
                                    value={repetir}
                                    onIonInput={(e) => setRepetir(e.detail.value ?? '')}
                                />
                            </label>
                        </div>

                        {/* Consentimiento explícito y en palabras llanas: dice
                            QUÉ se guarda y PARA QUÉ, no un "acepto los términos"
                            que nadie lee. */}
                        <IonCheckbox
                            className="login__legal"
                            labelPlacement="end"
                            checked={acepta}
                            onIonChange={(e) => setAcepta(e.detail.checked)}
                        >
                            Acepto que se guarden mis parcelas y mis datos de contacto
                            para calcular mis propuestas de riego
                        </IonCheckbox>

                        {error && (
                            <p className="login__error" role="alert">
                                <IonIcon icon={alertCircle} aria-hidden="true" />
                                {error}
                            </p>
                        )}

                        <LqBtn
                            type="submit"
                            expand="block"
                            className="login__cta"
                            loading={enviando}
                            keepLabel
                            label={enviando ? 'Creando cuenta…' : 'Crear cuenta'}
                        />
                    </form>
                </div>
            </IonContent>
        </IonPage>
    );
};

export default RegistroPage;
