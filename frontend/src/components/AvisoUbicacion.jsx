import { useState } from 'react';
import {
    IonCard, IonCardContent, IonButton, IonIcon, IonSpinner,
} from '@ionic/react';
import { locateOutline, closeOutline, informationCircleOutline } from 'ionicons/icons';
import usePermisoUbicacion from '../hooks/usePermisoUbicacion';
import { instruccionesParaActivar, ESTADO, esNativo } from '../utils/permisoUbicacion';
import { avisoOk, avisoError } from '../utils/avisos';
import './AvisoUbicacion.css';
import { useLocation } from 'react-router-dom';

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
// Quién ya dijo "ahora no". En `localStorage` y no en el estado del
// componente: la tarjeta se monta de nuevo en cada visita a la pantalla, así
// que un estado local la hacía reaparecer una y otra vez aunque acabaras de
// descartarla. Reportado: "no veo que sea persistente en las demás visitas".
//
// No es para siempre: se guarda CUÁNDO se descartó y vuelve a ofrecerse pasada
// una semana. Quien dijo "ahora no" no dijo "nunca", y sin ubicación el mapa se
// abre en el estado entero cada vez, que es peor servicio.
// Dónde tiene sentido pedir la ubicación: solo donde CAMBIA lo que se ve.
//   · Mis Parcelas — desde ahí se traza una parcela nueva.
//   · Mi Resumen   — la pestaña de clima es la de tu zona.
//   · Mi perfil    — ahí vive el campo de municipio.
// En el mapa NO: ahí hay un modal propio que interrumpe, porque la ubicación
// decide lo primero que ves (UbicacionInicialModal.jsx). Y en Administración
// tampoco: no cambia nada de lo que se muestra, y un permiso pedido sin un para
// qué visible es la forma más rápida de que alguien diga que no — un "no" que
// en el navegador queda pegado al sitio y ya solo se deshace desde los ajustes.
const RUTAS_CON_AVISO = ['/parcelas', '/miresumen', '/perfil'];

const CLAVE_POSPUESTO = 'simdes:ubicacion-pospuesta';
const DIAS_SILENCIO = 7;

function estaPospuesto() {
    try {
        const t = Number(localStorage.getItem(CLAVE_POSPUESTO));
        return Number.isFinite(t) && Date.now() - t < DIAS_SILENCIO * 864e5;
    } catch {
        return false;
    }
}

const AvisoUbicacion = () => {
    const { pathname } = useLocation();
    const { estado, pidiendo, pedir, revisar } = usePermisoUbicacion();
    const [oculto, setOculto] = useState(estaPospuesto);
    // Fase de salida: la tarjeta sigue montada mientras se encoge, y solo
    // entonces se desmonta. Sin esto no hay nada que animar — desaparecer del
    // árbol es instantáneo por definición.
    const [saliendo, setSaliendo] = useState(false);

    const posponer = () => {
        try {
            localStorage.setItem(CLAVE_POSPUESTO, String(Date.now()));
        } catch { /* modo privado: al menos se oculta en esta sesión */ }
        setSaliendo(true);
        setTimeout(() => setOculto(true), 320); // el mismo tiempo que la transición
    };

    // `null` = todavía consultando. Nada de esqueletos aquí: es una tarjeta
    // que puede no hacer falta, y enseñar un hueco que a lo mejor
    // desaparece es peor que no enseñar nada.
    // Comparación en minúsculas: las rutas del router mezclan mayúsculas
    // ('/Parcelas') y escribirlas dos veces con distinta caja es un fallo que
    // no avisa, solo deja de aparecer.
    const enRuta = RUTAS_CON_AVISO.includes(pathname.toLowerCase());
    if (!enRuta || estado === null || estado === ESTADO.CONCEDIDO || oculto) return null;

    const envoltorio = `aviso-ubicacion${saliendo ? ' aviso-ubicacion--saliendo' : ''}`;

    // Permiso dado pero sin posición. Es un estado REAL y frecuente —bajo techo,
    // o con el GPS recién encendido— y se me quedó sin actualizar al rehacer el
    // resto de la tarjeta: seguía usando `IonLabel`/`IonNote`, que ya no se
    // importan, y reventaba el componente entero con "IonLabel is not defined"
    // justo al conceder la ubicación. Ahora usa el mismo marcado que los demás.
    if (estado === ESTADO.SIN_SENAL) {
        return (
            <div className={envoltorio}>
            <IonCard className="lq-enter">
                <IonCardContent>
                    <p className="aviso-ubicacion__titulo">
                        No se pudo tomar tu ubicación
                    </p>
                    <p className="aviso-ubicacion__cuerpo">
                        El permiso está dado, pero el aparato no dio posición.
                        Suele pasar bajo techo o con el GPS recién encendido.
                    </p>
                    <div className="aviso-ubicacion__acciones">
                        <IonButton size="small" fill="outline" onClick={revisar}>
                            <IonIcon slot="start" icon={locateOutline} />
                            Intentar otra vez
                        </IonButton>
                        <IonButton size="small" fill="clear" onClick={posponer}>
                            Ahora no
                        </IonButton>
                    </div>
                </IonCardContent>
            </IonCard>
            </div>
        );
    }

    if (estado === ESTADO.NO_DISPONIBLE) {
        return (
            <div className={envoltorio}>
            <IonCard className="lq-enter">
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
            </div>
        );
    }

    if (estado === ESTADO.DENEGADO) {
        const { titulo, pasos } = instruccionesParaActivar();
        return (
            <div className={envoltorio}>
            <IonCard className="lq-enter">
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
                        <IonButton size="small" fill="clear" onClick={posponer}>
                            <IonIcon slot="start" icon={closeOutline} />
                            Ahora no
                        </IonButton>
                    </div>
                </IonCardContent>
            </IonCard>
            </div>
        );
    }

    // ESTADO.PREGUNTAR: aquí sí tiene sentido un botón, porque el diálogo
    // del sistema va a salir de verdad.
    return (
        <div className={envoltorio}>
        <IonCard className="lq-enter">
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
                        if (r === ESTADO.CONCEDIDO) {
                            avisoOk('Ubicación activada');
                        } else if (r === ESTADO.DENEGADO) {
                            // No es un error de la app: es una respuesta del
                            // usuario. La tarjeta de abajo ya explica cómo
                            // cambiarla, así que aquí no hace falta un aviso
                            // rojo encima diciendo lo mismo.
                            avisoOk('Sin ubicación. Abajo te digo cómo activarla.');
                        } else if (r === ESTADO.SIN_SENAL) {
                            // Dijo que sí y el aparato no dio posición. Eso NO
                            // es un permiso denegado y no se arregla en los
                            // ajustes: se arregla saliendo o esperando.
                            avisoError('No se pudo tomar tu ubicación. Prueba '
                                + 'a cielo abierto o inténtalo otra vez.');
                        }
                    }}
                >
                    {pidiendo
                        ? <IonSpinner name="dots" />
                        : <><IonIcon slot="start" icon={locateOutline} />Usar mi ubicación</>}
                </IonButton>
                <IonButton size="small" fill="clear" onClick={posponer}>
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
        </div>
    );
};

export default AvisoUbicacion;
