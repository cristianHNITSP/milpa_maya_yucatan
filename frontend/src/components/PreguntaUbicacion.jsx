import { useEffect, useId, useState } from 'react';
import { IonModal, IonIcon } from '@ionic/react';
import { locateOutline, navigateOutline, partlySunnyOutline, createOutline, shieldCheckmarkOutline } from 'ionicons/icons';
import Boton from './bits/Boton';
import { useAuth } from '../context/AuthContext';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { ESTADO, consultarPermiso } from '../utils/permisoUbicacion';
import { ubicarYGuardarMunicipio, rechazarUbicacion, mensajeDeUbicacion } from '../utils/ubicarUsuario';
import { avisoOk, avisoError } from '../utils/avisos';
import './ui/AvisoModal.css';
import './PreguntaUbicacion.css';

/**
 * La pregunta de la ubicación, en el MAPA GRANDE y una sola vez.
 *
 * ── Por qué aquí y así ───────────────────────────────────────────────────
 * Convive con el banner de components/AvisoUbicacion.jsx (Mis parcelas, Mi
 * resumen, Mi perfil, Administración), que se cierra solo por esta visita.
 * Esta hoja es la pregunta firme: su "No, gracias" queda en la cuenta y
 * calla a los dos, en todos los aparatos. Pedido: "un modal en el mapa
 * grande, y si le doy que no ahí ya no vuelve a salir".
 *
 * El mapa es donde la ubicación tiene un para qué visible, y el diálogo del
 * sistema lo dispara un toque del usuario (un "no permitir" a ciegas es caro:
 * el navegador y el sistema lo recuerdan y ya no vuelven a preguntar).
 *
 * ── Cuándo sale ──────────────────────────────────────────────────────────
 *   · Solo si nunca se decidió (`perfil.ubicacion_decision` vacío). La
 *     decisión vive en la CUENTA: "No, gracias" vale en todos sus aparatos.
 *   · Solo si el permiso está POR PREGUNTAR. Si ya está concedido no hace
 *     falta preguntar nada (el mapa guarda la posición en silencio, ver
 *     MapPage.jsx); si está bloqueado, preguntar no serviría de nada.
 *   · No encima de otra hoja abierta, y un momento después de que el mapa se
 *     vea: primero el mapa, luego la pregunta.
 */
const ESPERA_MS = 1400;

