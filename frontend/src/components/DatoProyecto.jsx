import { IonCol, IonItem, IonIcon, IonLabel, IonNote, IonText } from '@ionic/react';

// Métrica compacta del detalle de dimensionamiento — una tarjeta por dato
// (déficit hídrico, CDT, potencia FV...) dentro de un <IonGrid><IonRow>.
// Compartido entre MiResumenPage.jsx (el "último proyecto calculado") y
// MecateDetalleModal.jsx (la propuesta completa de una parcela): son las
// MISMAS cifras en las dos pantallas y antes vivía duplicado a mano en la
// primera.
//
// Sin dato, un "—" a secas no dice nada (reportado: "no me dice nada") —
// cada llamada explica POR QUÉ falta ese dato en concreto (`sinDato`), con
// un texto genérico solo como último recurso si a alguna no se le pasó uno
// específico.
// `size`/`sizeMd`/`sizeLg`: breakpoints nativos de IonCol, opcionales — con 6
// campos (MecateDetalleModal.jsx) hay sitio para 3 por fila desde tablet
// (`sizeMd="4"`) sin apretarlas; con menos (MiResumenPage.jsx, 4 y 6 datos)
// el 2 por fila de siempre (`size="6"`) sigue siendo el default, sin tocar
// ninguno de sus usos existentes.
const DatoProyecto = ({
    icon, color, label, value, unit, sinDato = 'Sin dato disponible',
    size = '6', sizeMd, sizeLg,
}) => (
    <IonCol size={size} sizeMd={sizeMd} sizeLg={sizeLg}>
        <IonItem lines="none" className="ion-no-padding">
            <IonIcon slot="start" icon={icon} color={color} />
            <IonLabel>
                <IonNote>{label}</IonNote>
                {value != null ? (
                    <h3 style={{ fontWeight: 600 }}>{value}{unit && <IonText color="medium"> {unit}</IonText>}</h3>
                ) : (
                    <p className="ion-text-wrap" style={{ margin: '2px 0 0', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {sinDato}
                    </p>
                )}
            </IonLabel>
        </IonItem>
    </IonCol>
);

export default DatoProyecto;
