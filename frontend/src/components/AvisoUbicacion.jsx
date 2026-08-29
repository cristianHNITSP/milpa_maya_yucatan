import { useState } from 'react';
import {
    IonCard, IonCardContent, IonButton, IonIcon, IonSpinner,
} from '@ionic/react';
import { locateOutline, closeOutline, informationCircleOutline } from 'ionicons/icons';
import usePermisoUbicacion from '../hooks/usePermisoUbicacion';
import { instruccionesParaActivar, ESTADO, esNativo } from '../utils/permisoUbicacion';
import { avisoOk, avisoError } from '../utils/avisos';
import './AvisoUbicacion.css';

/**
 * Pide la ubicación cuando hace falta, y explica cómo activarla si ya se dijo
 * que no.
 *
 * ── Por qué no se pide nada más abrir la app ────────────────────────────
 *
 * Un diálogo del sistema al arrancar, sin contexto de para qué, es la forma
 * más rápida de que alguien pulse "No permitir". Y ese "no" es caro: en
 * Android e iOS el segundo rechazo equivale a "no volver a preguntar", y en
 * el navegador queda pegado al sitio. Después de eso, ninguna llamada vuelve
 * a abrir el diálogo — el único camino son los ajustes.
 *
 * Por eso esto vive en el MAPA, donde la ubicación tiene un para qué visible
 * ("centrar donde estás", "trazar tu parcela"), y el diálogo lo dispara un
 * toque del usuario, no el montaje del componente.
 *
 * ── Y por qué hay dos mensajes y no uno ─────────────────────────────────
 *
 * "Todavía no ha decidido" y "dijo que no" piden cosas distintas: a la
 * primera se le pregunta con un botón; a la segunda, insistir no hace nada
 * —el sistema ya no abre el diálogo— y lo único útil es decirle dónde
 * cambiarlo. Tratarlos igual deja al usuario pulsando un botón que no
 * responde.
 */
const AvisoUbicacion = () => {
    const { estado, pidiendo, pedir, revisar } = usePermisoUbicacion();
    const [oculto, setOculto] = useState(false);

    // `null` = todavía consultando. Nada de esqueletos aquí: es una tarjeta
    // que puede no hacer falta, y enseñar un hueco que a lo mejor
    // desaparece es peor que no enseñar nada.
    if (estado === null || estado === ESTADO.CONCEDIDO || oculto) return null;

    if (estado === ESTADO.NO_DISPONIBLE) {
        return (
            <IonCard>
                <IonCardContent>
                    <p className="aviso-ubicacion__titulo">
                        Este dispositivo no tiene ubicación disponible
                    </p>
                    <p className="aviso-ubicacion__cuerpo">
                        Puedes trazar tus parcelas igual: busca el lugar en el mapa
                        y marca las esquinas a mano.
                    </p>
                </IonCardContent>
            </IonCard>
        );
    }

    if (estado === ESTADO.DENEGADO) {
        const { titulo, pasos } = instruccionesParaActivar();
        return (
            <IonCard>
                <IonCardContent>
                    <p className="aviso-ubicacion__titulo">{titulo}</p>
                    <p className="aviso-ubicacion__cuerpo">
                        La ubicación está bloqueada para SIMDES.
                        {esNativo()
                            ? ' El sistema ya no vuelve a preguntar, así que hay que cambiarlo desde los ajustes.'
                            : ' El navegador recuerda tu respuesta, así que hay que cambiarla desde el candado.'}
                    </p>
                    {/* `<ol>` de verdad, no una pila de `IonItem`: son
                        instrucciones numeradas, no filas accionables. El número
                        va en una columna propia alineada ARRIBA, que es lo que
                        lo mantiene pegado al comienzo de su frase cuando el
                        texto ocupa dos líneas. */}
                    <ol className="aviso-ubicacion__pasos">
                        {pasos.map((paso) => (
                            <li key={paso} className="aviso-ubicacion__paso">
                                <span>{paso}</span>
                            </li>
                        ))}
                    </ol>
                    <div className="aviso-ubicacion__acciones">
                        <IonButton size="small" fill="outline" onClick={revisar}>
                            <IonIcon slot="start" icon={locateOutline} />
                            Ya lo activé
                        </IonButton>
                        <IonButton size="small" fill="clear" onClick={() => setOculto(true)}>
                            <IonIcon slot="start" icon={closeOutline} />
                            Ahora no
                        </IonButton>
                    </div>
                </IonCardContent>
            </IonCard>
        );
    }

    // ESTADO.PREGUNTAR: aquí sí tiene sentido un botón, porque el diálogo
    // del sistema va a salir de verdad.
    return (
        <IonCard>
            <IonCardContent>
                <p className="aviso-ubicacion__titulo">¿Dónde está tu parcela?</p>
                <p className="aviso-ubicacion__cuerpo">
                    Con tu ubicación el mapa se centra donde estás y no tienes que
                    buscar tu terreno desde el estado entero. Solo se usa aquí, en
                    tu dispositivo.
                </p>
                <div className="aviso-ubicacion__acciones">
                <IonButton
                    size="small"
                    disabled={pidiendo}
                    onClick={async () => {
                        const r = await pedir();
                        if (r === ESTADO.CONCEDIDO) avisoOk('Ubicación activada');
                        else if (r === ESTADO.DENEGADO) {
                            avisoError('Sin ubicación. Abajo te digo cómo activarla.');
                        }
                    }}
                >
                    {pidiendo
                        ? <IonSpinner name="dots" />
                        : <><IonIcon slot="start" icon={locateOutline} />Usar mi ubicación</>}
                </IonButton>
                <IonButton size="small" fill="clear" onClick={() => setOculto(true)}>
                    Ahora no
                </IonButton>
                </div>
                {/* El pie era un `IonItem`, que traía alto mínimo y relleno
                    propios y dejaba el icono centrado contra un texto de dos
                    líneas. Aquí es una rejilla de dos columnas alineadas por
                    arriba. */}
                <p className="aviso-ubicacion__pie">
                    <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                    <span>
                        Puedes seguir sin ella: busca el lugar en el mapa y marca
                        las esquinas a mano.
                    </span>
                </p>
            </IonCardContent>
        </IonCard>
    );
};

export default AvisoUbicacion;
