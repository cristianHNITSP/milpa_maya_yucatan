import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import {
    IonList, IonListHeader, IonLabel, IonItem, IonNote, IonIcon,
    IonButton, IonSpinner, IonSelect, IonSelectOption,
} from '@ionic/react';
import { waterOutline, bulbOutline, checkmarkCircleOutline, createOutline } from 'ionicons/icons';
import { avisoOk, avisoError } from '../utils/avisos';
import AjusteAsentado from './AjusteAsentado';
import { actualizarParcelaTrazada } from '../utils/parcelasGuardadas';
import { obtenerCatalogos, onCambioCatalogos } from '../utils/catalogos';

/**
 * Regar cada cultivo como le conviene, sin dejar de ser un solo sistema.
 *
 * ── Por qué se puede ────────────────────────────────────────────────────
 *
 * La parcela tiene UNA bomba, UN arreglo y UNA conducción. Meter dos
 * métodos parece imposible porque cada uno quiere su presión —aspersión
 * 30.00 m, goteo 21.12 m según parcelas.metodo_riego— y una bomba entrega
 * una sola.
 *
 * Se resuelve con lo que el sistema ya hacía por otro motivo: SECTORES.
 * Si un sector nunca mezcla método, cada turno pide solo la presión de su
 * familia de emisores, y la bomba —dimensionada a la mayor— la cubre sin
 * reguladores. El costo es tiempo: regar tarda la suma de los turnos, no
 * el máximo. Es el mismo intercambio que ya se acepta al sectorizar por
 * caudal.
 *
 * ── Lo que cuesta, medido ───────────────────────────────────────────────
 *
 * En la parcela de prueba (0.4 ha de maíz, 0.2 de calabaza):
 *
 *     todo goteo                CDT 43.8 m  η 0.90  6 paneles  $53,348
 *     maíz aspersión + goteo    CDT 53.0 m  η 0.80  8 paneles  $62,689
 *
 * Regar el maíz como le conviene cuesta $9,341 más, porque la aspersión
 * rinde menos (0.75 contra 0.90) y pide más presión. Ese número tiene que
 * estar a la vista: es la decisión que se está tomando.
 *
 * ── Y por qué el aviso va aparte ────────────────────────────────────────
 *
 * El catálogo sabe qué método le conviene a cada cultivo y por qué
 * (`cultivo.metodo_riego_sugerido_id`). Cuando no coincide con lo elegido
 * se dice, con el motivo — pero no se bloquea ni se cambia el cálculo. El
 * agricultor sabe de su tierra más que la tabla; esto solo hace que la
 * decisión sea suya y esté tomada a sabiendas.
 *
 * Sin sugerencia en el catálogo (NULL) no se dice nada: inventar una
 * recomendación agronómica sería peor que callar.
 */
