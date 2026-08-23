import { useState } from 'react';
import {
    IonPage,
    IonContent,
    IonInput,
    IonNote,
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
import logoCicy from '../assets/logo-cicy.png';
import './LoginPage.css';

/**
 * Pantalla de REGISTRO.
 *
 * ── Solo interfaz, a propósito ──────────────────────────────────────────────
 *
 * No crea ninguna cuenta: no hay `POST /api/auth/register` conectado y no se
 * guarda nada en ningún sitio. Al enviar avisa de eso mismo en pantalla, con
 * todas las letras, en vez de fingir un alta que no existe — un formulario que
 * dice "listo" sin haber creado nada es peor que uno que reconoce que aún no
 * está.
 *
 * Cuando exista el endpoint, el único cambio es sustituir `enviar` por la
 * llamada real; la validación y la forma ya están.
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
    const [nombre, setNombre] = useState('');
    const [correo, setCorreo] = useState('');
    const [password, setPassword] = useState('');
    const [repetir, setRepetir] = useState('');
    const [acepta, setAcepta] = useState(false);
    const [verPass, setVerPass] = useState(false);
    const [error, setError] = useState(null);
    const [aviso, setAviso] = useState(null);

    // Validación en el cliente, que es lo único que hay hoy. El orden de las
    // comprobaciones va de lo más evidente a lo más sutil, para que el primer
    // mensaje sea siempre el más útil.
    const enviar = (e) => {
        e?.preventDefault();
        setAviso(null);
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
        if (password !== repetir) return setError('Las dos contraseñas no coinciden.');
        if (!acepta) return setError('Falta aceptar el uso de tus datos.');

        setAviso('Todo correcto. El alta de cuentas todavía no está conectada, así que por ahora no se creó nada.');
    };

    return (
        <IonPage>
            <IonContent fullscreen>
                <div className="login">
                    <form className="login__caja lq-enter" onSubmit={enviar}>
                        {/* Vuelta al acceso. Va DENTRO de la caja y arriba del
                            todo: es la salida de este formulario, no una acción
                            de la app — fuera de la caja quedaba flotando sobre
                            el fondo sin pertenecer a nada. */}
                        <button
                            type="button"
                            className="login__volver"
                            onClick={onVolver}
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
                                    value={nombre}
                                    onIonInput={(e) => setNombre(e.detail.value ?? '')}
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

                        {aviso && (
                            <p className="login__aviso" role="status">
                                {aviso}
                            </p>
                        )}

                        <LqBtn
                            type="submit"
                            expand="block"
                            className="login__cta"
                            keepLabel
                            label="Crear cuenta"
                        />

                        <IonNote className="login__invitado-nota">
                            El alta de cuentas todavía no está conectada. Mientras
                            tanto puedes entrar sin cuenta y usar el mapa.
                        </IonNote>
                    </form>
                </div>
            </IonContent>
        </IonPage>
    );
};

export default RegistroPage;
