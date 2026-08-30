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
