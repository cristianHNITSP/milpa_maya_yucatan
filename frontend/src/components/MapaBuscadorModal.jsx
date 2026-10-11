import { useState, useRef, useEffect } from 'react';
import { IonModal, IonIcon, IonContent, IonSearchbar } from '@ionic/react';
import { close, locationOutline, businessOutline, starOutline, timeOutline, trashOutline, storefrontOutline } from 'ionicons/icons';
import { buscarLugar } from '../utils/buscarLugar';
import { obtenerRecientes, agregarReciente, borrarRecientes } from '../utils/busquedasRecientes';
import LatticeLoader from './bits/LatticeLoader';
import { Seccion, Renglon, Rotulo, Nota } from './bits/Seccion';
import Boton from './bits/Boton';
import Cabecera from './bits/Cabecera';
import Mascota from './Mascota';
import './MapaBuscadorModal.css';

// Cuánto se espera tras la última tecla antes de disparar la búsqueda. Un
// municipio se resuelve local e instantáneo (utils/buscarLugar.js), pero la
// mitad de las búsquedas terminan tirando de Nominatim (pueblos/comisarías),
// que es una API pública de terceros con su propio límite de uso — no tiene
// sentido pedirle una petición por cada tecla.
const DEBOUNCE_MS = 350;

/**
 * Buscador de lugares del mapa (municipio, pueblo, comisaría — ver
 * utils/buscarLugar.js). Se abre desde el botón de lupa de la columna de
 * controles del mapa (components/MapView.jsx, BuscadorControl) — mismo
 * patrón que DescargasRelieveModal: el botón vive en
 * MapView, el panel lo pinta este IonModal.
 *
 * `onSeleccionar({ lng, lat, nombre })` — quien llama (pages/MapPage.jsx)
 * decide qué hacer con eso (volar la cámara ahí); este componente no toca
 * el mapa directamente.
 */
