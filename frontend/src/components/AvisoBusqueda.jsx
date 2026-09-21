import { IonIcon } from '@ionic/react';
import Boton from './bits/Boton';
import FuseButton from './bits/FuseButton';
import ProgresoTrabajo from './bits/ProgresoTrabajo';
import SpotlightCard from './bits/SpotlightCard';
import { alertCircleOutline, chevronForwardOutline, closeOutline, searchOutline } from 'ionicons/icons';
import MarcaSimdes from './MarcaSimdes';

/**
 * Una búsqueda del bot, como tarjeta de aviso.
 *
 * Vivía dentro de NotificacionesModal (el panel de la campana) y SOLO ahí:
 * la pantalla /notificaciones enseñaba los documentos y nada más, así que
 * una búsqueda en curso se veía en el panel y desaparecía al abrir la
 * pantalla "completa". Reportado tal cual: "esa notificación no sale en la
 * ruta de notificaciones, solo sale en el panel". Misma tarjeta en los dos
 * sitios; lo que cambia es quién la lista.
 *
 * `b` es una entrada de utils/busquedasEnCurso.js. `onIrA` recibe la
 * búsqueda y navega (cada sitio sabe cómo: el panel además se cierra);
 * `onQuitar` la descarta.
 */
export default function AvisoBusqueda({ b, onIrA, onQuitar }) {
    const trabajando = !b.terminadaEn;
    const nuevos = b.nuevos ?? b.diagnostico?.nuevos ?? null;
    return (
        <SpotlightCard as="article" className="aviso aviso--doc">
            <div className="aviso__cabecera">
                <span className="aviso__ic">
                    <IonIcon icon={b.error ? alertCircleOutline : searchOutline} aria-hidden="true" />
                </span>
                <span className="aviso__app">
                    <MarcaSimdes />
                    <span className="aviso__categoria">Catálogo</span>
                </span>
                {trabajando && <span className="aviso__nuevo">En curso</span>}
            </div>
            <p className="aviso__titulo">{b.titulo}</p>
            {/* Mientras trabaja: el paso a paso que publica la bitácora del
                worker (bits/ProgresoTrabajo), que incluye "Guardado 7: …" —
                el recuento de lo que YA está en la base y no se pierde si
                esto se corta. Sin porcentaje conocido, el aro gira sin cifra. */}
            {trabajando ? (
                <ProgresoTrabajo
                    paso={b.paso}
                    porOmision="Trabajando"
                    progreso={typeof b.progreso === 'number' && b.progreso > 0 ? b.progreso : null}
                    extra={nuevos ? `${nuevos} guardados` : null}
                />
            ) : (
                <p className="aviso__cuerpo">
                    {b.error || ((nuevos
                        ? `Terminó: ${nuevos} producto${nuevos === 1 ? '' : 's'} nuevo${nuevos === 1 ? '' : 's'} esperando revisión.`
                        : 'Terminó sin encontrar nada nuevo.')
                        // Una consulta por clic: cuál fue y si quedan más.
                        + (typeof b.quedan !== 'number' ? ''
                            : b.quedan > 0
                                ? ` Consulta ${b.consulta} de ${b.consultas}; toca Buscar para seguir.`
                                : ` Se hicieron las ${b.consultas} consultas.`))}
                </p>
            )}
            <div className="aviso__acciones">
                {/* Lo pedido: al terminar, llevar a la sección donde quedó
                    el resultado. Va también mientras trabaja: lo ya guardado
                    se puede ir revisando. */}
                <Boton
                    tam="sm"
                    variante={trabajando ? 'secundario' : 'principal'}
                    iconoFin={chevronForwardOutline}
                    onClick={() => onIrA(b)}
                >
                    Ver en Candidatos
                </Boton>
                {/* Quitar el aviso con mecha (bits/FuseButton): se arma,
                    da unos segundos para deshacer, y entonces se va. */}
                {!trabajando && (
                    <FuseButton
                        size="sm"
                        icon={closeOutline}
                        label="Quitar"
                        doneLabel="Quitado"
                        aria-label="Quitar este aviso"
                        onCommit={() => onQuitar(b.clave)}
                    />
                )}
            </div>
        </SpotlightCard>
    );
}
