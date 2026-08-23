import { useMemo } from 'react';
import { Particles, useParticlesProvider } from '@tsparticles/react';
import './LluviaOverlay.css';

// Lluvia como superposición 2D en pantalla, con tsParticles (motor real,
// mantenido — @tsparticles/react — pedido explícito: "pasemos a una
// librería o framework" en vez de seguir a mano con CSS puro).
//
// ── Por qué en PANTALLA y no en el mundo 3D del mapa ────────────────────────
//
// Es la mitad "pantalla" del sistema — la otra mitad, ondas de verdad sobre
// el terreno, sigue viva en utils/lluviaCapa3d.js. Se probó primero SOLO
// con Three.js (posición real en el mundo) y salió mal en dos frentes
// genuinos: el radio del parche se disparaba con la cámara inclinada
// (`getBounds()` de MapLibre roza el horizonte), y las ondas quedaban
// enterradas bajo la malla del terreno si no se consultaba la elevación
// real punto por punto. Arreglado, pero el resultado visual —círculos
// sobre un mapa de Yucatán— se leía como CENOTES ("parecen ojos de agua",
// reportado), no como lluvia.
//
// Una superposición en pantalla no tiene ninguno de esos problemas —no le
// importa la cámara, el terreno, el zoom ni el ángulo—, así que ESTA es la
// que se ve por defecto (utils/lluviaModo.js): "se hacen grande a la
// distancia" (reportado, otra vez, con captura) es justo la clase de bug
// que un efecto anclado al mundo 3D nunca deja de tener del todo. La de
// las ondas en el suelo sigue viva para quien quiera compararla, pero ya
// no es lo primero que se ve.
//
/**
 * @param intensidad 0..1, de la precipitación climatológica del sitio.
 *   Sube la cantidad de gotas y la velocidad del viento — no cambia el
 *   aspecto de cada una.
 */
const LluviaOverlay = ({ intensidad = 0.6 }) => {
    // El motor (con sus plugins, ver main.jsx: ParticlesProvider) es
    // compartido por toda la app — este hook solo dice si YA terminó de
    // cargar, para no montar <Particles> ni un instante antes de tiempo.
    const { loaded } = useParticlesProvider();

    const nivel = Math.min(1, Math.max(0.15, intensidad));

    // useMemo: tsParticles reconstruye el sistema entero cuando `options`
    // cambia de identidad — sin memo, cualquier re-render del mapa (por
    // ejemplo al mover la cámara) reiniciaría la lluvia desde cero.
    const opciones = useMemo(() => ({
        fullScreen: { enable: false }, // el contenedor decide el tamaño (inset:0 sobre el mapa), no la ventana entera
        detectRetina: true,
        fpsLimit: 60,
        // Puro adorno: no debe robarle clics/toques al mapa que tiene debajo.
        interactivity: { events: { onHover: { enable: false }, onClick: { enable: false } } },
        particles: {
            number: {
                // 40 gotas en temporada seca hasta 220 en lluviosa — ver
                // utils/lluviaCapa3d.js para el mismo criterio de intensidad
                // aplicado al lado de las ondas en el suelo.
                value: Math.round(40 + nivel * 180),
            },
            color: { value: '#bfe0ff' },
            shape: { type: 'line' },
            // Cada "gota" es una rayita fina — tsParticles dibuja `shape:
            // line` como un trazo del largo del stroke en la dirección del
            // movimiento, que es justo el look de una gota cayendo rápido.
            stroke: { width: 1.4, color: { value: '#bfe0ff' } },
            size: { value: { min: 10, max: 22 } },
            opacity: {
                value: { min: 0.25, max: 0.65 },
                animation: { enable: false },
            },
            move: {
                enable: true,
                direction: 'bottom',
                straight: false,
                // Un poco de deriva lateral (viento) — sin esto, lluvia
                // perfectamente vertical se lee más como glitch de pantalla
                // que como clima real (mismo motivo que la deriva de
                // lluviaCapa3d.js).
                angle: { value: 12, offset: 6 },
                speed: { min: 14 + nivel * 10, max: 22 + nivel * 16 },
                outModes: { default: 'out', bottom: 'out', top: 'none' },
            },
        },
    }), [nivel]);

    if (!loaded) return null;

    return (
        <div className="lluvia-overlay" aria-hidden="true">
            {/* Sombra de tormenta moviéndose despacio — le da profundidad
                atmosférica a las gotas de abajo (reportado: "no muy plana
                esa lluvia"). Ver el comentario grande en LluviaOverlay.css. */}
            <div className="lluvia-overlay__sombra" />
            <Particles id={`lluvia-particulas-${nivel}`} options={opciones} />
        </div>
    );
};

export default LluviaOverlay;
