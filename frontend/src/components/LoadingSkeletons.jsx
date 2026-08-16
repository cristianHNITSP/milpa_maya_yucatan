import {
    IonCard,
    IonCardContent,
    IonGrid,
    IonRow,
    IonCol,
    IonItem,
    IonLabel,
    IonList,
    IonListHeader,
    IonNote,
    IonSkeletonText,
} from '@ionic/react';

// Placeholders nativos de Ionic (IonSkeletonText) que imitan la forma del
// contenido real mientras se "carga" (mock: simula latencia de red).

// Fila de una IonList (usada para proyectos, reportes, catálogo, auditoría, etc.).
export const SkeletonRow = () => (
    <IonItem lines="full">
        <IonLabel>
            <h3><IonSkeletonText animated style={{ width: '55%' }} /></h3>
            <IonNote><IonSkeletonText animated style={{ width: '35%' }} /></IonNote>
        </IonLabel>
        <IonNote slot="end"><IonSkeletonText animated style={{ width: 28 }} /></IonNote>
    </IonItem>
);

// Lista inset completa con N filas de esqueleto.
export const SkeletonList = ({ title, rows = 3 }) => (
    <IonList inset>
        <IonListHeader>
            <IonLabel>{title}</IonLabel>
        </IonListHeader>
        {Array.from({ length: rows }).map((_, i) => (
            <SkeletonRow key={i} />
        ))}
    </IonList>
);

// Tarjeta tipo "mecate/parcela": imagen (mini-mapa) + título/subtítulo.
export const SkeletonCard = () => (
    <IonCard>
        <div style={{ height: 160 }}>
            <IonSkeletonText animated style={{ margin: 0, height: '100%' }} />
        </div>
        <IonCardContent>
            <IonSkeletonText animated style={{ width: '50%', height: 18 }} />
            <IonSkeletonText animated style={{ width: '35%', height: 14, marginTop: 6 }} />
        </IonCardContent>
    </IonCard>
);

// IonCol trae su propio padding responsivo (cambia por breakpoint vía
// --ion-grid-column-padding-*). Fijamos un valor en px inline, igual al de
// las tarjetas KPI reales, para que no salte al pasar de skeleton a contenido.
const kpiColStyle = { padding: 6, margin: 0, '--ion-grid-column-padding': '6px' };
// El borde de la card (grid padding 10px + col padding 6px = 16px) debe
// coincidir con el margen de 16px de las listas inset (ion-list[inset] en
// index.css), para que ambas cajas blancas queden alineadas al mismo borde.
const kpiGridStyle = { paddingTop: 0, paddingBottom: 0, paddingLeft: 10, paddingRight: 10 };

// Grid de tarjetas KPI con esqueleto (mismo layout que KpiCard).
export const SkeletonKpis = ({ count = 4, size = '6' }) => (
    <IonGrid style={kpiGridStyle}>
        <IonRow>
            {Array.from({ length: count }).map((_, i) => (
                <IonCol size={size} key={i} style={kpiColStyle}>
                    <IonCard className="ion-no-margin" style={{ height: '100%' }}>
                        <IonCardContent className="ion-no-padding" style={{ padding: 14 }}>
                            <IonSkeletonText animated style={{ width: 22, height: 22 }} />
                            <IonSkeletonText animated style={{ width: '60%', height: 22, marginTop: 8 }} />
                            <IonSkeletonText animated style={{ width: '40%', height: 12, marginTop: 4 }} />
                        </IonCardContent>
                    </IonCard>
                </IonCol>
            ))}
        </IonRow>
    </IonGrid>
);
