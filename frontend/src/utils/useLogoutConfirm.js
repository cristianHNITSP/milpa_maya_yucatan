import { useIonAlert } from '@ionic/react';

// Hook reutilizable: devuelve una función que muestra un diálogo de
// confirmación nativo antes de cerrar sesión. Lo usan tanto el menú de
// Opciones (AppHeader) como Preferencias.
export const useLogoutConfirm = () => {
    const [presentAlert] = useIonAlert();

    return () =>
        presentAlert({
            header: 'Cerrar sesión',
            message: '¿Seguro que quieres cerrar tu sesión?',
            buttons: [
                { text: 'Cancelar', role: 'cancel' },
                {
                    text: 'Cerrar sesión',
                    role: 'destructive',
                    handler: () => {
                        // TODO: integrar con el flujo real de logout (JWT/refresh).
                        console.log('Cerrar sesión confirmado');
                    },
                },
            ],
        });
};
