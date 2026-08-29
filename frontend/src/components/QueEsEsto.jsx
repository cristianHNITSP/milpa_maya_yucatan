import { useState } from 'react';
import {
    IonButton, IonIcon, IonModal, IonHeader, IonToolbar, IonTitle,
    IonButtons, IonContent, IonLabel, IonNote,
} from '@ionic/react';
import { helpCircleOutline, close } from 'ionicons/icons';
import { explicacionDe } from '../data/explicaciones';

/**
 * "¿Qué es esto?" — la explicación de un término, a un toque.
 *
 * ── Por qué existe ──────────────────────────────────────────────────────
 *
 * La propuesta está llena de palabras que no significan nada para quien no
 * las calculó: "carga dinámica total", "HSP", "sectores", "kWp". Explicarlas
 * en el propio renglón haría la pantalla ilegible, y no explicarlas deja al
 * agricultor mirando cifras que no puede juzgar — que es tanto como no
 * dárselas.
 *
 * El nombre técnico NO se esconde: es el que va a ver en la ficha del equipo
 * y el que va a usar su técnico. Quitarlo no enseña, solo aplaza el momento
 * de tropezarse con él. Lo que se añade es la puerta para entenderlo.
 *
 * ── Por qué el texto vive en `data/explicaciones.js` ────────────────────
 *
 * Porque son textos, no lógica: quien mejor puede corregir cómo se explica
 * la CDT es un agrónomo, y no debería tener que abrir un componente de React
 * para hacerlo.
 */
const QueEsEsto = ({ clave, tamano = 'small' }) => {
    const [abierto, setAbierto] = useState(false);
    const info = explicacionDe(clave);

    // Sin explicación no se enseña el botón: una ayuda que se abre vacía es
    // peor que no ofrecerla.
    if (!info) return null;

    return (
        <>
            <IonButton
                fill="clear"
                size={tamano}
                onClick={(e) => { e.stopPropagation(); setAbierto(true); }}
                aria-label={`Qué es ${info.titulo}`}
            >
                <IonIcon slot="icon-only" icon={helpCircleOutline} color="medium" />
            </IonButton>

            {/* Hoja y no popover: en un teléfono el popover queda apretado
                contra el borde y el texto sale en columna de cinco palabras.
                `breakpoints` la deja a media pantalla, que es lo que ocupa
                una explicación de tres frases. */}
            <IonModal
                isOpen={abierto}
                onDidDismiss={() => setAbierto(false)}
                breakpoints={[0, 0.5, 0.9]}
                initialBreakpoint={0.5}
            >
                <IonHeader>
                    <IonToolbar>
                        <IonTitle>{info.titulo}</IonTitle>
                        <IonButtons slot="end">
                            <IonButton onClick={() => setAbierto(false)}>
                                <IonIcon slot="icon-only" icon={close} />
                            </IonButton>
                        </IonButtons>
                    </IonToolbar>
                </IonHeader>
                <IonContent className="ion-padding">
                    <IonLabel className="ion-text-wrap">
                        <p style={{ fontSize: '1.02rem' }}>{info.quees}</p>
                        <p style={{ marginTop: 14 }}>
                            <strong>Para qué sirve saberlo</strong>
                        </p>
                        <p>{info.porque}</p>
                        {info.ejemplo && (
                            <>
                                <p style={{ marginTop: 14 }}><strong>Por ejemplo</strong></p>
                                <IonNote className="ion-text-wrap">{info.ejemplo}</IonNote>
                            </>
                        )}
                    </IonLabel>
                </IonContent>
            </IonModal>
        </>
    );
};

export default QueEsEsto;
