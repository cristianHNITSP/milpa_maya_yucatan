import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import {
    IonList, IonListHeader, IonLabel, IonItem, IonNote, IonIcon,
    IonButton, IonSpinner, IonSelect, IonSelectOption,
} from '@ionic/react';
import { waterOutline, bulbOutline, checkmarkCircleOutline } from 'ionicons/icons';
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
    const metodoParcelaId = parcela?.metodo_riego_id ?? null;
    const nombreMetodo = (id) =>
        metodosRiego.find((m) => m.id === id)?.nombre ?? 'el método de la parcela';
    const nombreMetodoParcela = nombreMetodo(metodoParcelaId).toLowerCase();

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

    const guardar = async () => {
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

    const usados = new Set(cultivos.map(
        (c) => porCultivo[String(c.cultivo_id)] ?? metodoParcelaId));
    const esMixta = usados.size > 1;

    const bloqueado = asentado && !abierto;

    // El estado vacío va DESPUÉS de los hooks: salir antes deja de llamarlos
    // en ese render, y React exige que sean siempre los mismos y en el mismo
    // orden. Lo cazó el linter al añadir `useImperativeHandle`.
    //
    // Lo que el pie del modal puede pedirle. Ver RiegoMedidoPanel.
    useImperativeHandle(ref, () => ({
        nombre: 'Riego por cultivo',
        hayQueGuardar: !bloqueado && hayCambio,
        guardar,
    }), [bloqueado, hayCambio, porCultivo]);

    // Lo decidido, en una frase. Bloquear un campo sin decir qué valor tiene
    // dentro solo estorba: hay que poder leerlo sin desbloquear nada.
    const resumenElegido = esMixta
        ? cultivos
            .map((c) => `${c.nombre}: `
                + nombreMetodo(porCultivo[String(c.cultivo_id)] ?? metodoParcelaId)
                    .toLowerCase())
            .join('. ')
        : `Todo por ${nombreMetodoParcela}`;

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
                        <p>Toda la parcela se riega por {nombreMetodoParcela}.</p>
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

            {bloqueado && (
                <AjusteAsentado
                    resumen={<h3>{resumenElegido}</h3>}
                    onAbrir={() => setAbierto(true)}
                />
            )}

            <IonItem lines="none">
                <IonLabel className="ion-text-wrap">
                    <IonNote>
                        Tu parcela se riega por{' '}
                        <strong>{nombreMetodoParcela}</strong>. Aquí puedes
                        poner otro método a un cultivo concreto —el maíz por
                        aspersión y la calabaza por goteo, por ejemplo— sin
                        dejar de ser un solo sistema: se riega por turnos y
                        cada turno usa un método, así que la bomba entrega la
                        presión que toca en cada uno.
                        {esMixta && ' Regar por turnos separados tarda más.'}
                    </IonNote>
                </IonLabel>
            </IonItem>

            {/* Dónde el método elegido no le conviene al cultivo, con el
                motivo. No bloquea nada: es para decidir a sabiendas. */}
            {avisos.map((a) => (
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
            ))}

            {cultivos.map((c) => {
                const clave = String(c.cultivo_id);
                const elegido = porCultivo[clave] ?? null;
                return (
                    <IonItem key={clave}>
                        <IonIcon slot="start" icon={waterOutline} color="primary" />
                        <IonSelect
                            label={c.nombre}
                            labelPlacement="stacked"
                            disabled={bloqueado}
                            /* El valor nulo NO es "sin riego": es "el mismo
                               que el resto de la parcela".

                               Decía "Como la parcela (Goteo)", y así no se
                               entiende: parece que "la parcela" sea una
                               opción más y el paréntesis, una aclaración de
                               qué es. Se dice entero — "El mismo de la
                               parcela: goteo" — que es una frase, no una
                               etiqueta con una nota al margen. */
                            placeholder={`El mismo de la parcela: ${nombreMetodoParcela}`}
                            cancelText="Cancelar"
                            okText="Aceptar"
                            value={elegido}
                            onIonChange={(e) => setPorCultivo((p) => ({
                                ...p, [clave]: e.detail.value,
                            }))}
                        >
                            <IonSelectOption value={null}>
                                El mismo de la parcela: {nombreMetodoParcela}
                            </IonSelectOption>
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
