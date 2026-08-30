import { useState, useEffect, useRef } from 'react';
import {
    IonButton, IonIcon, IonSpinner,
} from '@ionic/react';
import { locateOutline, closeOutline, informationCircleOutline } from 'ionicons/icons';
import usePermisoUbicacion from '../hooks/usePermisoUbicacion';
import { instruccionesParaActivar, ESTADO, esNativo } from '../utils/permisoUbicacion';
import { avisoOk, avisoError } from '../utils/avisos';
import {
    ubicarYGuardarMunicipio, mensajeDeUbicacion, recordarPuntoParaElMapa,
} from '../utils/ubicarUsuario';
import { useAuth } from '../context/AuthContext';
import './AvisoUbicacion.css';
import { useLocation } from 'react-router-dom';
import { useIonRouter } from '@ionic/react';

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
// Dónde tiene sentido pedir la ubicación: solo donde CAMBIA lo que se ve.
//   · Mis Parcelas   — desde ahí se traza una parcela nueva.
//   · Mi Resumen     — la pestaña de clima es la de tu zona.
//   · Mi perfil      — ahí vive el campo de municipio.
//   · Administración — el técnico también tiene municipio, y también le abre
//     el mapa cerca de casa. Estaba fuera con el argumento de que "no cambia
//     nada de lo que se muestra"; y sí cambia, porque quien administra usa la
//     misma aplicación para lo demás. Dejarlo fuera solo conseguía que a un
//     técnico no se le ofreciera nunca.
//
// En el MAPA no: ahí está el control de ubicación del propio mapa, que hace
// lo mismo mejor —enseña dónde estás y sigue tu posición— y no interrumpe.
const RUTAS_CON_AVISO = ['/parcelas', '/miresumen', '/perfil', '/admin'];

// ── SIN marcas guardadas ────────────────────────────────────────────────────
//
// Aquí había un "ahora no" que se apuntaba en el navegador y silenciaba el
// aviso una semana. Estorbaba, y por lo mismo que estorba cualquier copia de
// un estado que ya existe en otro sitio: la verdad de si hace falta pedir la
// ubicación es si el perfil tiene MUNICIPIO, y eso vive en la base. La marca
// contradecía ese dato —seguía callando un aviso que había vuelto a hacer
// falta— y encima había que acordarse de borrarla a mano en cada cambio.
//
// Ahora se mira el dato y ya. "Ahora no" sigue existiendo, pero solo cierra
// la tarjeta EN ESTA VISITA: al volver a entrar, si el municipio sigue sin
// ponerse, el aviso vuelve — porque sigue haciendo falta. Y en cuanto se
// pone, se va solo sin que nadie apunte nada.

