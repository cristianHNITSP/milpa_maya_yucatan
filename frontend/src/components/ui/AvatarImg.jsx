import { useState } from 'react';
import { IonSkeletonText } from '@ionic/react';

/**
 * `<img>` de avatar con skeleton real: no se oculta solo porque `cargando`
 * (el estado de carga simulado/de la página) haya terminado, sino hasta que
 * la imagen en sí dispare `onLoad` — son cosas distintas: `cargando` es
 * cuánto tarda "la respuesta" (mock), pero el archivo (hoy el .svg de
 * demo de Ionic, mañana la foto real del usuario) tiene su propio tiempo de
 * descarga de red. Se renderiza siempre oculta (nunca solo tras `cargando`)
 * para que empiece a bajar cuanto antes: si para cuando `cargando` termina la
 * imagen ya cargó, no hay ni un parpadeo de skeleton de más.
 *
 * @param {string} src
 * @param {string} alt
 * @param {boolean} cargando  estado de carga externo (de la página/sección)
 */
const AvatarImg = ({ src, alt, cargando = false }) => {
    const [cargada, setCargada] = useState(false);
    // Si `src` cambia (p. ej. el usuario sube una foto nueva) hay que volver a
    // esperar el onLoad de ESA imagen, no reusar que la anterior ya cargó.
    // Ajuste de estado durante el render (no en un efecto), patrón que React
    // recomienda para "resetear estado cuando cambia una prop".
    const [srcPrevio, setSrcPrevio] = useState(src);
    if (src !== srcPrevio) {
        setSrcPrevio(src);
        setCargada(false);
    }
    const listo = !cargando && cargada;

    return (
        <>
            {!listo && <IonSkeletonText animated style={{ margin: 0, height: '100%' }} />}
            <img
                alt={alt}
                src={src}
                style={{ display: listo ? 'block' : 'none' }}
                onLoad={() => setCargada(true)}
                // Si falla la descarga no se atasca en skeleton para siempre:
                // se libera igual (el <img> roto ya es la señal de error).
                onError={() => setCargada(true)}
            />
        </>
    );
};

export default AvatarImg;
