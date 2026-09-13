import { useState, useRef, useEffect } from 'react';
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSearchbar,
    IonList,
    IonItem,
    IonLabel,
    IonNote,
    IonSpinner,
} from '@ionic/react';
import { close, locationOutline, businessOutline, starOutline, timeOutline, trashOutline } from 'ionicons/icons';
import { buscarLugar } from '../utils/buscarLugar';
import { obtenerRecientes, agregarReciente, borrarRecientes } from '../utils/busquedasRecientes';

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
const MapaBuscadorModal = ({ isOpen, onDidDismiss, onSeleccionar }) => {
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
            const lista = await buscarLugar(consulta, controlador.signal);
            if (controlador.signal.aborted) return; // se escribió otra letra mientras tanto
            setResultados(lista);
            setSinResultados(lista.length === 0);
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
        <IonModal isOpen={isOpen} onDidDismiss={onDidDismiss}>
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Buscar lugar</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={onDidDismiss}>
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
                <IonToolbar>
                    {/* `debounce={0}` a propósito: ya se hace debounce A MANO
                        más abajo (DEBOUNCE_MS), porque hace falta cancelar la
                        petición de Nominatim en vuelo con AbortController, no
                        solo retrasar el setState — el debounce nativo de
                        IonSearchbar (ver DescargasRelieveModal, que sí lo usa
                        tal cual) solo sirve cuando filtrar es síncrono/local. */}
                    <IonSearchbar
                        ref={searchbarRef}
                        value={texto}
                        onIonInput={(e) => setTexto(e.detail.value ?? '')}
                        placeholder="Municipio, pueblo, comisaría o coordenadas..."
                        debounce={0}
                    />
                </IonToolbar>
            </IonHeader>

            <IonContent>
                {/* Recientes: solo con el campo vacío — en cuanto hay texto,
                    manda la búsqueda en curso (spinner/resultados/"sin
                    resultados"), nunca los dos a la vez. */}
                {!buscando && texto.trim().length === 0 && recientes.length > 0 && (
                    <IonList inset>
                        {/* Sin `ion-no-padding`: esa clase le quita al item TODO el
                            relleno, incluido el de arranque, y el rótulo quedaba
                            pegado al filo de la tarjeta —casi desbordándose,
                            reportado con captura— mientras las filas de debajo sí
                            respetaban el margen. Se veía torcido justo donde una
                            cabecera tiene que alinear con lo que encabeza. */}
                        <IonItem lines="full">
                            <IonLabel color="medium">Recientes</IonLabel>
                            <IonButton fill="clear" size="small" onClick={limpiarRecientes}>
                                <IonIcon slot="icon-only" icon={trashOutline} aria-label="Borrar recientes" />
                            </IonButton>
                        </IonItem>
                        {recientes.map((r, i) => (
                            <IonItem
                                key={`${r.nombre}-${r.lat}-${r.lng}`}
                                button
                                detail={false}
                                lines={i === recientes.length - 1 ? 'none' : 'full'}
                                onClick={() => elegir(r)}
                            >
                                <IonIcon slot="start" icon={timeOutline} color="medium" aria-hidden="true" />
                                <IonLabel>
                                    {r.nombre}
                                    {r.capital ? (
                                        <IonNote className="prefs-hint">Capital del estado</IonNote>
                                    ) : r.tipo === 'municipio' ? (
                                        <IonNote className="prefs-hint">Municipio</IonNote>
                                    ) : r.tipo === 'coordenadas' && (
                                        <IonNote className="prefs-hint">Coordenadas</IonNote>
                                    )}
                                </IonLabel>
                            </IonItem>
                        ))}
                    </IonList>
                )}

                {buscando && (
                    <div className="ion-text-center ion-padding">
                        <IonSpinner name="dots" />
                    </div>
                )}

                {!buscando && resultados.length > 0 && (
                    <IonList inset>
                        {resultados.map((r, i) => (
                            <IonItem
                                key={`${r.nombre}-${r.lat}-${r.lng}`}
                                button
                                detail={false}
                                lines={i === resultados.length - 1 ? 'none' : 'full'}
                                onClick={() => elegir(r)}
                            >
                                <IonIcon
                                    slot="start"
                                    icon={r.capital ? starOutline : (r.tipo === 'municipio' ? businessOutline : locationOutline)}
                                    color={r.capital ? 'primary' : 'medium'}
                                    aria-hidden="true"
                                />
                                <IonLabel>
                                    {r.nombre}
                                    {/* Mérida es capital del estado, no "un municipio
                                        más" — reportado como confuso verla con la
                                        misma etiqueta que cualquier comisaría (ver
                                        utils/buscarLugar.js, único caso especial). */}
                                    {r.capital ? (
                                        <IonNote className="prefs-hint">Capital del estado</IonNote>
                                    ) : r.tipo === 'municipio' ? (
                                        <IonNote className="prefs-hint">Municipio</IonNote>
                                    ) : r.tipo === 'coordenadas' && (
                                        <IonNote className="prefs-hint">Coordenadas</IonNote>
                                    )}
                                </IonLabel>
                            </IonItem>
                        ))}
                    </IonList>
                )}

                {!buscando && sinResultados && (
                    <p className="ion-text-center ion-padding" style={{ color: 'var(--text-muted)' }}>
                        Sin resultados para «{texto.trim()}»
                    </p>
                )}
            </IonContent>
        </IonModal>
    );
};

export default MapaBuscadorModal;