// `guiado`: con la guía del trazo corriendo, la mascota dice DENTRO del
// buscador qué hacer en cada momento (pedido: "el asistente no enseña a usar
// el buscador, cómo usarlo y qué hacer"). La capa de la guía no se pone
// encima: en el teléfono el buscador es la pantalla entera y taparía la lista.
const MapaBuscadorModal = ({ isOpen, onDidDismiss, onSeleccionar, centro, guiado = false }) => {
    const [texto, setTexto] = useState('');
    const [resultados, setResultados] = useState([]);
    const [buscando, setBuscando] = useState(false);
    // undefined = aún no se buscó nada; true/false = si la última búsqueda
    // terminada dio resultados — distingue "recién abierto" de "no hay nada
    // que coincida", mismo criterio que ChipLugar en CoordinateChips.jsx.
    const [sinResultados, setSinResultados] = useState(undefined);
    // Lazy init (función, no `obtenerRecientes()` a secas): evita leer
    // localStorage en cada render, solo en el primero.
    const [recientes, setRecientes] = useState(obtenerRecientes);

    const temporizadorRef = useRef(null);
    const abortRef = useRef(null);
    const searchbarRef = useRef(null);

    // Se limpia el campo cada vez que el modal se abre — buscar otra vez lo
    // último que ya se buscó no sirve de nada, y arrastrar el texto viejo
    // entre aperturas confunde ("¿por qué ya dice esto si no escribí nada?").
    //
    // Ajuste EN EL RENDER, no en un efecto (patrón que React documenta para
    // "adjusting state when a prop changes"): comparar contra el `isOpen` de
    // la última vuelta y, si acaba de pasar a true, resetear ahí mismo. Un
    // `useEffect` que llama a setState de forma síncrona en su cuerpo (no
    // dentro de un callback async/timeout) dispara un re-render en cascada
    // evitable — es justo lo que este patrón evita.
    const [isOpenAnterior, setIsOpenAnterior] = useState(isOpen);
    if (isOpen !== isOpenAnterior) {
        setIsOpenAnterior(isOpen);
        if (isOpen) {
            setTexto('');
            setResultados([]);
            setSinResultados(undefined);
            // Re-leer por si se eligió un lugar en una apertura anterior de
            // ESTA misma sesión y luego se reabrió el modal — `elegir` ya
            // actualiza `recientes` directo, así que esto es más red de
            // seguridad que necesidad real.
            setRecientes(obtenerRecientes());
        }
    }

    // Foco automático: es un buscador, se abre para escribir de inmediato.
    // Esto sí es un efecto legítimo (interactúa con el DOM vía un método
    // imperativo, no hace setState) — el pequeño retraso es porque IonModal
    // todavía está animando su entrada cuando `isOpen` pasa a true; pedir
    // foco antes de que termine la transición no hace nada en varios
    // navegadores.
    useEffect(() => {
        if (!isOpen) return;
        const t = setTimeout(() => searchbarRef.current?.setFocus(), 300);
        return () => clearTimeout(t);
    }, [isOpen]);

    useEffect(() => {
        clearTimeout(temporizadorRef.current);
        abortRef.current?.abort();

        const consulta = texto.trim();
        // Todo el setState vive DENTRO del callback del temporizador —nunca
        // síncrono en el cuerpo del efecto—, tanto para la búsqueda real
        // como para el caso "se borró el texto": mismo motivo que el
        // comentario de arriba. El plazo 0 para el caso corto no es
        // perceptible (sigue siendo asíncrono, un macrotask), pero mantiene
        // TODO el setState de este efecto en un solo sitio.
        temporizadorRef.current = setTimeout(async () => {
            if (consulta.length < 2) {
                setResultados([]);
                setBuscando(false);
                setSinResultados(undefined);
                return;
            }
            setBuscando(true);
            const controlador = new AbortController();
            abortRef.current = controlador;
            // Lo local se enseña en cuanto está; lo de Photon se suma
            // después (tarda segundos, ver utils/buscarLugar.js).
            const lista = await buscarLugar(consulta, controlador.signal, undefined, {
                cerca: centro?.(),
                // Siempre, aunque venga vacía: si no, quedaría a la vista la
                // lista de la consulta ANTERIOR mientras llega Photon.
                alAvance: (locales) => {
                    if (!controlador.signal.aborted) setResultados(locales);
                },
            });
            if (controlador.signal.aborted) return; // se escribió otra letra mientras tanto
            setResultados(lista);
            // `incompleta`: el buscador externo no respondió. Sin nada que
            // enseñar, se dice eso, no "Sin resultados" (sería mentira).
            setSinResultados(lista.length === 0 ? (lista.incompleta ? 'sin-respuesta' : true) : false);
            setBuscando(false);
        }, consulta.length < 2 ? 0 : DEBOUNCE_MS);

        return () => clearTimeout(temporizadorRef.current);
    }, [texto]);

    const elegir = (lugar) => {
        agregarReciente(lugar);
        onSeleccionar?.(lugar);
        onDidDismiss?.();
    };

    const limpiarRecientes = () => setRecientes(borrarRecientes());

    return (
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss} className="mapa-buscador">
            <Cabecera
                variante="hoja"
                titulo="Buscar lugar"
                fin={<Boton variante="claro" icono={close} onClick={onDidDismiss} aria-label="Cerrar" />}
                debajo={(
                    /* `debounce={0}` a propósito: ya se hace debounce A MANO
                       más abajo (DEBOUNCE_MS), porque hace falta cancelar la
                       petición de Nominatim en vuelo con AbortController, no
                       solo retrasar el setState — el debounce nativo de
                       IonSearchbar (ver DescargasRelieveModal, que sí lo usa
                       tal cual) solo sirve cuando filtrar es síncrono/local. */
                    <IonSearchbar
                        ref={searchbarRef}
                        value={texto}
                        onIonInput={(e) => setTexto(e.detail.value ?? '')}
                        placeholder="Pueblo, colonia, negocio o coordenadas..."
                        debounce={0}
                    />
                )}
            />

            <IonContent>
                {guiado && (
                    <div className="mapa-buscador__guia" role="status">
                        <Mascota animo={sinResultados ? 'pensativo' : resultados.length ? 'feliz' : 'contento'} tam={34} />
                        <p>
                            {buscando && !resultados.length ? 'Buscando…'
                                : resultados.length ? 'Toca el lugar que buscas en la lista y te llevo ahí.'
                                    : sinResultados === 'sin-respuesta' ? 'El buscador no respondió: revisa tu conexión y vuelve a intentarlo.'
                                        : sinResultados ? 'No encontré ese nombre. Prueba con el de tu municipio o el pueblo más cercano.'
                                        : `Escribe arriba tu pueblo, tu comisaría o un negocio cercano (por ejemplo «Tixkokob»). Mientras escribes salen los lugares.${recientes.length ? ' También puedes tocar uno de tus recientes.' : ''}`}
                        </p>
                    </div>
                )}
                {/* Recientes: solo con el campo vacío — en cuanto hay texto,
                    manda la búsqueda en curso (spinner/resultados/"sin
                    resultados"), nunca los dos a la vez. */}
                {!buscando && texto.trim().length === 0 && recientes.length > 0 && (
                    <Seccion>
                        {/* Sin `ion-no-padding`: esa clase le quita al item TODO el
                            relleno, incluido el de arranque, y el rótulo quedaba
                            pegado al filo de la tarjeta —casi desbordándose,
                            reportado con captura— mientras las filas de debajo sí
                            respetaban el margen. Se veía torcido justo donde una
                            cabecera tiene que alinear con lo que encabeza. */}
                        <Renglon lines="full">
                            <Rotulo color="medium">Recientes</Rotulo>
                            <Boton variante="claro" tam="sm" onClick={limpiarRecientes}>
                                <IonIcon slot="icon-only" icon={trashOutline} aria-label="Borrar recientes" />
                            </Boton>
                        </Renglon>
                        {recientes.map((r, i) => (
                            <Renglon
                                key={`${r.nombre}-${r.lat}-${r.lng}`}
                                button
                                detail={false}
                                lines={i === recientes.length - 1 ? 'none' : 'full'}
                                onClick={() => elegir(r)}
                            >
                                <IonIcon slot="start" icon={timeOutline} color="medium" aria-hidden="true" />
                                <Rotulo>
                                    {r.nombre}
                                    {r.capital ? (
                                        <Nota className="prefs-hint">Capital del estado</Nota>
                                    ) : r.tipo === 'municipio' ? (
                                        <Nota className="prefs-hint">Municipio</Nota>
                                    ) : r.tipo === 'coordenadas' ? (
                                        <Nota className="prefs-hint">Coordenadas</Nota>
                                    ) : r.municipio && (
                                        // De qué municipio: hay varias "Papacal".
                                        <Nota className="prefs-hint">{r.municipio}</Nota>
                                    )}
                                </Rotulo>
                            </Renglon>
                        ))}
                    </Seccion>
                )}

                {/* Lo que ya hay se enseña aunque siga buscando: los
                    municipios son instantáneos y Photon tarda segundos. */}
                {resultados.length > 0 && (
                    <Seccion>
                        {resultados.map((r, i) => (
                            <Renglon
                                key={`${r.nombre}-${r.lat}-${r.lng}`}
                                button
                                detail={false}
                                lines={i === resultados.length - 1 ? 'none' : 'full'}
                                onClick={() => elegir(r)}
                            >
                                <IonIcon
                                    slot="start"
                                    icon={r.capital ? starOutline
                                        : r.tipo === 'municipio' ? businessOutline
                                            : r.tipo === 'negocio' ? storefrontOutline : locationOutline}
                                    color={r.capital ? 'primary' : 'medium'}
                                    aria-hidden="true"
                                />
                                <Rotulo>
                                    {r.nombre}
                                    {/* Mérida es capital del estado, no "un municipio
                                        más" — reportado como confuso verla con la
                                        misma etiqueta que cualquier comisaría (ver
                                        utils/buscarLugar.js, único caso especial). */}
                                    {r.capital ? (
                                        <Nota className="prefs-hint">Capital del estado</Nota>
                                    ) : r.tipo === 'municipio' ? (
                                        <Nota className="prefs-hint">Municipio</Nota>
                                    ) : r.tipo === 'coordenadas' ? (
                                        <Nota className="prefs-hint">Coordenadas</Nota>
                                    ) : r.tipo === 'negocio' ? (
                                        // Qué es y dónde: hay muchos "Car Wash".
                                        <Nota className="prefs-hint">
                                            {[r.actividad, r.municipio].filter(Boolean).join(' · ')}
                                        </Nota>
                                    ) : r.municipio && (
                                        <Nota className="prefs-hint">{r.municipio}</Nota>
                                    )}
                                </Rotulo>
                            </Renglon>
                        ))}
                    </Seccion>
                )}

                {buscando && (
                    <div className="ion-text-center ion-padding">
                        <LatticeLoader soloGlifo cellSize={4} label="Cargando" />
                    </div>
                )}

                {!buscando && sinResultados && (
                    <p className="ion-text-center ion-padding" style={{ color: 'var(--text-muted)' }}>
                        {sinResultados === 'sin-respuesta'
                            ? 'El buscador de lugares no respondió a tiempo. Intenta de nuevo en un momento.'
                            : <>Sin resultados para «{texto.trim()}»</>}
                    </p>
                )}
            </IonContent>
        </IonModal>
    );
};

export default MapaBuscadorModal;
