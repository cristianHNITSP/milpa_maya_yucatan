import { useMemo, useState } from 'react';
import {
    IonModal,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSearchbar,
    IonList,
    IonItem,
    IonLabel,
} from '@ionic/react';
import { close, checkmarkOutline, banOutline } from 'ionicons/icons';
import { normalizar } from '../utils/buscarLugar';

/**
 * Selector de municipio buscable — reemplaza el `<IonSelect>` plano (lista de
 * un tirón con los 106 municipios de Yucatán, incómoda de recorrer) por un
 * buscador de verdad, mismo patrón de hoja/bottom-sheet que ya define el
 * sistema de diseño para pickers secundarios (§8, SISTEMA-DE-DISENO-
 * REFERENCIA.md: `IonModal` con `breakpoints` en vez de un sheet propio).
 *
 * El filtrado es local e instantáneo (la lista ya viene descargada completa,
 * ver utils/buscarLugar.js::municipios — no hay red de por medio como en el
 * buscador del mapa), así que no hace falta debounce ni spinner.
 */
const MunicipioPickerModal = ({ isOpen, onDidDismiss, municipios, value, onSeleccionar }) => {
    const [texto, setTexto] = useState('');

    const filtrados = useMemo(() => {
        const q = normalizar(texto.trim());
        if (!q) return municipios;
        return municipios.filter((m) => normalizar(m.nombre).includes(q));
    }, [texto, municipios]);

    const elegir = (nombre) => {
        onSeleccionar(nombre);
        onDidDismiss();
    };

    return (
        <IonModal
            isOpen={isOpen}
            onDidDismiss={() => { setTexto(''); onDidDismiss(); }}
            /* `expandToScroll={false}` — sin esto la hoja se arrastra DESDE EL
                CONTENIDO y baja de golpe a media lectura. No es un ajuste de
                gusto, es una condición del código de Ionic: en
                `modal/gestures/sheet.js` la comprobación de "solo empieza el
                arrastre si el contenido está arriba del todo" vive dentro de
                `if (currentBreakpoint === 1)`. Con un tope de 0.9 esa rama
                nunca entra, así que el gesto arranca en cualquier sitio —a la
                vez que el contenido hace scroll— y salen los dos movimientos
                peleando.

                Con `expandToScroll` en falso, Ionic aplica esa misma
                comprobación en CUALQUIER breakpoint (misma función, unas líneas
                más arriba). El gesto de bajar la hoja sigue existiendo desde el
                asa y desde el contenido ya arrastrado hasta arriba, que es donde
                se espera. */
            expandToScroll={false}
            breakpoints={[0, 0.5, 0.9]}
            initialBreakpoint={0.9}
            handle
        >
            <IonHeader>
                <IonToolbar>
                    <IonTitle>Municipio</IonTitle>
                    <IonButtons slot="end">
                        <IonButton onClick={onDidDismiss}>
                            <IonIcon slot="icon-only" icon={close} />
                        </IonButton>
                    </IonButtons>
                </IonToolbar>
                <IonToolbar>
                    <IonSearchbar
                        value={texto}
                        onIonInput={(e) => setTexto(e.detail.value ?? '')}
                        placeholder="Buscar municipio…"
                        debounce={0}
                    />
                </IonToolbar>
            </IonHeader>

            <IonContent>
                <IonList inset>
                    {/* Quitar el municipio del perfil — mismo lugar donde antes
                        vivía "Sin municipio" implícito al no elegir nada. */}
                    <IonItem button detail={false} lines="full" onClick={() => elegir('')}>
                        <IonIcon slot="start" icon={banOutline} color="medium" aria-hidden="true" />
                        <IonLabel color="medium">Sin municipio</IonLabel>
                        {!value && <IonIcon slot="end" icon={checkmarkOutline} color="primary" aria-hidden="true" />}
                    </IonItem>
                    {filtrados.map((m, i) => (
                        <IonItem
                            key={m.clave}
                            button
                            detail={false}
                            lines={i === filtrados.length - 1 ? 'none' : 'full'}
                            onClick={() => elegir(m.nombre)}
                        >
                            <IonLabel>{m.nombre}</IonLabel>
                            {value === m.nombre && (
                                <IonIcon slot="end" icon={checkmarkOutline} color="primary" aria-hidden="true" />
                            )}
                        </IonItem>
                    ))}
                </IonList>

                {filtrados.length === 0 && (
                    <p className="ion-text-center ion-padding" style={{ color: 'var(--text-muted)' }}>
                        Sin resultados para «{texto.trim()}»
                    </p>
                )}
            </IonContent>
        </IonModal>
    );
};

export default MunicipioPickerModal;
