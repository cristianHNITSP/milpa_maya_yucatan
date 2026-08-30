import { IonButton, IonIcon } from '@ionic/react';
import './AvisoUbicacion.css';

/**
 * La banda de aviso de la parte de arriba de una pantalla.
 *
 * ── De dónde sale ───────────────────────────────────────────────────────
 *
 * Era el marcado de `AvisoUbicacion`, y funciona: se pega arriba, no tapa el
 * contenido, dice una cosa y ofrece qué hacer con ella. Se extrae para que
 * los demás avisos de la aplicación se vean igual en vez de cada uno a su
 * manera.
 *
 * El primero en aprovecharlo es el aviso de fallo (`LimiteDeError`), que era
 * una tarjeta roja plantada en medio del contenido. Sale más de lo que
 * debería —un mapa sin WebGL, una sección que no carga— y ahí, en medio,
 * empuja todo hacia abajo y se lleva la atención como si fuera lo importante
 * de la pantalla. Un fallo de una parte se avisa arriba y se sigue.
 *
 * Las clases se comparten a propósito: son EL MISMO objeto de la interfaz, y
 * duplicar el CSS sería garantizar que los dos se separan con el primer
 * ajuste.
 */
const BannerAviso = ({
    titulo,
    cuerpo,
    // `[{ texto, onClick, icono, fill }]`. La primera es la principal y va
    // sólida; el resto en `clear`, salvo que digan otra cosa.
    acciones = [],
    // Renglón de abajo, más pequeño y en gris: lo que conviene saber pero no
    // hay que hacer.
    pie = null,
    iconoPie = null,
    // Para variantes de color. El de ubicación no pasa ninguna.
    tono = null,
    children = null,
}) => (
    <div className={`aviso-ubicacion${tono ? ` aviso-ubicacion--${tono}` : ''}`}>
        <div className="aviso-ubicacion__banner lq-enter">
            <div className="aviso-ubicacion__content">
                <p className="aviso-ubicacion__titulo">{titulo}</p>
                {cuerpo && <p className="aviso-ubicacion__cuerpo">{cuerpo}</p>}
                {children}
                {acciones.length > 0 && (
                    <div className="aviso-ubicacion__acciones">
                        {acciones.map((a, i) => (
                            <IonButton
                                key={a.texto}
                                size="small"
                                fill={a.fill ?? (i === 0 ? 'solid' : 'clear')}
                                disabled={a.disabled}
                                onClick={a.onClick}
                            >
                                {a.icono && <IonIcon slot="start" icon={a.icono} />}
                                {a.texto}
                            </IonButton>
                        ))}
                    </div>
                )}
                {pie && (
                    <p className="aviso-ubicacion__pie">
                        {iconoPie && <IonIcon aria-hidden="true" icon={iconoPie} />}
                        <span>{pie}</span>
                    </p>
                )}
            </div>
        </div>
    </div>
);

export default BannerAviso;
