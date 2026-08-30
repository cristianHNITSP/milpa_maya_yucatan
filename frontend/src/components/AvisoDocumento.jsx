import { IonIcon, IonButton, IonProgressBar } from '@ionic/react';
import { documentTextOutline, downloadOutline } from 'ionicons/icons';
import { cuando, peso } from '../utils/formatoAviso';
import { descargarReporte } from '../utils/reportes';

/**
 * Un documento en la lista de avisos.
 *
 * Estaba escrito dentro del panel de notificaciones. Se saca porque ahora hay
 * DOS sitios donde se enseña lo mismo —el panel, con los últimos, y la
 * pantalla completa, con todos paginados— y una tarjeta copiada en dos
 * lugares es una tarjeta que acaba viéndose distinta en cada uno.
 */
const AvisoDocumento = ({ a }) => {
    const listo = a.estado === 'listo';
    const fallo = a.estado === 'error';
    const cuandoTexto = cuando(a.generado_en ?? a.created_at);
    const pesoTexto = peso(a.tamano_bytes);
    // De qué parcela es. Sin esto el aviso decía "Tu propuesta está lista" y
    // nada más: con varias parcelas no había forma de saber de cuál era el
    // documento que se iba a bajar.
    const deQuien = a.parcela_nombre
        ?? a.proyecto
        ?? (a.parcela_id ? `Parcela ${a.parcela_id}` : null);

    return (
        <article className={`aviso aviso--doc${a.leido ? ' aviso--leido' : ''}`}>
            <div className="aviso__cab">
                <span className="aviso__ic">
                    <IonIcon icon={documentTextOutline} aria-hidden="true" />
                </span>
                <span className="aviso__app">
                    SIMDES<span className="aviso__categoria">Reportes</span>
                </span>
                {!a.leido && <span className="aviso__nuevo">Nuevo</span>}
            </div>

            <p className="aviso__titulo">
                {listo && 'Tu propuesta está lista'}
                {!listo && !fallo && 'Preparando tu propuesta'}
                {fallo && 'No se pudo generar la propuesta'}
            </p>

            {/* A QUÉ parcela pertenece, con su número. El nombre lo reconoce
                el agricultor; el número es el que sirve para pedir ayuda. */}
            {deQuien && (
                <p className="aviso__de">
                    {deQuien}
                    {a.parcela_id != null && (
                        <span className="aviso__num">#{a.parcela_id}</span>
                    )}
                </p>
            )}

            {/* Mientras se genera: por dónde va y cuánto lleva. Un
                "generando…" que no cambia en veinte segundos se lee como
                colgado. */}
            {!listo && !fallo && (
                <>
                    <p className="aviso__cuerpo">
                        {a.paso ? `${a.paso}…` : 'Generando el documento…'}
                        <span className="aviso__pct">{a.progreso ?? 0} %</span>
                    </p>
                    <IonProgressBar
                        className="aviso__barra"
                        value={Math.min(1, (a.progreso ?? 0) / 100)}
                    />
                </>
            )}

            {fallo && (
                <p className="aviso__cuerpo">
                    Se puede volver a pedir desde la parcela.
                </p>
            )}

            {/* Cuándo quedó listo y cuánto pesa: lo que se mira antes de
                bajar un archivo. */}
            {listo && (cuandoTexto || pesoTexto) && (
                <p className="aviso__meta">
                    {[cuandoTexto, pesoTexto, 'PDF'].filter(Boolean).join(', ')}
                </p>
            )}

            {/* Un BOTÓN, no la tarjeta entera. Antes se descargaba tocando en
                cualquier parte del aviso, con una flechita en la esquina como
                única pista: no se veía que fuera pulsable, y quien quería solo
                leerlo se bajaba un PDF sin querer. */}
            {listo && (
                <IonButton
                    className="aviso__accion"
                    size="small"
                    fill="solid"
                    onClick={() => descargarReporte(a.id, a.titulo)}
                >
                    <IonIcon slot="start" icon={downloadOutline} />
                    Descargar
                </IonButton>
            )}
        </article>
    );
};

export default AvisoDocumento;
