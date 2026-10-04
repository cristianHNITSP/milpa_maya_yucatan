import { useState } from 'react';
import { IonIcon } from '@ionic/react';
import Boton from './bits/Boton';
import SlideCommit from './bits/SlideCommit';
import SpotlightCard from './bits/SpotlightCard';
import BorderGlow from './bits/BorderGlow';
import { documentTextOutline } from 'ionicons/icons';
import { IconoDescarga, IconoRegenerar } from './bits/IconosVivos';
import { cuando, peso } from '../utils/formatoAviso';
import { descargarReporte, solicitarReporte } from '../utils/reportes';
import { avisoError } from '../utils/avisos';
import { ETIQUETA_ESCENARIO } from '../utils/escenarios';
import ProgresoTrabajo from './bits/ProgresoTrabajo';

/**
 * Un documento en la lista de avisos.
 *
 * Estaba escrito dentro del panel de notificaciones. Se saca porque ahora hay
 * DOS sitios donde se enseña lo mismo —el panel, con los últimos, y la
 * pantalla completa, con todos paginados— y una tarjeta copiada en dos
 * lugares es una tarjeta que acaba viéndose distinta en cada uno.
 */
const AvisoDocumento = ({ a, onRegenerado, onDescargado = null }) => {
    // Cuál de las dos acciones está en marcha, para desactivar las dos y
    // enseñar el giro en la que se pulsó. Dos toques seguidos en "volver a
    // generar" encolan dos tareas y salen dos documentos iguales.
    const [ocupado, setOcupado] = useState(null);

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

    // ── El proyecto que lo generó ya no está ────────────────────────────
    //
    // Se puede borrar un proyecto conservando sus documentos: el documento es
    // lo que el agricultor se llevó y el proyecto es el borrador que lo
    // produjo (ver la migración `c9d4a1e70b53`). Cuando eso pasa, el
    // documento se queda sin `proyecto_id`.
    //
    // Sigue descargándose: el archivo está en disco y es el mismo. Lo que no
    // se puede es volver a generarlo, porque no hay con qué. Y hace falta
    // DECIRLO: el botón de "Volver a generar" ya se escondía solo con la
    // guarda de `proyecto_id`, pero desaparecer sin explicación se lee como
    // que la pantalla está incompleta.
    const huerfano = listo && a.proyecto_id == null;

    return (
        <SpotlightCard as="article" className={`aviso aviso--doc${a.leido ? ' aviso--leido' : ''}`}>
            {/* Sin leer: el filo luminoso (BorderGlow) lo recorre y se queda
                hasta que se lee. */}
            <BorderGlow encendido={!a.leido} />
            <div className="aviso__cabecera">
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

            {/* Qué versión es. Un proyecto puede tener varios documentos
                —uno por cada vez que se vuelve a generar— y sin número la
                lista enseña entradas idénticas: mismo título, misma parcela,
                y ninguna forma de saber cuál es la última. Solo a partir de
                la segunda: poner "v1" en el único que hay es ruido. */}
            {a.version > 1 && (
                <span className="aviso__version">v{a.version}</span>
            )}

            {/* CON QUÉ SUPUESTOS. Se puede pedir el documento prudente y el
                optimista a la vez, y salen dos entradas con el mismo título
                y la misma parcela: la única diferencia estaba dentro del
                PDF. En la lista se veían como "v1" y "v2", que dice cuál es
                más nuevo pero no cuál es cuál. Reportado tal cual.

                El dato ya viajaba (`Reporte.escenario`), solo que nadie lo
                pintaba. Los documentos técnicos y de resumen no son de
                ningún escenario y ahí no se pone nada. */}
            {/* DE QUÉ ZONA. Una parcela con varias zonas puede pedir un
                documento por zona además del de toda la parcela; sin esto
                salían como v2, v3, v4 del mismo título. */}
            {a.zona_numero != null && (
                <span className="aviso__escenario">{`Zona ${a.zona_numero}`}</span>
            )}

            {a.escenario && ETIQUETA_ESCENARIO[a.escenario] && (
                <span className="aviso__escenario">
                    {ETIQUETA_ESCENARIO[a.escenario]}
                </span>
            )}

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

            {huerfano && (
                <p className="aviso__huerfano">
                    El proyecto que generó este documento ya no existe. Se
                    puede descargar, pero no volver a generar.
                </p>
            )}

            {/* Mientras se genera: por dónde va y cuánto lleva. Un
                "generando…" que no cambia en veinte segundos se lee como
                colgado. */}
            {!listo && !fallo && (
                <ProgresoTrabajo paso={a.paso} progreso={a.progreso} />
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

            {/* ── Dos acciones, y ninguna muda ─────────────────────────
                Un BOTÓN y no la tarjeta entera: antes se descargaba tocando
                en cualquier parte del aviso, con una flechita en la esquina
                como única pista.

                Y con su error a la vista. `descargarReporte` LANZA cuando el
                archivo ya no está —un documento borrado, un servidor
                reiniciado—, el `onClick` no lo recogía, y una promesa
                rechazada sin manejar no se ve por ningún sitio: el botón se
                quedaba pulsado sin hacer nada. Se reportó como "congelado", y
                era eso.

                "Volver a generar" existe porque el documento se puede perder
                aunque el proyecto siga: descargar y volver a pedirlo son dos
                cosas distintas y merecen dos botones. */}
            <div className="aviso__acciones">
                {listo && (
                    // Los dos de esta fila a 34 px ("sm"), como pidió el
                    // usuario: antes este era chico y "Volver a generar"
                    // mediano (42 con ratón, 44 al tacto), dos alturas en la
                    // misma fila. Descargar es la acción a la que se viene:
                    // la única principal.
                    <Boton
                        tam="sm"
                        icono={<IconoDescarga />}
                        cargando={ocupado === 'descargando'}
                        disabled={Boolean(ocupado)}
                        onClick={async () => {
                            setOcupado('descargando');
                            try {
                                await descargarReporte(a.id, a.titulo);
                                // Descargado: quien lo enseña en una hoja
                                // (la campana) la cierra — lo que se vino a
                                // hacer ya está hecho.
                                onDescargado?.();
                            } catch (e) {
                                avisoError(e, 'No se pudo descargar el documento.');
                            } finally {
                                setOcupado(null);
                            }
                        }}
                    >
                        Descargar
                    </Boton>
                )}

                {/* También cuando falló: si no se pudo generar, lo que hace
                    falta es justamente volver a intentarlo. */}
                {/* Volver a generar re-encola el documento en el servidor:
                    un gesto deliberado (bits/SlideCommit), no un toque que
                    se escapa. `forzar`: sin él el backend devolvía el
                    documento vivo sin encolar nada (200 `reutilizado`). */}
                {/* Solo si su proyecto sigue vivo: al recalcular la parcela
                    el viejo se borra y regenerarlo acababa en "Proyecto no
                    encontrado" (backend: `proyecto_vigente`). */}
                {(listo || fallo) && a.proyecto_id != null && a.proyecto_vigente !== false && (
                    <SlideCommit
                        className="aviso__deslizar"
                        // Secundario: rehacer el documento es la otra
                        // opción, no la principal (dos sólidos juntos no
                        // dicen cuál importa). 34 px y radio 11, los del
                        // botón chico de al lado; al tacto, el deslizador
                        // con la misma altura.
                        tam="sm"
                        variante="secundario"
                        iconoBoton={<IconoRegenerar />}
                        height={34}
                        radius={11}
                        radius={14}
                        label="Desliza para volver a generar"
                        doneLabel="Se está generando de nuevo"
                        errorLabel="No se pudo volver a pedir"
                        disabled={Boolean(ocupado)}
                        onConfirm={async () => {
                            setOcupado('generando');
                            try {
                                await solicitarReporte(a.proyecto_id, { forzar: true });
                                onRegenerado?.();
                            } catch (e) {
                                avisoError(e, 'No se pudo volver a pedir el documento.');
                                throw e;
                            } finally {
                                setOcupado(null);
                            }
                        }}
                    />
                )}
            </div>
        </SpotlightCard>
    );
};

export default AvisoDocumento;
