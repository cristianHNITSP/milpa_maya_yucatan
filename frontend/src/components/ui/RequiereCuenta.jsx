import { IonIcon, IonText } from '@ionic/react';
import { lockClosedOutline } from 'ionicons/icons';
import LqBtn from './LqBtn';
import { useAuth } from '../../context/AuthContext';
import { useLogoutConfirm } from '../../utils/useLogoutConfirm';
import { pedirRegistro } from '../../utils/accesoInicial';

/**
 * Bloqueo para las secciones que necesitan cuenta (perfil, parcelas).
 *
 * Reusa el patrón `.empty` (§9): icono grande + título + una frase, porque el
 * público objetivo puede tener alfabetización baja y el icono tiene que
 * explicar solo que "esto está cerrado".
 *
 * Se muestra la pantalla con el bloqueo DENTRO, no una redirección: el invitado
 * ve que la sección existe y qué encontrará ahí si crea una cuenta. Una
 * pestaña que no hace nada al tocarla se lee como una app rota.
 *
 * @param {string}  titulo   qué está bloqueado, en 2-4 palabras
 * @param {string}  mensaje  qué gana el usuario al entrar con cuenta
 * @param {boolean} accion   muestra el botón de salir a la pantalla de acceso.
 *                           Ponlo en false cuando el problema NO es que falte
 *                           cuenta sino que la cuenta no tiene permiso: ahí
 *                           volver al login no arregla nada y ofrecerlo es
 *                           engañoso.
 */
const RequiereCuenta = ({
    titulo = 'Necesitas una cuenta',
    mensaje = 'Entra con tu cuenta para ver esta sección.',
    accion = true,
}) => {
    const { cerrarSesion, esInvitado } = useAuth();
    const confirmarSalida = useLogoutConfirm();

    return (
        <div className="empty lq-enter">
            <span className="empty__ic ident-ic--warning">
                <IonIcon icon={lockClosedOutline} aria-hidden="true" />
            </span>
            <h3 className="empty__title">{titulo}</h3>
            <IonText>
                <p className="empty__sub">{mensaje}</p>
            </IonText>
            {/* `cerrarSesion` devuelve a la pantalla de acceso, que es de donde
                sale tanto el login como el modo invitado. No hay una ruta
                /login aparte: la sesión decide qué árbol se monta (ver App). */}
            {/* Al INVITADO, crear la cuenta primero: con la sesión puesta su
                trabajo pasa a la cuenta nueva. "Entrar con mi cuenta" cerraba
                su sesión sin decirle que así lo perdía; ahora "Ya tengo
                cuenta" pasa por la misma pregunta que "Salir". */}
            {accion && esInvitado && (
                <>
                    <LqBtn className="ion-margin-top" onClick={pedirRegistro} label="Crear mi cuenta" />
                    <LqBtn fill="clear" onClick={confirmarSalida} label="Ya tengo cuenta" />
                </>
            )}
            {accion && !esInvitado && (
                <LqBtn
                    fill="outline"
                    className="ion-margin-top"
                    onClick={cerrarSesion}
                    label="Entrar con mi cuenta"
                />
            )}
        </div>
    );
};

export default RequiereCuenta;
