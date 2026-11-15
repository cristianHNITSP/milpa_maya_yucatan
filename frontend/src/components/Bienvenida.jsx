/**
 * La BIENVENIDA de la primera vez: la mascota (la hoja de SIMDES) presenta
 * el problema que resuelve la app y enseña las zonas de la pantalla, con
 * driver.js (pedido: "cuando la persona es nueva y entra por primera vez,
 * un driver.js presentando el problema con un asistente mascota, y explica
 * estas zonas"). Al final ofrece marcar su primera parcela con la guía.
 *
 * Se ve una vez (`simdes:bienvenida-vista`); se repite desde los consejos
 * del mapa («Guíame paso a paso»). Mientras corre, los demás asistentes se
 * callan (utils/tutorialGuiado.js).
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { esArmazonAncho } from '../utils/armazon';
import { driver } from 'driver.js';
import { BASE_DRIVER, conAcciones } from '../utils/manoGuia';
import { fijarTutorialActivo, marcarBienvenidaVista as marcarVista } from '../utils/tutorialGuiado';
import { animacionesActivas } from '../utils/movimiento';
import './TutorialTrazo.css';


const visible = (sel) => {
    const el = document.querySelector(sel);
    return el && el.getBoundingClientRect().width > 0 ? el : undefined;
};

// En el PRIMER menú que se enseña (cuál es depende de la pantalla): por qué
// se ve en gris y no responde.
const NOTA_SOLO_VER = ' (Por ahora solo te enseño dónde está cada cosa: se ven en gris y las usas al terminar el recorrido.)';

// Los pasos: [selector o null (al centro), ánimo, título, texto].
const PASOS = [
    [null, 'saludo', '¡Hola! Bienvenido a SIMDES',
        'SIMDES es una herramienta para planear el riego de tu milpa con energía del SOL: paneles solares que mueven una bomba en tu pozo, sin diésel ni recibo de luz. Tú marcas tu parcela y dices qué siembras; SIMDES calcula cuánta agua necesita, qué bomba y cuántos paneles hacen falta, y cuánto cuesta. Yo te acompaño en el camino.'],
    [null, 'pensativo', '¿Por qué hace falta calcularlo?',
        'Una bomba chica deja la milpa sin agua justo en la seca; una grande cuesta de más. Para acertar hay que saber cuánto mide tu tierra, qué siembras, qué tan hondo está el agua y cuánto sol hay en tu zona. Lo del clima y el pozo lo pongo yo; tú me cuentas lo de tu parcela.'],
    ['.buscador-ctrl', 'contento', 'Busca tu lugar',
        'Escribe tu pueblo, tu comisaría o un negocio cercano y te llevo ahí. También puedes moverte por el mapa con el dedo o el ratón.'],
    [esArmazonAncho() ? '.nueva-parcela-boton' : '.bits-dock__item--destacado', 'feliz', 'Aquí empieza todo',
        (esArmazonAncho() ? '«Nueva parcela»' : 'El botón «+»') + ': dibujas tu terreno en el mapa, esquina por esquina o eligiendo un tamaño en mecates. Después repartes tus cultivos, eliges cómo riegas y dónde está tu pozo. Por el camino te aviso de lo que dicen los mapas de tu terreno: la tierra, la pendiente o si hay agua cerca.'],
    ['.maplibregl-ctrl-bottom-right', 'pensativo', 'Las capas del mapa',
        'Aquí cambias la vista (foto, topográfico, 3D), ves la vegetación y las capas de datos: lluvia, sol, evaporación, nivel del agua, la tierra (arcilla, arena, acidez) y la pendiente. En la vista topográfica o 3D, el mapa marca con rayas la tierra arcillosa y con puntos la arenosa. Toca cualquier punto del mapa para ver lo que hay ahí.'],
    ['.parcelas-ctrl', 'contento', 'Tus parcelas',
        'Cuando tengas parcelas, desde aquí vuelves a ellas en el mapa.'],
    ['.bits-dock', 'contento', 'Tus secciones',
        'Abajo (o a un lado) cambias de sección: el mapa, Mis parcelas con su cálculo y su documento, tu resumen y tus avisos.'],
    [null, 'feliz', '¿Marcamos tu primera parcela?',
        'Te guío paso a paso con una mano que te enseña qué tocar. Puedes saltar o salir cuando quieras, y volver a verla desde la bombilla de consejos.'],
];

export default function Bienvenida({ onTerminar, onEmpezar }) {
    const datos = useRef({ onTerminar, onEmpezar });
    useLayoutEffect(() => { datos.current = { onTerminar, onEmpezar }; });

    useEffect(() => {
        fijarTutorialActivo(true);
        // Solo los pasos cuya pieza está en pantalla (o los del centro).
        const pasos = PASOS.filter(([sel]) => !sel || visible(sel));
        const primerMenu = pasos.findIndex(([sel]) => sel);
        const salir = () => { marcarVista(); d.destroy(); datos.current.onTerminar?.(); };
        const d = driver({
            ...BASE_DRIVER,
            animate: animacionesActivas(),
            showProgress: true,
            progressText: '{{current}} de {{total}}',
            nextBtnText: 'Siguiente',
            prevBtnText: 'Atrás',
            doneBtnText: 'Sí, guíame',
            stagePadding: 6,
            // Solo se ENSEÑA dónde está cada cosa: tocarla abría, p. ej., el
            // buscador debajo de la capa del tour, opaco y sin poder usarlo
            // (reportado). Se usa después, con el tour cerrado.
            disableActiveInteraction: true,
            stageRadius: 14,
            onCloseClick: salir,
            steps: pasos.map(([sel, animo, title, description], i) => ({
                element: sel ? () => visible(sel) : undefined,
                popover: {
                    title,
                    description: i === primerMenu ? description + NOTA_SOLO_VER : description,
                    showButtons: i === 0 ? ['next', 'close'] : ['previous', 'next', 'close'],
                    onPopoverRender: conAcciones({ animo }),
                    ...(i === pasos.length - 1 ? {
                        onNextClick: () => { marcarVista(); d.destroy(); datos.current.onEmpezar?.(); },
                    } : {}),
                },
            })),
        });
        d.drive();
        return () => { d.destroy(); fijarTutorialActivo(false); };
    }, []);
    return null;
}
