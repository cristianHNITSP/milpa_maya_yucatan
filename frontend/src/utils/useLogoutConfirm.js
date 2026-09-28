import { useIonAlert } from '@ionic/react';
import { useAuth } from '../context/AuthContext';
import { pedirRegistro } from './accesoInicial';

/**
 * Salir, con la pregunta que toca a cada quien.
 *
 * El invitado NO pierde "solo la sesión": al salir se borra la cookie con la
 * que se reanuda (auth/routes.py::logout, a propósito en un aparato
 * compartido), así que sus parcelas y cálculos ya no se pueden recuperar.
 * Antes se le preguntaba "¿Volver a la pantalla de acceso?", como si no
 * hubiera nada en juego. Ahora se le dice qué se pierde y se le ofrece lo que
 * lo evita: crear la cuenta CON la sesión puesta, que convierte esa misma
 * fila en su cuenta (ver `register`).
 */
export const useLogoutConfirm = () => {
    const [presentAlert] = useIonAlert();
    const { cerrarSesion, esInvitado } = useAuth();

    return () => presentAlert(esInvitado ? {
        header: 'Salir del modo invitado',
        message: 'Lo que hiciste como invitado (tus parcelas y tus cálculos) '
            + 'ya no se podrá recuperar. Si creas una cuenta ahora, se queda todo '
            + 'tal como está.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            { text: 'Crear mi cuenta', handler: () => pedirRegistro() },
            { text: 'Salir', role: 'destructive', handler: () => cerrarSesion() },
        ],
    } : {
        header: 'Salir',
        message: '¿Seguro que quieres salir? Se cerrará tu sesión.',
        buttons: [
            { text: 'Cancelar', role: 'cancel' },
            { text: 'Salir', role: 'destructive', handler: () => cerrarSesion() },
        ],
    });
};
