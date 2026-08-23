import { useState } from 'react';
import {
    IonPage,
    IonContent,
    IonInput,
    IonNote,
    IonIcon,
    IonText,
} from '@ionic/react';
import {
    mailOutline,
    lockClosedOutline,
    eyeOutline,
    eyeOffOutline,
    alertCircle,
    personOutline,
} from 'ionicons/icons';
import LqBtn from '../components/ui/LqBtn';
import { useAuth } from '../context/AuthContext';
import logoCicy from '../assets/logo-cicy.png';
import './LoginPage.css';

/**
 * Pantalla de acceso.
 *
 * Dos caminos, a propósito: entrar con cuenta o **entrar sin cuenta**. El
 * segundo existe porque la app se usa en campo (§9: "sin conexión es un caso
 * real") y obligar a registrarse antes de poder siquiera mirar el mapa deja
 * fuera a quien la abre por primera vez. El invitado navega y usa el mapa; lo
 * que pide cuenta se bloquea con `components/ui/RequiereCuenta`.
 *
 * Las tres pieles salen de tokens + reglas acotadas en LoginPage.css: iOS
 * (campos agrupados en tarjeta, CTA prominente), Material 3 (campos con
 * relleno y CTA de píldora) y escritorio (tarjeta centrada de ancho fijo).
 */
const LoginPage = ({ onRegistro }) => {
    const { iniciarSesion, entrarComoInvitado } = useAuth();

    const [correo, setCorreo] = useState('');
    const [password, setPassword] = useState('');
    const [verPass, setVerPass] = useState(false);
    const [error, setError] = useState(null);
    const [enviando, setEnviando] = useState(false);

    const enviar = async (e) => {
        e?.preventDefault();
        setError(null);

        if (!correo.trim() || !password) {
            setError('Escribe tu correo y tu contraseña.');
            return;
        }

        setEnviando(true);
        const r = await iniciarSesion(correo, password);
        if (!r.ok) {
            setError(r.error);
            setEnviando(false);
        }
        // Si sale bien no se apaga `enviando`: el árbol se reemplaza por la
        // app y este componente se desmonta. Apagarlo provocaría un
        // setState sobre un componente ya desmontado.
    };

    return (
        <IonPage>
            <IonContent fullscreen>
                <div className="login">
                    <form className="login__caja lq-enter" onSubmit={enviar}>
                        <header className="login__marca">
                            {/* Logo institucional ARRIBA, ocupando el lugar del
                                icono de marca: el propio logotipo del CICY ya es
                                un motivo de hojas, así que poner además el
                                genérico de hoja duplicaba el mismo símbolo. */}
                            <img
                                className="login__logo"
                                src={logoCicy}
                                alt="Centro de Investigación Científica de Yucatán"
                            />
                            <h1 className="login__titulo">SIMDES</h1>
                            <IonText>
                                <p className="login__sub">
                                    Dimensiona tu sistema de riego solar
                                </p>
                            </IonText>
                        </header>

                        <div className="login__campos">
                            <label className="login__campo">
                                <IonIcon
                                    className="login__campo-ic"
                                    icon={mailOutline}
                                    aria-hidden="true"
                                />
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
                                <IonIcon
                                    className="login__campo-ic"
                                    icon={lockClosedOutline}
                                    aria-hidden="true"
                                />
                                <IonInput
                                    type={verPass ? 'text' : 'password'}
                                    label="Contraseña"
                                    labelPlacement="floating"
                                    autocomplete="current-password"
                                    value={password}
                                    onIonInput={(e) => setPassword(e.detail.value ?? '')}
                                />
                                {/* Botón nativo y no IonButton: dentro de la fila
                                    del campo, IonButton mete su propia caja de
                                    44px y desalinea el input. */}
                                <button
                                    type="button"
                                    className="login__ojo"
                                    onClick={() => setVerPass((v) => !v)}
                                    aria-label={verPass ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                                >
                                    <IonIcon icon={verPass ? eyeOffOutline : eyeOutline} />
                                </button>
                            </label>
                        </div>

                        {/* El error se anuncia solo a lectores de pantalla: sin
                            `role="alert"` un usuario de VoiceOver pulsa Entrar y
                            no se entera de que falló. */}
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
                            label={enviando ? 'Entrando…' : 'Entrar'}
                        />

                        <div className="login__sep" role="presentation">
                            <span>o</span>
                        </div>

                        <LqBtn
                            type="button"
                            expand="block"
                            fill="outline"
                            className="login__invitado"
                            icon={personOutline}
                            disabled={enviando}
                            onClick={entrarComoInvitado}
                            label="Entrar sin cuenta"
                        />
                        <IonNote className="login__invitado-nota">
                            Podrás ver el mapa y explorar la app. Para tus parcelas
                            y tu perfil necesitas una cuenta.
                        </IonNote>

                        {/* Entrada al registro. Al final y en texto, no como
                            tercer botón: crear cuenta es lo que menos gente hace
                            de las tres cosas que ofrece esta pantalla, y con
                            tres botones apilados ninguna destacaba. */}
                        <button type="button" className="login__registro" onClick={onRegistro}>
                            ¿No tienes cuenta? <strong>Crear una</strong>
                        </button>
                    </form>

                </div>
            </IonContent>
        </IonPage>
    );
};

export default LoginPage;
