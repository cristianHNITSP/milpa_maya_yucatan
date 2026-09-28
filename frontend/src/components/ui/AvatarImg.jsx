import { useState } from 'react';
import { Hueso } from '../LoadingSkeletons';
import Avatar from '../bits/Avatar';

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
 * Sin foto, o si la foto no carga, el avatar de INICIALES de la app
 * (bits/Avatar, el mismo de la cabecera y el panel). Antes el respaldo era
 * una imagen EXTERNA (el avatar de demostración de Ionic): cuando esa
 * petición fallaba o la bloqueaba la política de seguridad, el navegador
 * enseñaba el texto alternativo dentro del círculo ("Foto de …", reportado
 * con captura).
 *
 * @param {string} [src]
 * @param {string} alt
 * @param {boolean} cargando  estado de carga externo (de la página/sección)
 * @param {object} [perfil]   para las iniciales del respaldo
 * @param {boolean} [invitado]
 *
 * Sin `tam`: va siempre dentro de un marco que decide el tamaño (IonAvatar,
 * `.mr-saludo__foto`), y el respaldo lo LLENA. Un tamaño propio se salía del
 * marco en cuanto éste tenía borde o cambiaba por pantalla (bits/Avatar.css).
 */
const AvatarImg = ({ src, alt, cargando = false, perfil, invitado = false }) => {
    const [cargada, setCargada] = useState(false);
    const [fallo, setFallo] = useState(false);
    // Si `src` cambia (p. ej. el usuario sube una foto nueva) hay que volver a
    // esperar el onLoad de ESA imagen, no reusar que la anterior ya cargó.
    // Ajuste de estado durante el render (no en un efecto), patrón que React
    // recomienda para "resetear estado cuando cambia una prop".
    const [srcPrevio, setSrcPrevio] = useState(src);
    if (src !== srcPrevio) {
        setSrcPrevio(src);
        setCargada(false);
        setFallo(false);
    }
    if (!src || fallo) {
        return cargando ? <Hueso alto="100%" radio="50%" /> : <Avatar perfil={perfil} invitado={invitado} tam="100%" />;
    }
    const listo = !cargando && cargada;

    return (
        <>
            {!listo && <Hueso alto="100%" radio="50%" />}
            <img
                alt={alt}
                src={src}
                style={{ display: listo ? 'block' : 'none' }}
                onLoad={() => setCargada(true)}
                // Si falla, las iniciales: nunca un <img> roto con su texto.
                onError={() => setFallo(true)}
            />
        </>
    );
};

export default AvatarImg;
