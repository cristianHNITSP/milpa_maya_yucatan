import { useId } from 'react';
import { IonModal, IonAlert, IonIcon, IonText, IonContent } from '@ionic/react';
import LqBtn from './LqBtn';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { esModoIOS } from '../../utils/platform';
import './AvisoModal.css';

/**
 * Aviso para rechazar una acción del usuario — p. ej. un punto inválido en el
 * mapa. Tiene DOS formas, una por piel (§14), porque la convención de cada
 * plataforma para "no puedes hacer eso" es distinta:
 *
 *   iOS       → IonAlert. Un usuario de iPhone espera un UIAlertController:
 *               alerta centrada, título, mensaje y acción en azul del sistema.
 *               Los colores nativos se los da theme/ios-overlays.css. Es un
 *               menú del sistema, así que NO lleva icono ni tema de marca.
 *   Material  → hoja propia con el patrón `.empty` (§9) agrandado: icono
 *               grande + título + subtítulo + CTA de ancho completo.
 *
 * El icono grande existe por alfabetización baja (debe entenderse sin leer), y
 * en iOS se pierde a cambio de que la pantalla se sienta del sistema. Fue una
 * decisión explícita de producto — ver §14.5 del sistema de diseño. Por eso el
 * texto tiene que sostenerse solo: frase corta, concreta y sin jerga (nunca
 * "elevación ≤ 0 m").
 *
 * @param {boolean}  isOpen
 * @param {() => void} onDidDismiss
 * @param {any}      icon      icono de ionicons; solo se usa en Material
 * @param {'danger'|'warning'|'primary'|'success'} tone  solo se usa en Material
 * @param {string}   title     2-4 palabras, sin jerga
 * @param {string}   subtitle  una frase corta y concreta
 */
const AvisoModal = ({ isOpen, onDidDismiss, icon, tone = 'danger', title, subtitle }) => {
    const { isMobile } = useBreakpoint();
    const idBase = useId();
    const idTitulo = `${idBase}-titulo`;
    const idSub = `${idBase}-sub`;

    // La piel decide la forma, no el aparato: en un navegador de escritorio con
    // MODO_UI='ios' esto es true y `isIOS()` sería false.
    if (esModoIOS()) {
        return (
            <IonAlert
                isOpen={isOpen}
                onDidDismiss={onDidDismiss}
                header={title}
                message={subtitle}
                // `role: 'confirm'` para que IonAlert lo trate como la acción
                // principal; la cierra él solo y dispara onDidDismiss.
                buttons={[{ text: 'Entendido', role: 'confirm' }]}
            />
        );
    }

    const cuerpo = (
        <div className="empty aviso-hoja lq-enter">
            <span className={`empty__ic ident-ic--${tone}`}>
                <IonIcon icon={icon} aria-hidden="true" />
            </span>
            <h3 className="empty__title" id={idTitulo}>{title}</h3>
            {subtitle && (
                <IonText>
                    <p className="empty__sub" id={idSub}>{subtitle}</p>
                </IonText>
            )}
            <LqBtn
                expand="block"
                className="aviso-hoja__cta"
                onClick={onDidDismiss}
                label="Entendido"
            />
        </div>
    );

    return (
        <IonModal
            isOpen={isOpen}
            onDidDismiss={onDidDismiss}
            className="aviso-modal"
            // TalkBack lo anuncia como diálogo de alerta y lee título + mensaje
            // al presentarse. (En iOS de esto se encarga el propio IonAlert.)
            role="alertdialog"
            aria-labelledby={idTitulo}
            aria-describedby={subtitle ? idSub : undefined}
            // El detent se ajusta al contenido real: icono + título + subtítulo
            // de 2 líneas + CTA suman ~290px. Ionic no sabe auto-ajustar una
            // hoja, así que se fija a ojo y el IonContent de abajo cubre el caso
            // extremo (texto a escala grande de Accesibilidad).
            /* `expandToScroll={false}` — sin esto la hoja se arrastra DESDE EL
                CONTENIDO y baja de golpe a media lectura. No es un ajuste de
                gusto, es una condición del código de Ionic: en
                `modal/gestures/sheet.js` la comprobación de "solo empieza el
                arrastre si el contenido está arriba del todo" vive dentro de
                `if (currentBreakpoint === 1)`. Con un tope de 0.45 esa rama
                nunca entra, así que el gesto arranca en cualquier sitio —a la
                vez que el contenido hace scroll— y salen los dos movimientos
                peleando.

                Con `expandToScroll` en falso, Ionic aplica esa misma
                comprobación en CUALQUIER breakpoint (misma función, unas líneas
                más arriba). El gesto de bajar la hoja sigue existiendo desde el
                asa y desde el contenido ya arrastrado hasta arriba, que es donde
                se espera. */
            expandToScroll={false}
            breakpoints={isMobile ? [0, 0.45] : undefined}
            initialBreakpoint={isMobile ? 0.45 : undefined}
            // Sin breakpoints, IonModal en escritorio cae a su tamaño de
            // "card modal" por defecto (bastante alto) — el contenido, que es
            // corto, queda pegado arriba con hueco vacío debajo. Se fija un
            // tamaño de diálogo compacto y auto-alto para que se ajuste al
            // contenido real. SIN --border-radius aquí a propósito: un valor
            // inline le ganaría siempre a la regla html.md ion-modal de
            // material.css (esquina cuadrada en Android) — se deja que el
            // radio lo decida esa piel según la plataforma.
            style={!isMobile ? { '--width': '22rem', '--height': 'auto' } : undefined}
        >
            {/* En móvil el cuerpo va en IonContent: la hoja tiene alto fijo, así
                que necesita scroll propio — con la escala de texto grande de
                Accesibilidad el contenido desborda y sin esto el CTA queda
                inalcanzable. En escritorio NO puede ir en IonContent:
                --height: auto exige un hijo con tamaño intrínseco, y IonContent
                no lo tiene (colapsaría el diálogo). */}
            {isMobile ? <IonContent>{cuerpo}</IonContent> : cuerpo}
        </IonModal>
    );
};

export default AvisoModal;