// `forwardRef` por lo mismo que RiegoMedidoPanel: el pie del modal guarda
// este panel sin que tenga que empujar su estado hacia arriba.
const MetodoPorCultivoPanel = forwardRef(({
    parcela, avisos = [], onGuardado, asentado = false, conPie = false,
    // ── Solo lectura: aquí se MIRA, se cambia en el paso 3 del trazado ──
    //
    // El detalle de la parcela lo monta así. La primera vuelta hizo el
    // panel editable con candado (bloqueado con propuesta vigente, abierto
    // a mano), y el usuario lo pidió de otra forma, dos veces, señalando
    // esta lista: "aquí no debe poder cambiar absolutamente nada", y luego
    // "si quiere modificar el método de riego desde aquí debe volver o
    // enviarlo al paso 3 del modal de trazado". Tiene razón de fondo: el
    // método de riego es una entrada del cálculo que se decide con los
    // cultivos delante (paso 3, "Cómo riegas"), y un segundo sitio para
    // cambiarlo es un segundo sitio donde puede quedar distinto.
    //
    // Con `soloLectura` no hay selector ni candado: cada cultivo con su
    // método en texto, los avisos del catálogo, y UN botón que lleva al
    // paso 3 (`onCambiar`). Sin el botón nadie sabría dónde sí se cambia.
    soloLectura = false, onCambiar = null,
    // ¿El modal que contiene este panel está abierto? Hace falta porque el
    // detalle NO se desmonta al cerrarse (`keepContentsMounted`), así que
    // sin esto el candado abierto a mano sobrevivía a cerrar y reabrir
    // —incluso a abrir otra parcela— para siempre. Ver el efecto de más
    // abajo.
    modalAbierto = true,
}, ref) => {
    // Ver components/AjusteAsentado.jsx.
    const [abierto, setAbierto] = useState(false);
    const [metodosRiego, setMetodosRiego] = useState(
        () => obtenerCatalogos().metodosRiego);
    const [porCultivo, setPorCultivo] = useState({});
    const [guardando, setGuardando] = useState(false);

    useEffect(() => onCambioCatalogos(({ metodosRiego: lista }) => {
        setMetodosRiego(lista);
    }), []);

    // Lo guardado, para poder detectar si hubo cambio.
    const guardadoActual = parcela?.overrides_cultivo ?? {};
    const nombreMetodo = (id) => metodosRiego.find((m) => m.id === id)?.nombre ?? null;

    useEffect(() => {
        const inicial = {};
        for (const [cultivoId, o] of Object.entries(guardadoActual)) {
            if (o?.metodo_riego_id != null) inicial[cultivoId] = o.metodo_riego_id;
        }
        setPorCultivo(inicial);
    }, [parcela?.id, JSON.stringify(guardadoActual)]);

    // Los cultivos que de verdad hay en la parcela, con su superficie. Sale
    // del reparto de mecates, no del catálogo entero: ofrecer métodos para
    // un cultivo que no se sembró aquí no tiene sentido.
    const cultivos = parcela?.reparto ?? [];

    // Sin mecates repartidos no hay cultivos a los que asignarles nada, pero
    // DESAPARECER es peor que estar vacío: la sección era invisible y no
    // había forma de enterarse de que el riego mixto existe ni de qué hace

    const hayCambio = cultivos.some((c) => {
        const antes = guardadoActual[String(c.cultivo_id)]?.metodo_riego_id ?? null;
        return (porCultivo[String(c.cultivo_id)] ?? null) !== antes;
    });

    // Sin fallback a la parcela: solo lo que cada cultivo trae puesto.
    // `null` (sin elegir todavía) no cuenta como "un método más" — se
    // descarta, no inflaría `esMixta` con algo que no es real.
    const usados = new Set(
        cultivos.map((c) => porCultivo[String(c.cultivo_id)] ?? null).filter((v) => v != null),
    );
    const esMixta = usados.size > 1;
    const faltanPorElegir = cultivos.some((c) => (porCultivo[String(c.cultivo_id)] ?? null) == null);

    const guardar = async () => {
        // Sin fallback a la parcela ya no hay "lo que no se elige, se
        // hereda" — guardar un cultivo sin método dejaría el mismo hueco
        // que antes se llenaba solo, y el cálculo lo rechazaría después
        // con un error menos claro que este. Mejor pararlo aquí.
        if (faltanPorElegir) {
            avisoError('Falta elegir el método de riego de algún cultivo.');
            return;
        }
        setGuardando(true);
        try {
            const idNumerico = Number(String(parcela.id).split('-').pop());
            // REEMPLAZO TOTAL, como el resto de overrides: se manda el
            // objeto entero conservando lo que ya hubiera (separación,
            // ancho, fecha) para no borrarlo al tocar solo el método.
            const overrides = {};
            for (const c of cultivos) {
                const clave = String(c.cultivo_id);
                const previo = guardadoActual[clave] ?? {};
                const metodo = porCultivo[clave] ?? null;
                const fila = { ...previo, metodo_riego_id: metodo };
                delete fila.cultivo;   // sale del backend, no se manda
                if (fila.separacion_cintas_m != null || fila.ancho_mojado_m != null
                    || fila.fecha_siembra != null || metodo != null) {
                    overrides[clave] = fila;
                }
            }
            await actualizarParcelaTrazada(idNumerico, {
                overrides_cultivo: overrides,
            });
            avisoOk('Riego por cultivo guardado');
            onGuardado?.();
        } catch (e) {
            avisoError(e, 'No se pudo guardar el riego por cultivo.');
        } finally {
            setGuardando(false);
        }
    };

    // ── El candado se vuelve a cerrar SOLO ──────────────────────────────
    //
    // `abierto` es la excepción: el ajuste está asentado pero el usuario
    // pidió cambiarlo y lo confirmó (ver components/AjusteAsentado.jsx).
    // Se ponía a `true` y NUNCA volvía a `false`, y eso convertía una
    // guarda en un pestillo de un solo uso:
    //
    //   · tras guardar y volver a calcular, el ajuste quedaba otra vez
    //     dentro de una propuesta vigente y seguía editable;
    //   · el detalle se monta con `keepContentsMounted` y no se desmonta
    //     nunca tras la primera apertura (MecateCard.jsx), así que cerrar
    //     y reabrir —o abrir OTRA parcela desde la misma tarjeta— tampoco
    //     lo cerraba.
    //
    // Reportado señalando esta lista: "aquí no debe poder cambiar
    // absolutamente nada". Con una propuesta vigente en pantalla, no debe.
    //
    // Se cierra cuando vuelve a haber algo que proteger (`asentado` pasa a
    // cierto: se acaba de calcular o de guardar) y cuando el modal se
    // cierra o cambia de parcela.
    useEffect(() => {
        if (asentado || !modalAbierto) setAbierto(false);
    }, [asentado, modalAbierto, parcela?.id]);

    const bloqueado = soloLectura || (asentado && !abierto);

    // El estado vacío va DESPUÉS de los hooks: salir antes deja de llamarlos
    // en ese render, y React exige que sean siempre los mismos y en el mismo
    // orden. Lo cazó el linter al añadir `useImperativeHandle`.
    //
    // Lo que el pie del modal puede pedirle. Ver RiegoMedidoPanel.
    useImperativeHandle(ref, () => ({
        nombre: 'Riego por cultivo',
        // `|| faltanPorElegir`: un cultivo recién pintado, sin elegir
        // todavía, no aparece como "cambio" en `hayCambio` (null contra
        // null no difiere) — sin esto el pie saltaba directo a "Calcular"
        // en vez de pedir primero "Guardar los cambios", y el cultivo se
        // quedaba sin método sin que nadie lo notara hasta que el cálculo
        // (o el guardado de OTRO panel, con reemplazo total) lo dejara
        // fuera. Reportado tal cual: "seleccioné dos cultivos [...] llegó
        // el de maíz, pero no el del frijol".
        hayQueGuardar: !bloqueado && (hayCambio || faltanPorElegir),
        guardar,
    }), [bloqueado, hayCambio, faltanPorElegir, porCultivo]);

    // Nombre para mostrar de un método por id, con un texto honesto (no
    // uno que se cite a sí mismo) cuando no hay ninguno que resolver —
    // pasa de verdad: un cultivo puede no tener método asignado todavía.
    const nombreOSinDefinir = (id) => (id == null ? null : nombreMetodo(id)?.toLowerCase())
        ?? 'sin método definido';

    // Lo decidido, en una frase. Bloquear un campo sin decir qué valor tiene
    // dentro solo estorba: hay que poder leerlo sin desbloquear nada.
    const resumenElegido = (esMixta || faltanPorElegir)
        ? cultivos
            .map((c) => `${c.nombre}: `
                + nombreOSinDefinir(porCultivo[String(c.cultivo_id)] ?? null))
            .join('. ')
        : `Todo por ${nombreOSinDefinir([...usados][0] ?? null)}`;

    // falta para poder usarlo. Se queda, y dice qué falta.
    if (!cultivos.length) {
        return (
            <IonList inset>
                <IonListHeader>
                    <IonLabel>Riego por cultivo</IonLabel>
                </IonListHeader>
                <IonItem lines="none">
                    <IonIcon slot="start" icon={waterOutline} color="medium" />
                    <IonLabel className="ion-text-wrap">
                        {/* Sin "toda la parcela se riega por X": la parcela ya no
                            tiene un método propio que reportar, es
                            geometría. Sin mecates pintados no hay a quién
                            asignárselo todavía. */}
                        <p>
                            Tu parcela todavía no tiene ningún cultivo
                            asignado, así que no hay a qué asignarle un
                            método de riego.
                        </p>
                        <IonNote>
                            Para regar cada cultivo distinto —por ejemplo el maíz
                            por aspersión y la calabaza por goteo— primero hay
                            que repartir los mecates: edita la parcela y pinta
                            qué se siembra en cada uno.
                        </IonNote>
                    </IonLabel>
                </IonItem>
            </IonList>
        );
    }

    return (
        <IonList inset>
            <IonListHeader>
                <IonLabel>Riego por cultivo</IonLabel>
            </IonListHeader>

            {bloqueado && !soloLectura && (
                <AjusteAsentado
                    resumen={<h3>{resumenElegido}</h3>}
                    onAbrir={() => setAbierto(true)}
                />
            )}

            <IonItem lines="none">
                <IonLabel className="ion-text-wrap">
                    <IonNote>
                        Cada cultivo tiene su propio método de riego, el maíz
                        por aspersión y la calabaza por goteo, por ejemplo,
                        sin dejar de ser un solo sistema: se riega por
                        turnos y cada turno usa un método, así que la bomba
                        entrega la presión que toca en cada uno.
                        {esMixta && ' Regar por turnos separados tarda más.'}
                        {faltanPorElegir && ' Falta elegir el método de algún cultivo.'}
                    </IonNote>
                </IonLabel>
            </IonItem>

            {/* Dónde el método elegido no le conviene al cultivo, con el
                motivo. No bloquea nada: es para decidir a sabiendas. */}
            {avisos.map((a) => (String(a.tipo || '').startsWith('emisor_')
                // Un emisor del catálogo que no se propone: porque pide MÁS
                // presión que la de diseño (`emisor_fuera_de_presion`) o
                // porque su ficha no trae la presión
                // (`emisor_sin_presion_en_ficha`). El backend lo aparta y
                // redacta el mensaje (brain.py::emisores_a_la_presion).
                ? (
                    <IonItem key={`presion-${a.producto}`} lines="none">
                        <IonIcon slot="start" icon={bulbOutline} color="medium" />
                        <IonLabel className="ion-text-wrap">
                            <p>{a.mensaje}</p>
                            {a.tipo === 'emisor_fuera_de_presion' ? (
                                <IonNote>
                                    Su ficha pide {a.presion_ficha_m} m; el sistema se dimensiona a{' '}
                                    {a.presion_diseno_m} m, la presión que comparten los demás emisores.
                                </IonNote>
                            ) : (
                                <IonNote>
                                    Captura su presión de operación en el catálogo (de la ficha del fabricante) para que vuelva a proponerse.
                                </IonNote>
                            )}
                        </IonLabel>
                    </IonItem>
                ) : (
                    <IonItem key={`aviso-${a.cultivo_id}`} lines="none">
                        <IonIcon slot="start" icon={bulbOutline} color="warning" />
                        <IonLabel className="ion-text-wrap">
                            <p>
                                <strong>{a.cultivo}</strong> se regaría por{' '}
                                {a.usa}, y le iría mejor por {a.sugerido}.
                            </p>
                            {a.motivo && <IonNote>{a.motivo}</IonNote>}
                        </IonLabel>
                    </IonItem>
                )
            ))}

            {cultivos.map((c) => {
                const clave = String(c.cultivo_id);
                // Ya no hay "heredar de la parcela": un método de riego no
                // está atado a la parcela, cada cultivo trae el suyo desde
                // que se pinta. Reportado tal cual: "no hay un método base
                // por parcela [...] un método de riego no está asociado a
                // una parcela". `null` aquí es SIN ELEGIR TODAVÍA, no un
                // valor válido — por eso no aparece como opción en la
                // lista, y `guardar()` bloquea si se queda así.
                const elegido = porCultivo[clave] ?? null;
                if (soloLectura) {
                    return (
                        <IonItem key={clave} lines="none">
                            <IonIcon slot="start" icon={waterOutline} color="primary" />
                            <IonLabel className="ion-text-wrap">
                                <h3>{c.nombre}</h3>
                                <p>{elegido == null ? 'Sin método elegido' : `Por ${nombreOSinDefinir(elegido)}`}</p>
                            </IonLabel>
                            <IonNote slot="end">
                                {c.area_ha != null ? `${c.area_ha.toFixed(2)} ha` : ''}
                            </IonNote>
                        </IonItem>
                    );
                }
                return (
                    <IonItem key={clave}>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <IonSelect
                            label={c.nombre}
                            labelPlacement="stacked"
                            disabled={bloqueado}
                            placeholder="Elige un método para este cultivo"
                            cancelText="Cancelar"
                            okText="Aceptar"
                            value={elegido}
                            onIonChange={(e) => setPorCultivo((p) => ({
                                ...p, [clave]: e.detail.value,
                            }))}
                        >
                            {metodosRiego.map((m) => (
                                <IonSelectOption key={m.id} value={m.id}>
                                    {m.nombre}
                                </IonSelectOption>
                            ))}
                        </IonSelect>
                        <IonNote slot="end">
                            {c.area_ha != null ? `${c.area_ha.toFixed(2)} ha` : ''}
                        </IonNote>
                    </IonItem>
                );
            })}

            {esMixta && (
                <IonItem lines="none">
                    <IonIcon slot="start" icon={checkmarkCircleOutline} color="medium" />
                    <IonLabel className="ion-text-wrap">
                        <IonNote>
                            Con dos métodos la bomba se dimensiona a la presión
                            mayor y la eficiencia baja a la media de los dos
                            pesada por superficie. Vuelve a dimensionar para ver
                            cuánto cambia.
                        </IonNote>
                    </IonLabel>
                </IonItem>
            )}

            {soloLectura && onCambiar && (
                <IonItem lines="none">
                    <IonButton fill="outline" size="small" onClick={onCambiar}>
                        <IonIcon slot="start" icon={createOutline} />
                        Cambiar en el paso 3 del trazado
                    </IonButton>
                    <IonLabel className="ion-text-wrap" style={{ marginInlineStart: 12 }}>
                        <IonNote>
                            El método se elige con los cultivos delante, en
                            «Cómo riegas». Al cambiarlo hay que volver a
                            dimensionar.
                        </IonNote>
                    </IonLabel>
                </IonItem>
            )}

            {/* Sin botón propio cuando hay pie. Ver RiegoMedidoPanel. */}
            {!bloqueado && !conPie && (
                <IonItem lines="none">
                    <IonButton
                        slot="end"
                        size="small"
                        disabled={!hayCambio || guardando}
                        onClick={guardar}
                    >
                        {guardando ? <IonSpinner name="dots" /> : 'Guardar'}
                    </IonButton>
                </IonItem>
            )}
        </IonList>
    );
});

MetodoPorCultivoPanel.displayName = 'MetodoPorCultivoPanel';

export default MetodoPorCultivoPanel;
