/**
 * El mini-estado de "Buscar más tiendas", desplegado BAJO la fila.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────
 *
 * La búsqueda tarda segundos: pregunta a los buscadores y luego abre cada
 * resultado uno por uno, y alguno es una ficha en PDF que hay que leer
 * entera. El botón se quedaba en "Buscando…" todo ese rato y al terminar
 * soltaba un número, así que no había forma de distinguir una búsqueda
 * trabajando de una colgada, ni, cuando salía cero, de saber por qué.
 *
 * "No se encontraron tiendas nuevas" no es una respuesta: puede ser que
 * los buscadores no contestaran, que todo lo que salió fuera Amazon (que
 * se excluye a propósito, no por fallo), que las páginas fueran listados
 * en vez de fichas, o que ya conociéramos todas. Son cuatro cosas
 * distintas y cada una se arregla distinto.
 *
 * ── De dónde sale el texto ──────────────────────────────────────────────
 *
 * De ningún sitio de aquí. El paso a paso llega por el bus de eventos
 * (`BUSQUEDA_TIENDAS_PROGRESO`, publicado desde tasks.py) y el recuento
 * del final viene en `BUSQUEDA_TIENDAS_LISTA` (`diagnostico`, armado por
 * `Bitacora.resumen` en scraping/busqueda_abierta.py). Quien conoce la
 * causa es quien la detecta, así que las frases viven allí: este
 * componente solo las coloca.
 *
 * ── Cómo se pinta (§3, §4 y §13 del sistema de diseño) ──────────────────
 *
 * El estado va en CHIPS TINTADOS, nunca en texto de color ni en franjas
 * de acento: §3.1 prohíbe los bordes tonados por estado y la checklist de
 * §13 pide "estados como chips tintados, no texto gris". El aire lo da
 * una superficie hundida (`--surface-sunken`) y un filete `--border-light`,
 * que es como el resto de la app cuelga una nota de su fila.
 *
 * Las listas son `IonList`/`IonItem` y no `<ul>`: §13, "todo lo que Ionic
 * ya resuelve, con `ion-*`".
 *
 * Se usa igual desde la pestaña Catálogo y desde la pestaña Candidatos:
 * por dentro es la MISMA búsqueda, y un botón que se comporta de dos
 * maneras según desde dónde se pulse es un botón distinto.
 */
import { IonIcon } from '@ionic/react';
import { bulbOutline, closeOutline } from 'ionicons/icons';
import CallChip from './bits/CallChip';
import ProgresoTrabajo from './bits/ProgresoTrabajo';

