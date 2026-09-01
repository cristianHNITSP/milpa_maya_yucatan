import { useEffect } from 'react';
import { IonFab, IonFabButton, IonIcon, useIonAlert } from '@ionic/react';
import { helpOutline } from 'ionicons/icons';
import { useAuth } from '../context/AuthContext';
import { MAX_PROYECTOS_POR_USUARIO } from '../data/limites';

// Un usuario por línea, igual que utils/leyendasPlegadas.js — se lee entero
// y se reescribe entero, no vale la pena una clave por usuario para esto.
const CLAVE = 'aviso-limite-parcelas-visto';

function leerVistos() {
    try {
        const crudo = JSON.parse(localStorage.getItem(CLAVE));
        return crudo && typeof crudo === 'object' ? crudo : {};
    } catch {
        // Dato corrupto o localStorage no disponible (modo privado de
        // algunos navegadores): se arranca sin nada visto, que es el estado
        // que sí explica el límite en vez de escondérselo a alguien nuevo.
        return {};
    }
}

function marcarVisto(idUsuario) {
    if (idUsuario == null) return;
    try {
        localStorage.setItem(CLAVE, JSON.stringify({ ...leerVistos(), [idUsuario]: true }));
    } catch {
        // Sin persistencia, el aviso vuelve a abrirse solo la próxima carga
        // de la pantalla — molesto, no roto.
    }
}

// Botón "?" fijo que explica el límite de parcelas/proyectos del piloto —
// por qué el paginador de Mis Parcelas enseña espacios sin tarjeta (ver
// MiParcelasPage.jsx, `parcelasConEspacio`).
//
// Un `IonAlert` (`useIonAlert`, mismo hook que ya usa el resto de la app —
// ver PreferenciasMenu.jsx) y no un `IonPopover`: el popover se ancla al
// botón que lo abre y salía pegado a una esquina — reportado tal cual, con
// el HTML mostrando que el contenido quería el centrado NATIVO de Ionic.
// El alert siempre centra en la pantalla, sin importar dónde esté el botón.
//
// Se abre SOLO una vez por usuario, de entrada: `presentAlert` se llama
// dentro de un efecto que corre al montar, y `leerVistos` decide si hace
// falta. Cerrarlo (el usuario ya lo leyó) lo apaga para siempre para ESE
// usuario; el botón sigue ahí por si quiere volver a abrirlo a mano.
const AvisoLimiteParcelas = () => {
    const { perfil } = useAuth();
    const idUsuario = perfil?.id ?? null;
    const [presentAlert] = useIonAlert();

    const abrir = () => {
        presentAlert({
            header: 'Límite de parcelas',
            message: `Puedes tener hasta ${MAX_PROYECTOS_POR_USUARIO} parcelas o ` +
                'proyectos dimensionados en el piloto. Los espacios sin tarjeta ' +
                'de la lista son justo eso: lo que todavía te queda libre.',
            buttons: [{
                text: 'Entendido',
                handler: () => marcarVisto(idUsuario),
            }],
        });
    };

    useEffect(() => {
        if (idUsuario != null && !leerVistos()[idUsuario]) abrir();
        // Solo al cambiar de usuario: `abrir` es estable en los renders que
        // importan (no depende de nada que cambie sin `idUsuario`), y
        // metiéndola en las deps se volvería a disparar en cada
        // re-render de `presentAlert` sin que nada real haya cambiado.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [idUsuario]);

    return (
        <IonFab vertical="bottom" horizontal="start" slot="fixed">
            <IonFabButton
                size="small"
                onClick={abrir}
                aria-label="Sobre el límite de parcelas del piloto"
            >
                <IonIcon icon={helpOutline} />
            </IonFabButton>
        </IonFab>
    );
};

export default AvisoLimiteParcelas;
