import { useState, useEffect } from 'react';
import { IonIcon } from '@ionic/react';
import { warningOutline } from 'ionicons/icons';
import { obtenerAvisoProximo, onCambioAvisoProximo } from '../utils/mantenimientoProximo';
import './AvisoUbicacion.css';
import './AvisoMantenimientoProximo.css';

/**
 * Aviso PREVIO al mantenimiento — no bloquea nada, solo avisa.
 *
 * El backend (app/tasks.py::sync_climatology_nasa_power) publica
 * `MANTENIMIENTO_PROXIMO` por el hub un minuto ANTES de activar el bloqueo
 * real, para que quien ya esté con la app abierta pueda guardar lo que
 * tenga a medias — una parcela a medio trazar, un formulario a medio
 * llenar. Entrar en mantenimiento sin avisar tira ese trabajo sin más.
 *
 * Autocontenido, igual que AvisoUbicacion: lee la cuenta atrás de
 * utils/mantenimientoProximo.js (mismo patrón pub-sub que el resto de la
 * app) en vez de recibirla por props — así AppLayout.jsx lo monta sin
 * tener que pasarle nada.
 *
 * Reutiliza el marcado y las clases `aviso-ubicacion__*`: es el mismo
 * "banner pegado arriba del contenido" que ya usan AvisoUbicacion.jsx y
 * (con la variante `--fallo`) LimiteDeError.jsx — no hacía falta un
 * tercer diseño para lo mismo. Antes vivía a nivel de App.jsx como una
 * barra `position: sticky` sin ningún contenedor de scroll del que
 * colgar, así que se pintaba fija sobre TODO — igual que AvisoUbicacion,
 * ahora vive DENTRO de IonContent (ver AppLayout.jsx), donde `sticky` sí
 * tiene de qué pegarse... EXCEPTO en páginas sin scroll normal (el Mapa,
 * `scrollY={false}`): ahí no hay nada que "empuje" al banner en flujo,
 * el mapa llena el content por su cuenta, y el banner terminaba flotando
 * encima del mapa y de sus propios controles. Reportado con captura.
 *
 * `flotante` (se lo pasa AppLayout.jsx, derivado de `!scrollY`): en vez
 * de un banner en flujo, una tarjeta fija arriba-centro, por encima de
 * cualquier control del mapa — ver AvisoMantenimientoProximo.css.
 */
export default function AvisoMantenimientoProximo({ flotante = false }) {
    const [segundos, setSegundos] = useState(obtenerAvisoProximo);
    useEffect(() => onCambioAvisoProximo(setSegundos), []);

    if (!segundos || segundos <= 0) return null;

    const envoltorio = flotante
        ? 'aviso-mantenimiento-proximo aviso-mantenimiento-proximo--flotante'
        : 'aviso-ubicacion aviso-mantenimiento-proximo';

    return (
        <div className={envoltorio}>
            <div className="aviso-ubicacion__banner lq-enter">
                <div className="aviso-ubicacion__content">
                    <p className="aviso-ubicacion__titulo">
                        <IonIcon icon={warningOutline} aria-hidden="true" />
                        {' '}Mantenimiento en {segundos}s
                    </p>
                    <p className="aviso-ubicacion__cuerpo">
                        Guarda lo que estés haciendo. La aplicación se recargará
                        sola cuando empiece.
                    </p>
                </div>
            </div>
        </div>
    );
}