export default function PreguntaUbicacion({ mapaListo, onPunto }) {
    // Invitado incluido: su decisión y su punto pasan a su cuenta al registrarse.
    const { perfilSesion: perfil, actualizarPerfil } = useAuth();
    const { isMobile } = useBreakpoint();
    const [abierta, setAbierta] = useState(false);
    const [trabajando, setTrabajando] = useState(false);
    const [sinSenal, setSinSenal] = useState(false);
    const idTitulo = useId();

    const pendiente = Boolean(perfil) && !perfil.ubicacion_decision && !perfil.ubicacion;
    useEffect(() => {
        if (!pendiente || !mapaListo) return undefined;
        let vivo = true;
        const reloj = setTimeout(async () => {
            if (!vivo || document.querySelector('ion-modal.show-modal')) return;
            if (await consultarPermiso() !== ESTADO.PREGUNTAR) return;
            if (vivo) setAbierta(true);
        }, ESPERA_MS);
        return () => { vivo = false; clearTimeout(reloj); };
    }, [pendiente, mapaListo]);

    const compartir = async () => {
        setTrabajando(true);
        let r;
        try {
            r = await ubicarYGuardarMunicipio();
        } finally {
            setTrabajando(false);
        }
        if (r.estado === ESTADO.SIN_SENAL) { setSinSenal(true); return; }
        if (r.estado === ESTADO.CONCEDIDO) {
            if (r.perfil) actualizarPerfil(r.perfil);
            if (r.punto) onPunto?.(r.punto);
            // Sin guardar no se apunta ninguna decisión: la hoja vuelve a
            // ofrecerse en otra visita.
            const m = mensajeDeUbicacion(r);
            (m.ok ? avisoOk : avisoError)(m.texto);
            setAbierta(false);
            return;
        }
        // Dijo que no en el diálogo del sistema: eso ES su respuesta. Se
        // guarda para no volver a preguntar.
        const u = await rechazarUbicacion();
        if (u) actualizarPerfil(u);
        avisoError('Sin ubicación. Cuando quieras, actívala con el botón de ubicación del mapa.');
        setAbierta(false);
    };

    const rechazar = async () => {
        setAbierta(false);
        const u = await rechazarUbicacion();
        if (u) actualizarPerfil(u);
    };

    const cuerpo = (
        <div className="empty aviso-hoja pregunta-ubicacion__cuerpo">
            <span className="empty__ic ident-ic--primary">
                <IonIcon icon={locateOutline} aria-hidden="true" />
            </span>
            <h3 className="empty__title" id={idTitulo}>
                {sinSenal ? 'Tu aparato no dio la ubicación' : '¿Te ubicamos en el mapa?'}
            </h3>
            {sinSenal ? (
                <p className="empty__sub">
                    El permiso está dado, pero no llegó ninguna posición. Bajo techo o en
                    un ordenador sin GPS pasa a menudo. Prueba otra vez al aire libre.
                </p>
            ) : (
                <>
                    <p className="empty__sub">No es obligatorio. Con tu ubicación:</p>
                    <ul className="pregunta-ubicacion__lista">
                        <li><IonIcon icon={navigateOutline} aria-hidden="true" />El mapa abre donde estás, en cualquier dispositivo.</li>
                        <li><IonIcon icon={partlySunnyOutline} aria-hidden="true" />Tu municipio se llena solo, y el clima es el de tu zona.</li>
                        <li><IonIcon icon={createOutline} aria-hidden="true" />Marcas tu parcela empezando sobre tu terreno.</li>
                    </ul>
                    <p className="pregunta-ubicacion__nota">
                        <IonIcon icon={shieldCheckmarkOutline} aria-hidden="true" />
                        Se guarda solo en tu cuenta. La actualizas cuando quieras con el botón de ubicación del mapa.
                    </p>
                </>
            )}
            <div className="pregunta-ubicacion__acciones">
                <Boton icono={locateOutline} cargando={trabajando} disabled={trabajando} onClick={compartir}>
                    {sinSenal ? 'Intentar otra vez' : 'Compartir mi ubicación'}
                </Boton>
                <Boton variante="claro" disabled={trabajando} onClick={rechazar}>
                    No, gracias
                </Boton>
            </div>
        </div>
    );

    return (
        <IonModal
            isOpen={abierta}
            onDidDismiss={() => setAbierta(false)}
            className={`aviso-modal pregunta-ubicacion${isMobile ? ' aviso-modal--auto' : ''}`}
            aria-labelledby={idTitulo}
            // Ver AvisoModal.jsx: sin esto el arrastre de la hoja pelea con el
            // desplazamiento de su contenido.
            expandToScroll={false}
            // Mide lo que su contenido (ver ui/AvisoModal.jsx): con un 0.72
            // fijo, a letra grande había que desplazar para ver los botones.
            breakpoints={isMobile ? [0, 1] : undefined}
            initialBreakpoint={isMobile ? 1 : undefined}
            style={!isMobile ? { '--width': '24rem', '--height': 'auto' } : undefined}
        >
            {/* NO va en IonContent: con `--height: auto` (escritorio y
                teléfono) el diálogo necesita un hijo con alto propio, y
                IonContent no lo tiene; medía 0 px y solo se veía el fondo
                oscuro (reportado: "se pone oscura pero no se abre"). Igual
                que ui/AvisoModal.jsx. */}
            {cuerpo}
        </IonModal>
    );
}
