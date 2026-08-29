import { useState } from 'react';
import { IonModal, IonButton, IonIcon, IonSpinner } from '@ionic/react';
import { locateOutline, mapOutline } from 'ionicons/icons';
import { ESTADO, pedirPermiso, ubicacionActual } from '../utils/permisoUbicacion';
import { apiFetch } from '../utils/apiCliente';
import { avisoOk, avisoError } from '../utils/avisos';
import './UbicacionInicialModal.css';

/**
 * Al entrar al mapa por primera vez: "¿dónde estás?".
 *
 * ── Por qué un modal que interrumpe, si en el resto es una tarjeta ──────────
 * En Mis Parcelas, Mi Resumen y Mi perfil el aviso es una tarjeta que se puede
 * ignorar: ahí la ubicación MEJORA lo que ves, pero la pantalla funciona sin
 * ella. En el mapa no: sin ubicación se abre sobre el estado entero y hay que
 * buscar tu terreno entre 106 municipios haciendo zoom a mano. La decisión
 * cambia lo primero que ves, así que se pregunta antes de enseñarlo, una vez.
 *
 * "Una vez" es literal: en cuanto se responde —que sí o que no— no vuelve a
 * salir. Un modal que interrumpe y reaparece deja de ser una pregunta y pasa a
 * ser un obstáculo.
 *
 * ── Qué pasa al aceptar ─────────────────────────────────────────────────────
 * Tres cosas, en este orden y por este motivo:
 *   1. Se piden las coordenadas al navegador.
 *   2. Se resuelve a qué MUNICIPIO pertenecen (GET /api/gis/municipio-en) y se
 *      guarda en el perfil. Las coordenadas por sí solas no sirven para el
 *      resumen climático, que trabaja por municipio; y el campo del perfil
 *      queda relleno sin que nadie tenga que buscarlo en una lista de 106.
 *   3. El mapa vuela ahí.
 *
 * El paso 2 falla en silencio a propósito: si el municipio no se resuelve —o el
 * guardado no sale— el mapa igual te lleva a donde estás, que es lo que pediste
 * al pulsar. Perder el paso opcional no debe costarte el que sí pediste.
 */
const UbicacionInicialModal = ({ abierto, onCerrar, onUbicacion }) => {
    const [pidiendo, setPidiendo] = useState(false);

    const aceptar = async () => {
        setPidiendo(true);
        try {
            const permiso = await pedirPermiso();
            if (permiso !== ESTADO.CONCEDIDO) {
                avisoError('Sin ubicación. El mapa se abre en el estado; puedes buscar tu terreno.');
                onCerrar();
                return;
            }
            const punto = await ubicacionActual();
            if (!punto) {
                avisoError('No se pudo leer tu ubicación. El mapa se abre en el estado.');
                onCerrar();
                return;
            }
            const [lng, lat] = punto;

            // Municipio y perfil: si algo de esto falla, no se interrumpe el
            // viaje al punto (ver la cabecera).
            try {
                const { municipio } = await apiFetch(`/api/gis/municipio-en?lat=${lat}&lng=${lng}`);
                if (municipio?.nombre) {
                    await apiFetch('/api/auth/me', {
                        method: 'PATCH',
                        body: JSON.stringify({ municipio: municipio.nombre }),
                    });
                    avisoOk(`Listo, estás en ${municipio.nombre}.`);
                } else {
                    avisoOk('Ubicación activada.');
                }
            } catch {
                avisoOk('Ubicación activada.');
            }

            onUbicacion([lng, lat]);
            onCerrar();
        } finally {
            setPidiendo(false);
        }
    };

    return (
        <IonModal
            className="ubic-inicial"
            isOpen={abierto}
            // Sin `backdropDismiss`: se responde con uno de los dos botones. No
            // por insistencia — es que cerrar por fuera dejaría el modal sin
            // saber si fue un "no" o un toque sin querer, y como no vuelve a
            // salir, un toque perdido te quitaría la opción para siempre.
            backdropDismiss={false}
            onDidDismiss={onCerrar}
        >
            <div className="ubic-inicial__cuerpo">
                <span className="ubic-inicial__ic">
                    <IonIcon icon={mapOutline} aria-hidden="true" />
                </span>
                <h2 className="ubic-inicial__titulo">¿Dónde está tu parcela?</h2>
                <p className="ubic-inicial__texto">
                    Con tu ubicación el mapa abre donde estás, en vez de sobre
                    Yucatán entero. También rellena tu municipio en el perfil,
                    que es lo que usamos para el resumen del clima de tu zona.
                </p>
                <p className="ubic-inicial__nota">
                    Cada propuesta de riego usa el clima de su propia parcela,
                    no el de tu municipio.
                </p>
                <div className="ubic-inicial__acciones">
                    <IonButton expand="block" disabled={pidiendo} onClick={aceptar}>
                        {pidiendo
                            ? <IonSpinner name="dots" />
                            : <><IonIcon slot="start" icon={locateOutline} />Usar mi ubicación</>}
                    </IonButton>
                    <IonButton expand="block" fill="clear" disabled={pidiendo} onClick={onCerrar}>
                        Prefiero buscarla en el mapa
                    </IonButton>
                </div>
            </div>
        </IonModal>
    );
};

export default UbicacionInicialModal;
