import { useId } from 'react';
import { IonModal, IonAlert, IonIcon, IonText } from '@ionic/react';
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
            {/* Las acciones en su contenedor: es lo que se queda fijo al pie
                si el aviso no cabe (AvisoModal.css). La regla iba sobre el
                botón mismo y le pintaba encima el fondo de la hoja: quedaba
                blanco sobre blanco (reportado). */}
            <div className="aviso-hoja__acciones">
                <LqBtn
                    expand="block"
                    className="aviso-hoja__cta"
                    onClick={onDidDismiss}
                    label="Entendido"
                />
            </div>
        </div>
    );

    return (
        <IonModal
            isOpen={isOpen}
            onDidDismiss={onDidDismiss}
            className={`aviso-modal${isMobile ? ' aviso-modal--auto' : ''}`}
            // TalkBack lo anuncia como diálogo de alerta y lee título + mensaje
            // al presentarse. (En iOS de esto se encarga el propio IonAlert.)
            role="alertdialog"
            aria-labelledby={idTitulo}
            aria-describedby={subtitle ? idSub : undefined}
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
            // Su ÚNICO detent es el 100 % de SU alto, y su alto es el del
            // contenido (`--height: auto`, AvisoModal.css): mide lo que mide
            // el aviso, con la letra que sea. Con un 0.45 fijo, a 140 % el
            // «Entendido» quedaba fuera de la pantalla (reportado: "como si
            // fuera estático en vez de dinámico").
            breakpoints={isMobile ? [0, 1] : undefined}
            initialBreakpoint={isMobile ? 1 : undefined}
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
            {/* Sin IonContent: el alto automático (móvil y escritorio) exige
                un hijo con tamaño propio, e IonContent no lo tiene. Si con
                letra enorme no cabe, `.aviso-hoja` se desplaza sola
                (AvisoModal.css). */}
            {cuerpo}
        </IonModal>
    );
};

export default AvisoModal;
