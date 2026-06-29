import { IonChip, IonIcon, IonLabel } from '@ionic/react';
import { navigateOutline, locationOutline, earthOutline } from 'ionicons/icons';

const fmt = (v, digits, suffix = '') =>
    v === null || v === undefined || Number.isNaN(v) ? '—' : `${v.toFixed(digits)}${suffix}`;

// Capa flotante sobre el mapa. pointerEvents: none deja pasar los toques al
// mapa; solo los hijos interactivos (la fila scrollable) lo reactivan.
const overlay = {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
    zIndex: 1000,
    padding: '0 8px',
    pointerEvents: 'none',
};

// Fila con scroll horizontal: los chips nunca saltan a otra línea ni se encogen.
const scrollRow = {
    display: 'flex',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 8,
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollbarWidth: 'none', // Firefox
    WebkitOverflowScrolling: 'touch',
    pointerEvents: 'auto',
};

// Chip sólido: fondo pleno del color Ionic + texto/icono siempre blancos.
// flex-shrink: 0 -> conserva su ancho natural; si no caben, hay scroll.
const solidChip = (color) => ({
    flexShrink: 0,
    '--background': `var(--ion-color-${color})`,
    '--color': '#fff',
});

// El IonIcon no hereda el --color del chip; lo forzamos a blanco.
const iconWhite = { color: '#fff' };

// Chip de estado inicial: sólido y ocupando todo el ancho de la pantalla.
const fullWidthChip = {
    width: '100%',
    justifyContent: 'center',
    margin: 0,
    '--background': 'var(--ion-color-medium)',
    '--color': '#fff',
};

const CoordinateChips = ({ readout }) => (
    <div style={overlay}>
        {readout ? (
            <div style={scrollRow}>
                <IonChip style={solidChip('medium')}>
                    <IonIcon icon={earthOutline} style={iconWhite} />
                    <IonLabel>{fmt(readout.elev, 1, ' M S.N.M.')}</IonLabel>
                </IonChip>
                <IonChip style={solidChip('medium')}>
                    <IonIcon icon={navigateOutline} style={iconWhite} />
                    <IonLabel>{fmt(readout.x, 6, '°')} Longitud</IonLabel>
                </IonChip>
                <IonChip style={solidChip('medium ')}>
                    <IonIcon icon={locationOutline} style={iconWhite} />
                    <IonLabel>{fmt(readout.y, 6, '°')} Latitud</IonLabel>
                </IonChip>
            </div>
        ) : (
            <IonChip style={fullWidthChip}>
                <IonIcon icon={locationOutline} style={iconWhite} />
                <IonLabel>Toca el mapa para ver coordenadas</IonLabel>
            </IonChip>
        )}
    </div>
);

export default CoordinateChips;