import './EstadoBusquedaTiendas.css';
import { Seccion, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';

/** Una lista de frases del servidor, con la caja que Ionic ya resuelve.
 *
 *  Sin viñeta dibujada a mano: §3.1 va contra los glifos decorativos, y el
 *  sangrado más el tono de `IonNote` ya separan una frase de la siguiente
 *  sin pintar nada. */
const Frases = ({ lineas }) => (
    <Seccion lines="none" className="ebt__lista">
        {lineas.map((linea) => (
            <Renglon key={linea} lines="none" className="ebt__frase">
                <Rotulo className="ion-text-wrap">
                    <Nota>{linea}</Nota>
                </Rotulo>
            </Renglon>
        ))}
    </Seccion>
);

const EstadoBusquedaTiendas = ({
    progreso, diagnostico, error,
    // Qué se está contando: "tienda" (femenino, buscar más tiendas de un
    // producto) o "candidato" (masculino, descubrir productos nuevos de
    // una categoría — ver buscarCandidatosDeCategoria). Mismo componente,
    // mismo bus de eventos (BUSQUEDA_TIENDAS_PROGRESO/LISTA) por dentro —
    // solo cambia el sustantivo del recuento final, así que no vale la
    // pena duplicar el resto.
    sustantivo = 'tienda',
    genero = 'f',
    // Cierra el resultado a mano — no mientras se busca (ahí no hay nada
    // que descartar, solo esperar), solo una vez que ya hay diagnóstico o
    // error. Antes esto se quedaba pegado en pantalla para siempre, sin
    // ninguna forma de quitarlo. Reportado tal cual: "los elementos no se
    // cierran una vez sale, no lo puedo cerrar manualmente". `useBusquedaTiendas.js`
    // ya tenía `limpiar(clave)` para esto — solo faltaba el botón.
    onCerrar,
}) => {
    // Nada que decir todavía: ni se está buscando ni se buscó.
    if (!progreso && !diagnostico && !error) return null;

    const buscando = Boolean(progreso) && !diagnostico && !error;
    const encontrados = diagnostico?.encontrados ?? 0;
    const un = genero === 'f' ? 'Ninguna' : 'Ningún';
    const oa = genero === 'f' ? 'a' : 'o';
    const revisadas = diagnostico?.revisadas ?? 0;
    const pct = Math.min(Math.max(progreso?.progreso ?? 0, 0), 100);

    return (
        <div className="ebt lq-enter" role="status" aria-live="polite">
            {/* Una sola "llamada" de principio a fin (bits/CallChip): en
                curso con su cronómetro, y al acabar, la palomita (con lo que
                se encontró y cuánto tardó) o el fallo. Cierra a mano una vez
                terminada — reportado: "los elementos no se cierran una vez
                sale, no lo puedo cerrar manualmente". */}
            <div className="ebt__linea">
                <CallChip
                    icon="search"
                    name="Búsqueda"
                    status={error ? 'error' : diagnostico ? 'done' : 'running'}
                    argument={error
                        ? 'no terminó'
                        : diagnostico
                            ? (encontrados
                                ? `${encontrados} ${sustantivo}${encontrados === 1 ? '' : 's'} nuev${oa}${encontrados === 1 ? '' : 's'}`
                                : `${un} ${sustantivo} nuev${oa}`)
                            : `${sustantivo}s`}
                />
                {!buscando && onCerrar && (
                    <Boton variante="claro" tam="sm" icono={closeOutline} className="ebt__cerrar" onClick={onCerrar} aria-label="Cerrar" />
                )}
            </div>

            {/* Mientras busca: el paso lo redacta el servidor con el nombre
                real de la tienda que está abriendo, y el porcentaje sale de
                la cuenta REAL de páginas, no de un reloj. */}
            {buscando && <ProgresoTrabajo paso={progreso.paso || 'Buscando'} progreso={pct} porOmision="Buscando" />}

            {error && (
                <p className="ebt__detalle">{error}</p>
            )}

            {diagnostico && (
                <>
                    <p className="ebt__detalle">
                        De {revisadas} página{revisadas === 1 ? '' : 's'}
                        {' '}revisada{revisadas === 1 ? '' : 's'}
                        {/* Búsqueda por categoría: una consulta por clic.
                            Decir cuál fue y si quedan más es lo que evita
                            que "terminó" se lea como "no encontró nada más". */}
                        {typeof diagnostico.quedan === 'number' && (
                            diagnostico.quedan > 0
                                ? `, consulta ${diagnostico.consulta} de ${diagnostico.consultas}; toca Buscar para seguir`
                                : `, las ${diagnostico.consultas} consultas hechas; el próximo Buscar empieza otra vuelta`
                        )}
                        .
                    </p>

                    {/* Qué pasó con lo que se miró. Va SIEMPRE, aunque haya
                        hallazgos: saber que tres de ocho eran listados dice
                        tanto como saber que una sirvió. */}
                    {diagnostico.explicacion?.length > 0 && (
                        <Frases lineas={diagnostico.explicacion} />
                    )}

                    {/* Qué hacer distinto. El servidor solo los manda cuando
                        no se encontró nada: con hallazgos en la mano, una
                        lista de consejos sobra. */}
                    {diagnostico.consejos?.length > 0 && (
                        <div className="ebt__consejos">
                            <div className="ebt__linea">
                                <span className="ident-ic ident-ic--secondary ebt__ic" aria-hidden="true">
                                    <IonIcon icon={bulbOutline} />
                                </span>
                                <Rotulo className="ion-text-wrap">
                                    <strong>Cómo mejorar la búsqueda</strong>
                                </Rotulo>
                            </div>
                            <Frases lineas={diagnostico.consejos} />
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default EstadoBusquedaTiendas;
