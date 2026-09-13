import { useEffect, useState } from 'react';
import {
    IonList, IonListHeader, IonLabel, IonItem, IonNote,
    IonRadioGroup, IonRadio, IonSkeletonText,
} from '@ionic/react';
import { separacionesPreset } from '../utils/separacionesPreset';

/**
 * Cada cuánto trae goteros la manguera — el OTRO eje del goteo.
 *
 * ── Por qué es una pregunta aparte y no la misma ────────────────────────
 *
 * En goteo hay dos separaciones y no son intercambiables:
 *
 *   · entre CINTAS  — de una manguera a la siguiente. De ahí sale qué
 *     parte del suelo se moja y cuántos metros de cinta hay que comprar.
 *     Se pregunta en el detalle de la parcela (`RiegoMedidoPanel`).
 *   · entre GOTEROS — de un gotero al siguiente a lo largo de la MISMA
 *     manguera. De ahí sale el caudal por metro, que dimensiona la bomba.
 *     Es esta.
 *
 * Si se preguntaran juntas, una respuesta a la pregunta equivocada rompería
 * las dos cosas a la vez sin que nada avisara: una separación de cintas
 * metida aquí triplicaría el caudal por metro, y al revés daría una
 * fracción mojada de 1.0 —"se riega todo"— más 2.5 veces la cinta de más.
 * Por eso son dos preguntas, dos listas y dos columnas en la base.
 *
 * ── Por qué SE PUEDE dejar sin contestar ────────────────────────────────
 *
 * Porque es un dato de la manguera que se va a comprar, y quien todavía no
 * la tiene no puede saberlo. Sin respuesta se sigue usando el supuesto de
 * siempre (3.33 L/h por metro) y la propuesta lo dice. Obligar aquí sería
 * pedirle a alguien que invente un dato para poder seguir.
 *
 * Los textos NO viven aquí: salen de `como_se_reconoce` en la tabla, igual
 * que las texturas de suelo, para que se puedan corregir desde el panel de
 * administración sin desplegar.
 */
const PasoSeparacionGoteros = ({ valor, onCambio }) => {
    const [opciones, setOpciones] = useState(null);

    useEffect(() => {
        let vivo = true;
        separacionesPreset('entre_goteros')
            .then((o) => { if (vivo) setOpciones(o); })
            .catch(() => { if (vivo) setOpciones([]); });
        return () => { vivo = false; };
    }, []);

    // Sin catálogo no se pinta una pregunta vacía: se calla, y el cálculo
    // sigue con su supuesto como hasta ahora.
    if (opciones !== null && opciones.length === 0) return null;

    return (
        <IonList className="alta-parcela__lista">
            <IonListHeader>
                <IonLabel>¿Cada cuánto trae goteros tu manguera?</IonLabel>
            </IonListHeader>
            <IonItem lines="none">
                <IonLabel className="ion-text-wrap">
                    <IonNote>
                        Cuenta los goteros que hay en un metro de manguera. De
                        esto depende cuánta agua entrega y, con ella, el tamaño
                        de la bomba. Si todavía no la compras, sáltalo.
                    </IonNote>
                </IonLabel>
            </IonItem>

            {opciones === null ? (
                <IonItem lines="none">
                    <IonLabel>
                        <IonSkeletonText animated style={{ width: '45%', height: 14 }} />
                        <IonSkeletonText animated style={{ width: '80%', height: 11 }} />
                    </IonLabel>
                </IonItem>
            ) : (
                <IonRadioGroup
                    value={valor ?? null}
                    onIonChange={(e) => onCambio(e.detail.value)}
                >
                    {opciones.map((o) => (
                        <IonItem key={o.id} lines="full">
                            <IonRadio value={o.id} justify="start" labelPlacement="end">
                                <IonLabel className="ion-text-wrap">
                                    <h3>{o.nombre}</h3>
                                    <IonNote>{o.como_se_reconoce}</IonNote>
                                </IonLabel>
                            </IonRadio>
                        </IonItem>
                    ))}
                    {/* Poder DESDECIRSE. Sin esta opción, el primer toque en
                        un radio es irreversible sin recargar, y quien se
                        equivocó de fila se queda con un dato que no quería. */}
                    <IonItem lines="none">
                        <IonRadio value={null} justify="start" labelPlacement="end">
                            <IonLabel className="ion-text-wrap">
                                <h3>Todavía no lo sé</h3>
                                <IonNote>
                                    Se usa el supuesto de la cinta más común y la
                                    propuesta lo dice.
                                </IonNote>
                            </IonLabel>
                        </IonRadio>
                    </IonItem>
                </IonRadioGroup>
            )}
        </IonList>
    );
};

export default PasoSeparacionGoteros;
