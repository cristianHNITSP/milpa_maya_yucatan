import { IonButton, IonIcon, IonProgressBar } from '@ionic/react';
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
        <article className="aviso aviso--doc">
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
            <p className="aviso__cuerpo">
                {/* Mientras trabaja: el paso a paso que publica la bitácora
                    del worker, que incluye "Guardado 7: …" — el recuento de
                    lo que YA está en la base y no se pierde si esto se
                    corta. */}
                {trabajando
                    ? (b.paso || 'Trabajando…')
                    : (b.error || ((nuevos
                        ? `Terminó: ${nuevos} producto${nuevos === 1 ? '' : 's'} nuevo${nuevos === 1 ? '' : 's'} esperando revisión.`
                        : 'Terminó sin encontrar nada nuevo.')
                        // Una consulta por clic: cuál fue y si quedan más.
                        + (typeof b.quedan !== 'number' ? ''
                            : b.quedan > 0
                                ? ` Consulta ${b.consulta} de ${b.consultas}; toca Buscar para seguir.`
                                : ` Se hicieron las ${b.consultas} consultas.`)))}
                {trabajando && nuevos ? (
                    <span className="aviso__pct">{nuevos} guardados</span>
                ) : null}
            </p>
            {trabajando && (
                <IonProgressBar
                    className="aviso__barra"
                    {...(typeof b.progreso === 'number' && b.progreso > 0
                        ? { value: b.progreso / 100 }
                        : { type: 'indeterminate' })}
                />
            )}
            <div className="aviso__acciones">
                {/* Lo pedido: al terminar, llevar a la sección donde quedó
                    el resultado. Va también mientras trabaja: lo ya guardado
                    se puede ir revisando. */}
                <IonButton
                    className="aviso__accion"
                    size="small"
                    fill={trabajando ? 'outline' : 'solid'}
                    onClick={() => onIrA(b)}
                >
                    <IonIcon slot="start" icon={chevronForwardOutline} />
                    Ver en Candidatos
                </IonButton>
                {!trabajando && (
                    <IonButton
                        className="aviso__accion"
                        size="small"
                        fill="clear"
                        color="medium"
                        onClick={() => onQuitar(b.clave)}
                    >
                        <IonIcon slot="start" icon={closeOutline} />
                        Quitar
                    </IonButton>
                )}
            </div>
        </article>
    );
}
