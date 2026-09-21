import { useEffect, useState, useCallback } from 'react';
import { IonPage, IonContent, IonIcon } from '@ionic/react';
import { constructOutline, refreshOutline } from 'ionicons/icons';
import { apiFetch } from '../utils/apiCliente';
import LatticeLoader from './bits/LatticeLoader';
import Boton from './bits/Boton';

// Reintento automático, además del botón: nadie se queda mirando la
// pantalla esperando a acordarse de tocar "Reintentar". `/api/gis/municipios`
// y no `/api/health` porque ESE es justo el que `check_maintenance` protege
// (ver backend/app/common/maintenance.py) — es barato (cacheado 24h en el
// servidor) y su éxito significa exactamente "ya se puede volver a pedir
// lo que sea que disparó esta pantalla".
const RUTA_SONDA = '/api/gis/municipios';
const INTERVALO_MS = 30_000;

/**
 * Pantalla de bloqueo mientras `check_maintenance` (backend) rechaza las
 * rutas de GIS/cálculos — sobre todo la actualización climática mensual
 * (app/tasks.py::sync_climatology_nasa_power), que puede tardar varios
 * minutos. Sin esto, cada pantalla que pisara una de esas rutas mostraba su
 * propio error genérico de "no se pudo cargar", sin decir que es pasajero
 * ni cuándo reintentar — se montó una vez, en App.jsx, para toda la app.
 */
export default function PantallaMantenimiento({ mensaje, onListo }) {
    const [comprobando, setComprobando] = useState(false);

    const comprobar = useCallback(async () => {
        setComprobando(true);
        try {
            await apiFetch(RUTA_SONDA);
            onListo();
        } catch {
            // Sigue en mantenimiento (u otro fallo pasajero) — se queda
            // aquí, el próximo tic o el botón lo vuelven a intentar.
        } finally {
            setComprobando(false);
        }
    }, [onListo]);

    useEffect(() => {
        const id = setInterval(comprobar, INTERVALO_MS);
        return () => clearInterval(id);
    }, [comprobar]);

    return (
        <IonPage>
            <IonContent fullscreen className="ion-padding">
                <div style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                    justifyContent: 'center', textAlign: 'center', height: '100%', gap: '1rem',
                }}>
                    <IonIcon icon={constructOutline} color="medium"
                        style={{ fontSize: '3.5rem' }} aria-hidden="true" />
                    <h1 style={{ margin: 0, fontSize: '1.25rem' }}>
                        Estamos en mantenimiento
                    </h1>
                    <p style={{ margin: 0, maxWidth: '32ch', color: 'var(--ion-color-medium)' }}>
                        {mensaje}
                    </p>
                    <Boton variante="secundario" icono={refreshOutline} onClick={comprobar} disabled={comprobando}>
                        {comprobando
                            ? <LatticeLoader soloGlifo cellSize={4} label="Cargando" />
                            : <>Reintentar ahora</>}
                    </Boton>
                </div>
            </IonContent>
        </IonPage>
    );
}
