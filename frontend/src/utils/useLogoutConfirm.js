import { useIonAlert } from '@ionic/react';
import { useAuth } from '../context/AuthContext';

// Hook reutilizable: devuelve una función que muestra un diálogo de
// confirmación nativo antes de cerrar sesión. Lo usan tanto el menú de
// Opciones (AppHeader) como Preferencias.
export const useLogoutConfirm = () => {
    const [presentAlert] = useIonAlert();
    const { cerrarSesion, esInvitado } = useAuth();

    return () =>
        presentAlert({
            // La ACCIÓN se llama igual en los dos casos ("Salir"): lo que
            // cambia es la CONSECUENCIA, que es lo que el aviso tiene que
            // explicar. Con cuenta se pierde la sesión; de invitado no hay nada
            // que perder, solo vuelves a la pantalla de acceso.
            header: 'Salir',
            message: esInvitado
                ? '¿Volver a la pantalla de acceso?'
                : '¿Seguro que quieres salir? Se cerrará tu sesión.',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Salir',
                    role: 'destructive',
                    // Con el backend conectado, aquí habrá que llamar antes a
                    // `/api/auth/logout` para invalidar el jti en el
                    // TokenBlocklist (ver CLAUDE.md); `cerrarSesion` solo borra
                    // el estado del cliente.
                    handler: () => cerrarSesion(),
                },
            ],
        });
};
