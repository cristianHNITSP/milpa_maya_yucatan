import { useEffect, useState } from 'react';
import { avisoOk } from '../utils/avisos';
import { IonPage, IonContent, IonIcon } from '@ionic/react';
import SpringCheck from '../components/bits/SpringCheck';
import {
    lockClosedOutline,
    eyeOutline,
    eyeOffOutline,
    alertCircle,
    personOutline,
} from 'ionicons/icons';
import Boton from '../components/bits/Boton';
import SpotlightCard from '../components/bits/SpotlightCard';
import MarcaSimdes from '../components/MarcaSimdes';
import { useAuth } from '../context/AuthContext';
import logoCicy from '../assets/logo-cicy.png';
import './LoginPage.css';
import { Nota, Campo } from '../components/bits/Seccion';

/**
 * Pantalla de acceso.
 *
 * Dos caminos, a propósito: entrar con cuenta o **entrar sin cuenta**. El
 * segundo existe porque la app se usa en campo (§9: "sin conexión es un caso
 * real") y obligar a registrarse antes de poder siquiera mirar el mapa deja
 * fuera a quien la abre por primera vez. El invitado navega y usa el mapa; lo
 * que pide cuenta se bloquea con `components/ui/RequiereCuenta`.
 *
 * Con el kit (bits/): la tarjeta es una SpotlightCard (la luz sigue al
 * puntero), los campos son `Campo` con su icono dentro y placeholder, Entrar
 * es un Boton. Sin animaciones que pasen solas (pedido: "prefiero animaciones
 * por interacción"): lo que se mueve responde a un gesto. Igual en las tres
 * pieles, por tokens (LoginPage.css).
 */
