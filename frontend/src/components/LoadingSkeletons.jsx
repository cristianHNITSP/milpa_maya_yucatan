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
import { kpiColStyle, kpiGridStyle } from '../utils/rejillaKpis';

// Placeholders nativos de Ionic (IonSkeletonText) que imitan la forma del
// contenido real mientras se "carga" (mock: simula latencia de red).

// Fila de una IonList (proyectos, reportes, catálogo, auditoría…).
//
// ── Por qué tiene tantas piezas ─────────────────────────────────────────
//
// Un esqueleto sirve para que la pantalla no dé un salto al llegar los
// datos: lo que dibuja tiene que ocupar el sitio de lo que va a venir. Este
// era un título y una nota, y las listas de verdad llevan casilla de
// selección, icono, chip de estado y botones de acción — así que al cargar
// todo se movía y aparecían controles de la nada.
//
// Las piezas se piden, no se adivinan: una lista sin selección no debe
// enseñar el hueco de una casilla que no va a existir.
export const SkeletonRow = ({
    seleccionable = false,
    icono = false,
    chip = false,
    acciones = 0,
    ancho = '55%',
}) => (
    <IonItem lines="full">
        {seleccionable && (
            <IonSkeletonText
                slot="start"
                animated
                style={{ width: 20, height: 20, borderRadius: 4, margin: 0 }}
            />
        )}
        {icono && (
            <IonSkeletonText
                slot="start"
                animated
                style={{ width: 24, height: 24, borderRadius: '50%', margin: 0 }}
            />
        )}
        <IonLabel>
            <h3><IonSkeletonText animated style={{ width: ancho }} /></h3>
            <IonNote><IonSkeletonText animated style={{ width: '35%' }} /></IonNote>
        </IonLabel>
        {chip && (
            <IonSkeletonText
                slot="end"
                animated
                style={{ width: 72, height: 22, borderRadius: 999, margin: 0 }}
            />
        )}
        {Array.from({ length: acciones }).map((_, i) => (
            <IonSkeletonText
                key={i}
                slot="end"
                animated
                style={{ width: 28, height: 28, borderRadius: '50%', margin: '0 0 0 6px' }}
            />
        ))}
    </IonItem>
);

// Lista inset completa con N filas de esqueleto.
//
// El ENCABEZADO también se dibuja entero: las listas administrables llevan
// sus botones ("Todos", "Eliminados") a la derecha del título, y sin ellos
// la cabecera crecía de golpe al cargar.
//
// Y las filas entran ESCALONADAS (`lq-stagger`), como las de verdad. El
// esqueleto es lo primero que se ve: si aparece de golpe y el contenido
// real entra de uno en uno, la carga se siente peor que si las dos cosas se
// mueven igual.
export const SkeletonList = ({
    title,
    rows = 3,
    // Anchos distintos por fila: todas iguales se leen como una tabla vacía,
    // no como texto que aún no ha llegado.
    anchos = ['58%', '44%', '66%', '38%', '52%'],
    ...fila
}) => (
    <IonList inset>
        <IonListHeader>
            <IonLabel>{title}</IonLabel>
            {(fila.seleccionable || fila.acciones) && (
                <IonSkeletonText
                    animated
                    style={{
                        width: 92, height: 24, borderRadius: 999,
                        margin: '0 16px 0 0',
                    }}
                />
            )}
        </IonListHeader>
        <div className="lq-stagger">
            {Array.from({ length: rows }).map((_, i) => (
                <SkeletonRow key={i} ancho={anchos[i % anchos.length]} {...fila} />
            ))}
        </div>
    </IonList>
);

// Tarjeta tipo "mecate/parcela": imagen (mini-mapa) + título/subtítulo.
//
// `animated = false` la deja QUIETA: la reutiliza Mecates.jsx para dibujar
// los espacios de parcela todavía libres (ver el límite del piloto en
// data/limites.js) — ahí no está "cargando" nada, así que el pulso seguiría
// prometiendo un dato que nunca llega.
export const SkeletonCard = ({ animated = true }) => (
    <IonCard>
        <div style={{ height: 160 }}>
            <IonSkeletonText animated={animated} style={{ margin: 0, height: '100%' }} />
        </div>
        <IonCardContent>
            <IonSkeletonText animated={animated} style={{ width: '50%', height: 18 }} />
            <IonSkeletonText animated={animated} style={{ width: '35%', height: 14, marginTop: 6 }} />
        </IonCardContent>
    </IonCard>
);


// Grid de datos con esqueleto (mismo layout que DatoProyecto —
// components/DatoProyecto.jsx: IonCol → IonItem con icono + dos líneas,
// NO la tarjeta de KpiCard). Lo usa MecateDetalleModal.jsx mientras se
// calcula/recalcula el dimensionamiento, para que la rejilla de resultados
// no se quede en blanco (primer cálculo) ni con cifras VIEJAS sin avisar
// (recálculo) mientras llega la respuesta.
export const SkeletonDatosProyecto = ({ count = 5 }) => (
    <IonGrid style={kpiGridStyle}>
        <IonRow>
            {Array.from({ length: count }).map((_, i) => (
                <IonCol size="6" key={i} style={kpiColStyle}>
                    <IonItem lines="none" className="ion-no-padding">
                        <IonSkeletonText slot="start" animated style={{ width: 22, height: 22, borderRadius: '50%' }} />
                        <IonLabel>
                            <IonSkeletonText animated style={{ width: '60%', height: 12 }} />
                            <IonSkeletonText animated style={{ width: '40%', height: 18, marginTop: 4 }} />
                        </IonLabel>
                    </IonItem>
                </IonCol>
            ))}
        </IonRow>
    </IonGrid>
);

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