const AvisoUbicacion = () => {
    const { pathname } = useLocation();
    const router = useIonRouter();
    const { estado, revisar } = usePermisoUbicacion();
    // El "estoy en ello" es de ESTE botón, no del hook.
    //
    // Venía de `usePermisoUbicacion`, y desde que el botón llama a
    // `ubicarYGuardarMunicipio` —que pide permiso, posición Y municipio— ya
    // no pasa por el hook: la bandera se quedaba siempre en falso y el
    // botón no daba ninguna señal de estar trabajando. Se pulsaba, no pasaba
    // nada visible durante varios segundos, y luego aparecía el aviso.
    const [trabajando, setTrabajando] = useState(false);
    // El último intento se quedó SIN SEÑAL, con el permiso ya dado.
    //
    // Hace falta porque el permiso y la posición son cosas distintas y el
    // hook solo mira el permiso: en cuanto lo concedes dice CONCEDIDO, la
    // tarjeta se da por cumplida y desaparece. Si además no hubo posición
    // —un escritorio sin GPS, o un navegador cuyo servicio de
    // geolocalización no contesta— te quedabas sin municipio Y sin ninguna
    // forma de volver a intentarlo: no había botón en ninguna parte.
    const [sinSenal, setSinSenal] = useState(false);

    // Pedir la ubicación. UNA función y no la misma lógica escrita dentro de
    // cada botón: la piden el de "usar mi ubicación" y el de "intentar otra
    // vez", y tienen que hacer exactamente lo mismo.
    //
    // Hace el MISMO trabajo que el modal del mapa: permiso, posición,
    // municipio y guardado en el perfil. Antes esto solo pedía el permiso,
    // así que conceder la ubicación desde aquí dejaba el municipio tan vacío
    // como estaba.
    const pedirUbicacion = async () => {
        setTrabajando(true);
        let r;
        try {
            r = await ubicarYGuardarMunicipio();
        } finally {
            setTrabajando(false);
        }
        // Permiso dado y sin posición: la tarjeta se queda, con la salida de
        // elegir el municipio a mano. Ver `sinSenal`.
        setSinSenal(r.estado === ESTADO.SIN_SENAL);

        const m = mensajeDeUbicacion(r);
        (m.ok ? avisoOk : avisoError)(m.texto);

        // `revisar` DESPUÉS del aviso: releer el permiso cambia el estado del
        // hook y repinta la tarjeta, y hacerlo antes dejaba el mensaje del
        // resultado peleando con la tarjeta nueva — se veía "no se pudo" y
        // acto seguido que sí.
        revisar();

        // Y NO se navega a ninguna parte. Quien pulsa esto está mirando otra
        // cosa; sacarlo de su pantalla es cobrarle un viaje que no pidió.
        if (r.perfil) actualizarPerfil(r.perfil);
        // Para que el mapa abra AHÍ la próxima vez, en vez de en el encuadre
        // de la visita anterior.
        if (r.punto) recordarPuntoParaElMapa(r.punto);
    };

    // Reintentar es volver a pedir la POSICIÓN, no volver a mirar el permiso:
    // el permiso ya estaba dado, así que `revisar` no cambiaba nada y el
    // botón de "intentar otra vez" no hacía nada visible.
    const reintentar = pedirUbicacion;
    // Para que el municipio recién guardado se vea sin recargar: el perfil
    // está en contexto y otras pantallas lo leen.
    const { actualizarPerfil, perfil } = useAuth();
    // Cerrado en esta visita. No se guarda: ver la nota de arriba.
    const [oculto, setOculto] = useState(false);

    // Fase de salida: la tarjeta sigue montada mientras se encoge, y solo
    // entonces se desmonta. Sin esto no hay nada que animar — desaparecer del
    // árbol es instantáneo por definición.
    const [saliendo, setSaliendo] = useState(false);

    // Quedarse sin municipio vuelve a hacer falta el aviso, y basta con que
    // la tarjeta deje de estar cerrada: no hay ninguna marca que borrar.
    // Solo en la transición de TENER a NO TENER — al arrancar, `perfil` es
    // nulo un instante y eso no es que nadie haya borrado nada.
    const teniaMunicipioRef = useRef(null);
    useEffect(() => {
        const ahora = perfil?.municipio_id ?? null;
        const antes = teniaMunicipioRef.current;
        teniaMunicipioRef.current = ahora;
        if (antes && !ahora) {
            setOculto(false);
            setSaliendo(false);
        }
    }, [perfil?.municipio_id]);

    const posponer = () => {
        setSaliendo(true);
        // El mismo tiempo que la transición: la tarjeta se encoge y solo
        // entonces se desmonta.
        setTimeout(() => setOculto(true), 320);
    };

    // `null` = todavía consultando. Nada de esqueletos aquí: es una tarjeta
    // que puede no hacer falta, y enseñar un hueco que a lo mejor
    // desaparece es peor que no enseñar nada.
    // Comparación en minúsculas: las rutas del router mezclan mayúsculas
    // ('/Parcelas') y escribirlas dos veces con distinta caja es un fallo que
    // no avisa, solo deja de aparecer.
    const enRuta = RUTAS_CON_AVISO.includes(pathname.toLowerCase());
    // ── Cuando ya no hay nada que pedir ────────────────────────────────
    //
    // Esta tarjeta existe para llenar el MUNICIPIO. Si ya está puesto, no
    // tiene nada que ofrecer, y da igual cómo se puso: detectándolo con la
    // ubicación, eligiéndolo a mano en Mi perfil o viniendo ya en la cuenta.
    // Seguía saliendo porque solo miraba el permiso —que puede estar sin
    // conceder aunque el municipio esté relleno— y quedaba pidiendo un dato
    // que el usuario ve escrito dos dedos más abajo.
    const yaHayMunicipio = Boolean(perfil?.municipio_id);

    // Y con el permiso dado tampoco hace falta... salvo que no haya llegado a
    // haber posición. Ver `sinSenal`.
    const cumplido = estado === ESTADO.CONCEDIDO && !sinSenal;

    if (!enRuta || estado === null || yaHayMunicipio || cumplido || oculto) {
        return null;
    }

    const envoltorio = `aviso-ubicacion${saliendo ? ' aviso-ubicacion--saliendo' : ''}`;

    // Permiso dado pero sin posición. Es un estado REAL y frecuente —bajo techo,
    // o con el GPS recién encendido— y se me quedó sin actualizar al rehacer el
    // resto de la tarjeta: seguía usando `IonLabel`/`IonNote`, que ya no se
    // importan, y reventaba el componente entero con "IonLabel is not defined"
    // justo al conceder la ubicación. Ahora usa el mismo marcado que los demás.
    if (estado === ESTADO.SIN_SENAL || sinSenal) {
        return (
            <div className={envoltorio}>
                <div className="aviso-ubicacion__banner lq-enter">
                    <div className="aviso-ubicacion__content">
                        <p className="aviso-ubicacion__titulo">
                            Tu aparato no dio la ubicación
                        </p>
                        <p className="aviso-ubicacion__cuerpo">
                            El permiso está dado, pero no llegó ninguna posición.
                            Pasa bajo techo, con el GPS recién encendido, y en
                            ordenadores sin GPS, que la calculan por red y no
                            siempre lo consiguen.
                        </p>
                        <div className="aviso-ubicacion__acciones">
                            {/* Reintentar de verdad: `revisar` solo vuelve a
                                mirar el PERMISO, que ya estaba dado, así que
                                no cambiaba nada y el botón parecía roto. Lo
                                que hay que reintentar es la POSICIÓN. */}
                            <IonButton
                                size="small"
                                fill="outline"
                                disabled={trabajando}
                                onClick={reintentar}
                            >
                                {trabajando
                                    ? <IonSpinner name="dots" />
                                    : (
                                        <>
                                            <IonIcon slot="start" icon={locateOutline} />
                                            Intentar otra vez
                                        </>
                                    )}
                            </IonButton>
                            {/* Y la salida que no había: elegirlo a mano. Sin
                                esto, quien no consigue señal se queda sin
                                municipio y sin camino para ponerlo. */}
                            <IonButton
                                size="small"
                                fill="clear"
                                onClick={() => router.push('/perfil', 'forward')}
                            >
                                Elegir mi municipio
                            </IonButton>
                            <IonButton size="small" fill="clear" onClick={posponer}>
                                Ahora no
                            </IonButton>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    if (estado === ESTADO.NO_DISPONIBLE) {
        return (
            <div className={envoltorio}>
                <div className="aviso-ubicacion__banner lq-enter">
                    <div className="aviso-ubicacion__content">
                        <p className="aviso-ubicacion__titulo">
                            Este dispositivo no tiene ubicación disponible
                        </p>
                        <p className="aviso-ubicacion__cuerpo">
                            Puedes trazar tus parcelas igual: busca el lugar en el mapa
                            y marca las esquinas a mano.
                        </p>
                    </div>
                </div>
            </div>
        );
    }

    if (estado === ESTADO.DENEGADO) {
        const { titulo, pasos } = instruccionesParaActivar();
        return (
            <div className={envoltorio}>
                <div className="aviso-ubicacion__banner lq-enter">
                    <div className="aviso-ubicacion__content">
                        <p className="aviso-ubicacion__titulo">{titulo}</p>
                        <p className="aviso-ubicacion__cuerpo">
                            La ubicación está bloqueada para SIMDES.
                            {esNativo()
                                ? ' El sistema ya no vuelve a preguntar, así que hay que cambiarlo desde los ajustes.'
                                : ' El navegador recuerda tu respuesta, así que hay que cambiarla desde el candado.'}
                        </p>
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
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className={envoltorio}>
            <div className="aviso-ubicacion__banner lq-enter">
                <div className="aviso-ubicacion__content">
                    {/* El titular preguntaba por la PARCELA, y no es eso:
                        esto sirve para saber en qué municipio estás TÚ. La
                        parcela ya dice dónde está en cuanto se traza, y su
                        clima sale de su propio terreno. */}
                    <p className="aviso-ubicacion__titulo">¿En qué municipio estás?</p>
                    <p className="aviso-ubicacion__cuerpo">
                        Con tu ubicación llenamos tu municipio y el mapa abre cerca de
                        ti, en vez de sobre Yucatán entero. También es la zona de la que
                        te enseñamos los datos climatológicos.
                    </p>
                    <div className="aviso-ubicacion__acciones">
                        <IonButton
                            size="small"
                            disabled={trabajando}
                            onClick={pedirUbicacion}
                        >
                            {trabajando
                                ? <IonSpinner name="dots" />
                                : <><IonIcon slot="start" icon={locateOutline} />Usar mi ubicación</>}
                        </IonButton>
                        <IonButton size="small" fill="clear" onClick={posponer}>
                            Ahora no
                        </IonButton>
                    </div>
                    <p className="aviso-ubicacion__pie">
                        <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                        <span>
                            Puedes seguir sin ella: busca el lugar en el mapa y marca
                            las esquinas a mano.
                        </span>
                    </p>
                </div>
            </div>
        </div>
    );
};

export default AvisoUbicacion;
