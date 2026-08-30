import { useCallback, useEffect, useState } from 'react';
import { IonList, IonListHeader, IonLabel } from '@ionic/react';
import { notificationsOffOutline } from 'ionicons/icons';
import AppLayout from '../components/AppLayout';
import AvisoDocumento from '../components/AvisoDocumento';
import ListaVacia from '../components/ListaVacia';
import Paginador from '../components/Paginador';
import { SkeletonList } from '../components/LoadingSkeletons';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { apiFetch } from '../utils/apiCliente';
import { avisoError } from '../utils/avisos';
import { useAuth } from '../context/AuthContext';
import '../components/NotificacionesModal.css';

/**
 * Todas las notificaciones, paginadas.
 *
 * ── Por qué una pantalla y no más panel ─────────────────────────────────
 *
 * El panel de la campana es para lo RECIENTE: se abre de pasada, para ver si
 * hay algo nuevo. Con el historial entero dentro se convertía en una lista
 * interminable metida en una hoja, que es el peor sitio para buscar algo —
 * sin paginar, sin poder volver atrás y perdiendo el sitio en cuanto se
 * cierra.
 *
 * Aquí es una pantalla de verdad: tiene URL propia, el botón de atrás
 * funciona, y se pasa de diez en diez con el mismo paginador que el resto de
 * listas de la aplicación.
 *
 * La página la sirve el backend (`GET /api/reportes?pagina=`), no se recorta
 * una lista traída entera: con cien documentos, traerlos todos para enseñar
 * diez es trabajo y datos que nadie pidió.
 */
const NotificacionesPage = () => {
    const { esInvitado } = useAuth();
    const [datos, setDatos] = useState(null);
    const [pagina, setPagina] = useState(1);
    const cargando = datos === null;

    const cargar = useCallback(async (n, sigueVivo = () => true) => {
        try {
            const r = await apiFetch(`/api/reportes?pagina=${n}`);
            if (sigueVivo()) setDatos(r);
        } catch (e) {
            if (!sigueVivo()) return;
            avisoError(e, 'No se pudieron cargar las notificaciones.');
            setDatos({ reportes: [], meta: null });
        }
    }, []);

    useEffect(() => {
        if (esInvitado) return undefined;
        let vivo = true;
        // `vivo` corta la respuesta que llega tarde: pasar dos páginas
        // seguidas dejaría la primera respuesta pisando a la segunda.
        // La regla no distingue esta llamada de un `setState` a secas: lo
        // que hay dentro de `cargar` ocurre DESPUÉS de un `await`, o sea en
        // otro ciclo, que es justo lo que la regla quiere evitar.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        cargar(pagina, () => vivo);
        return () => { vivo = false; };
    }, [pagina, cargar, esInvitado]);

    if (esInvitado) {
        return (
            <AppLayout title="Notificaciones" pageHead={false}>
                <RequiereCuenta
                    titulo="Necesitas una cuenta"
                    mensaje="Aquí verás los documentos que se generen para tus parcelas."
                />
            </AppLayout>
        );
    }

    const lista = datos?.reportes ?? [];

    return (
        <AppLayout
            title="Notificaciones"
            loading={cargando}
            onRefresh={async (ev) => {
                await cargar(pagina);
                ev?.detail?.complete?.();
            }}
        >
            {cargando ? (
                <SkeletonList title="Notificaciones" rows={6} icono chip />
            ) : (
                <IonList inset>
                    <IonListHeader>
                        <IonLabel>Documentos</IonLabel>
                    </IonListHeader>

                    {lista.length === 0 ? (
                        <ListaVacia
                            icono={notificationsOffOutline}
                            detalle="Cuando dimensiones una parcela, su documento aparecerá aquí."
                        >
                            Todavía no hay notificaciones.
                        </ListaVacia>
                    ) : (
                        <div className="avisos__lista lq-stagger">
                            {lista.map((a) => (
                                <AvisoDocumento
                                    key={a.id}
                                    a={a}
                                    onRegenerado={() => cargar(pagina)}
                                />
                            ))}
                        </div>
                    )}

                    <Paginador
                        meta={datos?.meta}
                        onPagina={setPagina}
                        etiqueta="notificaciones"
                    />
                </IonList>
            )}
        </AppLayout>
    );
};

export default NotificacionesPage;
