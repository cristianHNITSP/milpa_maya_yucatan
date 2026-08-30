import { IonIcon, IonButton, IonGrid, IonRow, IonCol } from '@ionic/react';
import { leafOutline, addOutline } from 'ionicons/icons';
import MecateCard from './MecateCard';
import './Mecates.css';

// Lista de parcelas. Entra escalonada (lq-stagger: cada card se enfoca con un
// pequeño retardo, sin translate — §11). Estado vacío con el patrón .empty (§9).
const Mecates = ({
    parcelas = [], onCrear,
    // Selección masiva (ver MiParcelasPage.jsx): con `seleccionActiva` cada
    // tarjeta enseña su casilla. Pasan de largo hasta MecateCard, que es
    // quien de verdad la dibuja.
    seleccionActiva = false, estaSeleccionada, onAlternarSeleccion,
}) => {
    if (parcelas.length === 0) {
        return (
            <div className="empty lq-enter">
                <span className="empty__ic">
                    <IonIcon icon={leafOutline} aria-hidden="true" />
                </span>
                <h3 className="empty__title">Aún no tienes parcelas</h3>
                <p className="empty__sub">
                    Registra tu primera parcela para calcular su sistema de riego solar.
                </p>
                {onCrear && (
                    <IonButton fill="outline" onClick={onCrear}>
                        <IonIcon slot="start" icon={addOutline} aria-hidden="true" />
                        Registrar parcela
                    </IonButton>
                )}
            </div>
        );
    }

    return (
        // Columnas nativas de Ionic (§8 del sistema de diseño): 1 en móvil,
        // 2 en tablet, 3 en desktop/tablet horizontal. `.lq-stagger` va en el
        // IonRow (no en el IonGrid) para que anime cada IonCol individual, no
        // el row completo de un tirón.
        <IonGrid className="mecates-grid">
            <IonRow className="lq-stagger">
                {parcelas.map((p) => (
                    <IonCol key={p.id} size="12" sizeMd="6" sizeLg="4">
                        <MecateCard
                            parcela={p}
                            seleccionActiva={seleccionActiva}
                            seleccionada={estaSeleccionada?.(p.id) ?? false}
                            onAlternarSeleccion={() => onAlternarSeleccion?.(p.id)}
                        />
                    </IonCol>
                ))}
            </IonRow>
        </IonGrid>
    );
};

export default Mecates;