const LoginPage = ({ onRegistro }) => {
    // Aviso de "sesión cerrada" cuando se sale desde el panel de Flask
    // (/interno/salir), que redirige aquí con `?sesion=cerrada`. Ese panel
    // no puede enseñarlo él: hace un redirect y deja de existir.
    //
    // La marca se borra de la URL nada más leerla, para que recargar la
    // página no repita el mensaje.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (params.get('sesion') !== 'cerrada') return;
        avisoOk('Sesión cerrada.');
        params.delete('sesion');
        const resto = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (resto ? `?${resto}` : ''));
    }, []);

    const { iniciarSesion, entrarComoInvitado } = useAuth();

    // Correo O username — el backend acepta cualquiera de los dos
    // (auth/routes.py::login busca por ambos campos, ver LoginSchema).
    const [identificador, setIdentificador] = useState('');
    const [password, setPassword] = useState('');
    const [recordar, setRecordar] = useState(true);
    const [verPass, setVerPass] = useState(false);
    const [error, setError] = useState(null);
    const [enviando, setEnviando] = useState(false);

    // Entrar sin cuenta ahora abre una sesión de verdad contra el backend
    // (`POST /api/auth/invitado`), así que puede tardar y puede fallar. Si
    // el servicio no está, se entra igual en modo mirar —lo que esta
    // pantalla hacía hasta ahora— y se dice por qué, en vez de dejar el
    // botón con un efecto que no se corresponde con lo que promete.
    const pruebaSinCuenta = async () => {
        setError(null);
        setEnviando(true);
        try {
            const puedeDimensionar = await entrarComoInvitado();
            if (!puedeDimensionar) {
                setError('Por ahora solo puedes mirar: el servicio para '
                    + 'calcular sin cuenta no está disponible. Inténtalo más '
                    + 'tarde o entra con tu cuenta.');
            }
        } catch (err) {
            // Sin respuesta del servidor (ver apiCliente.js::LIMITE_MS): el
            // botón vuelve y se dice qué pasó, en vez de "Entrando…" eterno.
            setError(err?.message || 'No se pudo entrar. Inténtalo de nuevo.');
        } finally {
            setEnviando(false);
        }
    };

    const enviar = async (e) => {
        e?.preventDefault();
        setError(null);

        if (!identificador.trim() || !password) {
            setError('Escribe tu correo o usuario y tu contraseña.');
            return;
        }

        setEnviando(true);
        const r = await iniciarSesion(identificador, password, recordar);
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
                    <SpotlightCard as="form" className="login__caja" onSubmit={enviar}>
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
                            <h1 className="login__titulo"><MarcaSimdes /></h1>
                            <p className="login__sub">Dimensiona tu sistema de riego solar</p>
                        </header>

                        <div className="login__campos">
                            {/* <div>, no <label>: `Campo` ya trae el suyo, y dos
                                <label> anidados no son válidos. El icono va
                                DENTRO del campo (LoginPage.css). */}
                            <div className="login__campo">
                                <IonIcon
                                    className="login__campo-ic"
                                    icon={personOutline}
                                    aria-hidden="true"
                                />
                                <Campo type="text" label="Correo o usuario" placeholder="tucorreo@ejemplo.com" autoComplete="username" autoCapitalize="off" maxLength={254} value={identificador} onIonInput={(e) => setIdentificador(e.detail.value ?? '')} />
                            </div>

                            <div className="login__campo login__campo--ojo">
                                <IonIcon
                                    className="login__campo-ic"
                                    icon={lockClosedOutline}
                                    aria-hidden="true"
                                />
                                <Campo type={verPass ? 'text' : 'password'} label="Contraseña" placeholder="Tu contraseña" autoComplete="current-password" maxLength={128} value={password} onIonInput={(e) => setPassword(e.detail.value ?? '')} />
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
                            </div>
                        </div>

                        {/* Sin marcar, la sesión dura 1 día y la cookie del
                            navegador se borra al cerrarlo (ver login() en
                            backend/app/auth/routes.py) — pensado para un
                            equipo compartido/público. Marcada (el default,
                            mismo comportamiento de siempre) dura 90 días. */}
                        <SpringCheck
                            className="login__recordar"
                            labelPlacement="end"
                            checked={recordar}
                            onIonChange={(e) => setRecordar(e.detail.checked)}
                        >
                            Mantener sesión iniciada
                        </SpringCheck>

                        {/* El error se anuncia solo a lectores de pantalla: sin
                            `role="alert"` un usuario de VoiceOver pulsa Entrar y
                            no se entera de que falló. */}
                        {error && (
                            <p className="login__error" role="alert">
                                <IonIcon icon={alertCircle} aria-hidden="true" />
                                {error}
                            </p>
                        )}

                        <Boton
                            type="submit"
                            bloque
                            tam="lg"
                            className="login__cta"
                            cargando={enviando}
                        >
                            {enviando ? 'Entrando…' : 'Entrar'}
                        </Boton>

                        <div className="login__sep" role="presentation">
                            <span>o</span>
                        </div>

                        <Boton
                            type="button"
                            bloque
                            tam="lg"
                            variante="secundario"
                            className="login__invitado"
                            icono={personOutline}
                            disabled={enviando}
                            onClick={pruebaSinCuenta}
                        >
                            Entrar sin cuenta
                        </Boton>
                        {/* El texto dice lo que de verdad se puede hacer, que
                            cambió: antes era mirar el mapa y nada más, y ahora
                            se puede trazar una parcela y calcular su sistema
                            de riego completo (POST /api/auth/invitado). Se
                            nombra también el límite —una parcela, y guardar
                            pide cuenta— porque enterarse al final, con el
                            trabajo hecho, se siente a engaño. */}
                        <Nota className="login__invitado-nota">
                            Puedes trazar una parcela y calcular su sistema de
                            riego. Para guardarla y tener más de una necesitas
                            una cuenta, y lo que hayas hecho se conserva.
                        </Nota>

                        {/* Entrada al registro. Al final y en texto, no como
                            tercer botón: crear cuenta es lo que menos gente hace
                            de las tres cosas que ofrece esta pantalla, y con
                            tres botones apilados ninguna destacaba. */}
                        <Boton type="button" variante="claro" tam="sm" className="login__registro" onClick={onRegistro}>
                            ¿No tienes cuenta? <strong>Crear una</strong>
                        </Boton>
                    </SpotlightCard>

                </div>
            </IonContent>
        </IonPage>
    );
};

export default LoginPage;
