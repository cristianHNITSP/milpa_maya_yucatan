/**
 * La guía DENTRO del asistente de la parcela (NuevaParcelaModal): sigue al
 * tutorial del trazo (TutorialTrazo.jsx) con lo mismo —foco y burbuja de
 * driver.js, y la mano que enseña el gesto— en cada momento de cada paso:
 * revisar, elegir un cultivo y pintar los mecates, el riego, el pozo y el
 * nombre (pedido: "en los demás pasos deja de enfatizar, en mobile y PC").
 *
 * El momento ("fase") sale de las props y de lo que se ve (el pincel
 * elegido, el campo con el foco), y se revisa en cada cuadro.
 *
 * Mientras guía, la tarjeta de ayuda del paso (AyudaPaso) se calla: habla la
 * burbuja.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { driver } from 'driver.js';
import ManoGuia from './ManoGuia';
import {
    BASE_DRIVER, centroDe, conAcciones, confirmarSalida, enfocarCuandoQuieto, esTactil, hayAvisoEncima, TEXTO_RETOMAR, TEXTO_SALIR,
} from '../utils/manoGuia';
import { alTerminarDeHablar, hablando, soltarDeBurbuja, vozActiva } from '../utils/vozHojita';
import { avisoInfo } from '../utils/avisos';
import QueEsEsto from './QueEsEsto';
import PastillaGuia from './PastillaGuia';
import { fijarTutorialActivo } from '../utils/tutorialGuiado';
import { animacionesActivas } from '../utils/movimiento';
import './TutorialTrazo.css';

const SEGUIR = '.alta-parcela__seguir';
// El resumen del paso 1 (superficie, equivale a, esquinas).
const RESUMEN = '.alta-parcela .alta-parcela__paso .seccion';
// «Tu terreno»: lo que dicen los mapas (components/FichaSitio.jsx).
const TERRENO = '.alta-parcela .ficha-sitio';
// Un cultivo de la paleta (no «Sin usar»).
const CULTIVO = '.pintor__pincel:not(.pintor__pincel--sinusar):not(.pintor__pincel--cargando)';
const BARRA_RIEGO = '.alta-parcela__abajo .barra-hoja';
const POZO = '.alta-parcela .maplibregl-marker:has(> svg)';
// El menú que abre mantener presionado el pozo (bits/MenuAcciones), con la
// brújula de la orientación dentro.
const MENU_POZO = '.menu-acciones:has(.cuadricula-pozo__brujula)';
// Una flecha de la brújula que NO es la elegida (la del centro es automático).
const FLECHA = '.cuadricula-pozo__rumbo[aria-pressed="false"]';
// El campo del nombre (bits/Seccion: Campo, un <input> propio).
const NOMBRE = '.alta-parcela .campo__entrada';
const CONTENIDO = '.alta-parcela ion-content';
// El asistente entero (su página): en «Pintar más» se puede pintar, cambiar de
// cultivo Y seguir (con solo el contenido, «Continuar» quedaba bloqueado y se
// trababa entre «Pintar más» y «Continuar»; reportado).
const ASISTENTE = '.alta-parcela .ion-page';
// Tras pintar con un cultivo, este rato sin tocar nada antes de proponer OTRO
// (pintando a clics sueltos no se interrumpe cada clic).
const RESPIRO_PINTAR_MS = 3500;
// El nombre de un chip de cultivo (sin la cuenta ni la ×).
// Los pasos con mapa (reparto, riego, pozo) no empiezan hasta que su mapa
// llegó, cargó sus teselas y se quedó quieto un momento: la guía arrancaba
// con el mapa aún entrando y señalaba a ciegas (reportado). Una vez por paso;
// con tope, por si alguna fuente nunca termina.
const QUIETO_MS = 500;
const TOPE_MAPA_MS = 6000;
function mapaListo(d, v, t) {
    if (![2, 3, 4].includes(d.paso)) return true;
    v.mapaListo ??= {};
    if (v.mapaListo[d.paso]) return true;
    v.mapaDesde ??= {};
    v.mapaDesde[d.paso] ??= t;
    const m = d.mapa;
    const visibleEnAsistente = document.querySelector('.alta-parcela .maplibregl-map')?.getBoundingClientRect().width > 0;
    const quieto = m && visibleEnAsistente && !m.isMoving() && m.areTilesLoaded();
    if (!quieto) v.quietoDesde = null;
    else v.quietoDesde ??= t;
    if ((v.quietoDesde != null && t - v.quietoDesde > QUIETO_MS) || t - v.mapaDesde[d.paso] > TOPE_MAPA_MS) {
        v.mapaListo[d.paso] = true;
    }
    return v.mapaListo[d.paso];
}

// Dónde quedó el equipo (CuadriculaPozo lo deja en su lienzo, en el mundo).
const equipoDibujado = () => {
    try { return JSON.parse(document.querySelector('.alta-parcela .cuadricula-pozo__malla')?.dataset.equipo ?? 'null'); } catch { return null; }
};

// Un recuadro invisible sobre una zona del MAPA (puntos del mundo): es lo que
// driver.js resalta para decir "esto es tu pozo", "aquí van los paneles".
function ponerZona(div, mapa, puntos, margen) {
    if (!div || !mapa || !puntos?.length) return null;
    const r = mapa.getContainer().getBoundingClientRect();
    const ps = puntos.map((p) => mapa.project(p));
    const xs = ps.map((p) => r.left + p.x);
    const ys = ps.map((p) => r.top + p.y);
    const izq = Math.min(...xs) - margen;
    const arr = Math.min(...ys) - margen;
    div.style.transform = `translate3d(${Math.round(izq)}px, ${Math.round(arr)}px, 0)`;
    div.style.width = `${Math.round(Math.max(...xs) + margen - izq)}px`;
    div.style.height = `${Math.round(Math.max(...ys) + margen - arr)}px`;
    return div;
}

// El glosario de cada fase: «¿Qué es…?» en su burbuja (data/explicaciones.js;
// pedido: "que explique qué es el Kc, la separación de goteros…").
const GLOSA = {
    mecate: '¿Qué es un mecate?', kc: '¿Qué es el Kc?', et0: '¿Qué es la ET₀?',
    separacion_goteros: '¿Separación entre goteros?', separacion_cintas: '¿Separación entre cintas?',
    tuberia: '¿Qué es la tubería?', manguera: '¿Y la manguera?', bomba: '¿La bomba?', paneles: '¿Los paneles?',
    temporada: '¿Para qué la temporada?', tu_terreno: '¿Qué es «Tu terreno»?', tierra_automatica: '¿Tierra automática?',
};
const GLOSARIO_DE = {
    '1-resumen': ['mecate'], '1-terreno': ['tu_terreno', 'tierra_automatica'],
    '2-paleta': ['kc'], '2-pintar': ['kc'], '2-libre': ['kc', 'et0'],
    '3-aspersion': ['manguera'], '3-goteo': ['manguera', 'separacion_cintas'],
    '3-cintas': ['separacion_goteros', 'separacion_cintas'],
    '4-pozo': ['tu_terreno'], '4-ver-pozo': ['bomba', 'tuberia'], '4-ver-paneles': ['paneles'], '4-ajustar': ['tuberia', 'manguera'],
    '5-temporada': ['temporada', 'kc'],
};

// La cara de la mascota en cada fase: feliz al lograr algo, preocupada si
// falta algo para seguir, pensativa al explicar.
function animoDeFase(fase, titulo = '') {
    if (titulo.startsWith('¡') || /-seguir$|^4-resultado/.test(fase)) return 'feliz';
    if (fase === '2-falta') return 'preocupado';
    if (/^3-(aspersion|goteo|cintas)|^4-ver|^1-resumen|^5-temporada/.test(fase)) return 'pensativo';
    return 'contento';
}

// El nombre de un cultivo en su chip: el de la paleta y el de «Ya
// repartido» (este sin su cuenta, `.pintor__cultivo-cuenta`).
function nombreChip(el) {
    if (!el) return '';
    const cuenta = el.querySelector('.pintor__cultivo-cuenta')?.textContent ?? '';
    return el.textContent.replace(cuenta, '').replace(/[×✕]/g, '').trim();
}

const visible = (sel) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    return el && el.getBoundingClientRect().width > 0 ? el : null;
};
// La hoja del riego abierta (la de Ionic que está a la vista).
const hojaAbierta = () => [...document.querySelectorAll('ion-modal.hoja-paso.show-modal')].pop() ?? null;
// Donde vive el formulario del riego: la hoja (teléfono) o el paso.
const raizRiego = () => hojaAbierta() ?? document.querySelector('.alta-parcela .paso-riego');
// La opción de un método (por su nombre) del PRIMER cultivo.
const opcionRiego = (raiz, patron) => [...(raiz?.querySelector('[role="radiogroup"]')?.querySelectorAll('.jelly-fila') ?? [])]
    .find((b) => patron.test(b.textContent));


// La orientación del equipo, ENSEÑADA (pedido: "si le das arriba se pone
// arriba, si es abajo se pone abajo, y en automático busca la mejor"): cada
// flecha se toca y se ve dónde quedaron los paneles antes de la siguiente.
const DEMO_ORIENTAR = [
    { flecha: 'Norte', grados: 0, como: 'la flecha de ARRIBA', queda: 'Los paneles quedaron ARRIBA (al norte) del pozo: el recuadro rojo lo muestra.' },
    { flecha: 'Sur', grados: 180, como: 'la flecha de ABAJO', queda: 'Ahora quedaron ABAJO (al sur) del pozo.' },
    { flecha: 'Automático', grados: null, como: 'el botón del CENTRO (automático)', queda: 'En automático se acomodan solos, hacia el camino más corto a tu parcela.' },
];
// El texto de las fases de esa demo (`4-orientar-0`, `4-menu-1`, `4-resultado-2`…).
function textoDemo(fase, t) {
    const [, tipo, n] = fase.match(/^4-(orientar|menu|resultado)-(\d)$/) ?? [];
    const d = DEMO_ORIENTAR[Number(n)];
    if (!d) return null;
    if (tipo === 'resultado') return { titulo: 'Así quedaron', texto: d.queda, siguiente: 'Siguiente' };
    if (tipo === 'menu' || !t) return { titulo: 'Orienta el equipo', texto: `${t ? 'Toca' : 'Haz clic en'} ${d.como}: así se elige hacia dónde van los paneles desde el pozo.` };
    return { titulo: 'Orienta el equipo', texto: `Mantén presionado el pozo SIN moverlo: se abre un menú con flechas. Ahí toca ${d.como}.` };
}

function guion(t) {
    const toca = t ? 'Toca' : 'Haz clic en';
    return {
        '1-resumen': {
            titulo: 'Lo que marcaste',
            texto: 'SUPERFICIE: cuántos mecates mide (un mecate son 20 × 20 m). EQUIVALE A: lo mismo en metros cuadrados y hectáreas. ESQUINAS: cuántas marcaste. Comprueba que sea la tierra que querías. Si una palabra o un dato no lo entiendes, toca el «?» que lleva al lado, o las preguntas «¿Qué es…?» de esta burbuja: te lo explico.',
            siguiente: 'Entendido',
        },
        // Lo que dicen los mapas de la zona: tierra, pendiente, agua cerca.
        '1-terreno': {
            titulo: 'Tu terreno',
            texto: 'Aquí te digo lo que muestran los mapas de tu zona: cómo es la tierra (arcilla, arena y pH), si hay pendiente o agua cerca. El color dice qué tan importante es: amarillo es lo importante, azul conviene saberlo y gris es solo un dato. Es aproximado, de unos 250 m: no cambia el cálculo, salvo la tierra: si no eliges la tuya, calculo con la que estima el mapa.',
            siguiente: 'Entendido',
        },
        1: { titulo: 'Revisa lo que marcaste', texto: `Si el área y la forma están bien, ${toca.toLowerCase()} «Continuar»; si no, «Atrás» te regresa al mapa. Si quieres oír de nuevo lo de «Tu terreno» (la tierra, la pendiente, el agua cerca), toca «Repetir la explicación».` },
        '2-paleta': { titulo: '¿Qué siembras?', texto: `${toca} un cultivo para elegirlo.` },
        '2-pintar': {
            titulo: 'Pinta tus mecates',
            // UN mecate: con una parcela chica, arrastrar la cubría entera de
            // golpe y el paso se saltaba (reportado). Arrastrar va en el libre.
            texto: `${toca} UN mecate, el que señala la ${t ? 'mano' : 'flecha'}: se pinta con ese cultivo.`,
        },
        // Mezclar: un segundo cultivo (se puede pintar encima del primero).
        '2-otro': {
            titulo: '¿Siembras algo más?',
            texto: `Si mezclas cultivos, ${toca.toLowerCase()} otro y pinta sus mecates (también se pinta ENCIMA). Si todo es lo mismo, toca «Siguiente».`,
            siguiente: 'Siguiente',
        },
        '2-quitar': {
            titulo: 'Para quitar un cultivo',
            texto: 'De unos mecates: elige «Sin usar» y pinta encima. De toda la parcela: toca la × de su nombre en «Ya repartido».',
            siguiente: 'Entendido',
        },
        '2-libre': {
            titulo: 'Déjala como la siembras',
            texto: `Reparte tus cultivos como de verdad van en tu parcela; se puede pintar ENCIMA de lo ya pintado (para varios mecates de una vez, ${t ? 'arrastra el dedo' : 'mantén el clic y arrastra'}). Cuando quede así, toca «Listo».`,
            siguiente: 'Listo',
        },
        '2-falta': {
            titulo: 'Falta un cultivo',
            texto: `Para seguir, al menos un mecate debe llevar un cultivo («Sin usar» no cuenta). ${toca} uno y pinta.`,
        },
        '2-seguir': {
            titulo: 'Reparto listo',
            texto: `${toca} «Continuar» para elegir cómo riegas.`,
        },
        '3-barra': { titulo: '¿Cómo riegas?', texto: `${toca} «Cómo riegas» para elegir el método de riego.` },
        '3-form': {
            titulo: 'Elige el método',
            texto: 'Elige goteo o aspersión para cada cultivo, o marca «Regar todos los cultivos igual».',
        },
        // El riego, explicado: primero aspersión, luego goteo (y sus cintas),
        // y al final se elige libre (pedido tal cual).
        // Explicaciones, no órdenes: se avanza con «Siguiente» y se puede
        // elegir lo que sea mientras tanto. Antes había que TOCAR aspersión y
        // luego goteo en el primer cultivo para seguir: con goteo ya elegido
        // obligaba a cambiarlo, y eligiendo en otro cultivo o con «Regar
        // todos igual» no se enteraba y el paso se quedaba trabado
        // (reportado).
        '3-aspersion': {
            titulo: 'Aspersión',
            texto: 'Unos aspersores giran y riegan como lluvia, mojando un círculo alrededor. Sirve para cultivos tupidos y no lleva manguera en cada surco.',
            siguiente: 'Siguiente',
        },
        '3-goteo': {
            titulo: 'Goteo',
            texto: 'Unas mangueras (cintas) con goteros sueltan el agua gota a gota junto a la planta: gasta menos agua y no moja las hojas.',
            siguiente: 'Siguiente',
        },
        '3-cintas': {
            titulo: 'Cada cuánto van los goteros',
            texto: 'Con goteo se elige cada cuánto trae goteros la cinta. Si no lo sabes, deja el que viene marcado.',
            siguiente: 'Entendido',
        },
        '3-libre': {
            titulo: 'Ahora elige tú',
            texto: 'Elige aspersión o goteo para cada cultivo, el que prefieras. Cuando termines, toca «Listo».',
            siguiente: 'Listo',
        },
        '3-seguir': { titulo: 'El riego está listo', texto: 'Toca «Continuar» para marcar dónde está tu pozo.' },
        '4-pozo': {
            titulo: 'Marca tu pozo',
            texto: `${toca} el mapa donde está tu pozo. Si no sabes dónde, usa «¿No sabes dónde marcarlo?». Si el sitio tiene agua, poca vegetación o una construcción pegada, te lo aviso abajo: es una sugerencia, tú decides.`,
        },
        // Antes de pedir moverlo, se ENSEÑA qué es cada cosa, con la cámara
        // encima (pedido: "mira, esta zona es tu pozo, esta otra los paneles").
        '4-ver-pozo': {
            titulo: 'Este es tu pozo',
            texto: 'El pin rojo es tu pozo, con su bomba. De aquí sale la tubería hasta tus mecates.',
            siguiente: 'Siguiente',
        },
        '4-ver-paneles': {
            titulo: 'Aquí van los paneles',
            texto: 'El recuadro rojo es el lugar que ocupan los paneles solares que mueven la bomba. Debe quedar en un sitio libre, FUERA de tus mecates.',
            siguiente: 'Siguiente',
        },
        '4-ajustar': {
            titulo: 'Acomoda tu pozo',
            texto: t
                ? 'Si no está justo ahí, mantén presionado el pozo hasta que se levante, llévalo a su lugar y suéltalo. ¿Lo marcaste por error? Quítalo con la X roja de arriba. Procura que la bomba y los paneles queden FUERA de tus mecates.'
                : 'Si no está justo ahí, presiona el pozo, llévalo a su lugar y suéltalo. ¿Lo marcaste por error? Toca «Quitar el pozo» y vuelves a elegir una distancia. Procura que la bomba y los paneles queden FUERA de tus mecates.',
            siguiente: 'Ya está',
        },
        '4-orientar-libre': {
            titulo: 'Ahora elige tú',
            texto: t
                ? 'Mantén presionado el pozo y elige hacia dónde quieres los paneles, o déjalos en automático. Cuando quede, toca «Listo».'
                : 'Elige con las flechas hacia dónde quieres los paneles, o déjalos en automático. Cuando quede, toca «Listo».',
            siguiente: 'Listo',
        },
        '4-seguir': { titulo: 'Pozo listo', texto: 'Ya va con su bomba, sus paneles y su tubería. Dime en «¿Este pozo ya existe?» (abajo, o en los tres puntos de la pantalla completa) si ya lo tienes o hay que hacerlo: solo sirve para llevar la cuenta, no cambia el cálculo. Después toca «Continuar».' },
        // Qué hace la temporada en el cálculo (brain: la peor fecha de la
        // ventana; sin ella, todo el año).
        '5-temporada': {
            titulo: '¿Cuándo siembras?',
            texto: 'Tu cultivo no bebe igual todo su ciclo: recién sembrado pide poco y crecido, lo más. Si eliges tu temporada, calculo con la fecha de siembra que MÁS agua pide dentro de ella: si siembras con las lluvias, el sistema sale más chico. Si no sabes o siembras en cualquier época, deja «No sé»: lo calculo con tu cultivo crecido en lo más seco, que es lo más seguro.',
            siguiente: 'Entendido',
        },
        '5-nombre': {
            titulo: 'Ponle nombre',
            texto: 'Escribe un nombre para tu parcela, por ejemplo «Milpa del norte», y toca «Listo».',
            siguiente: 'Listo',
        },
        '5-seguir': {
            titulo: '¡Último paso!',
            texto: 'Toca el botón de guardar para quedarte con tu parcela. Después puedes editarla para probar otros métodos de riego, más zonas y más opciones.',
        },
    };
}

// Los pasos LIBRES: tras explicarlos, la mano se retira (se quedaba latiendo
// encima de lo que se trabajaba; reportado).
const LIBRES = new Set(['2-libre', '3-libre', '4-orientar-libre']);
// Pasos del pozo en que se TRABAJA sobre el mapa: la burbuja tapaba la bomba
// y los paneles. Al terminar Hojita de hablar se oculta sola (como en el
// trazo) y la mano sigue enseñando el gesto; con «Guía» vuelve (pedido).
const AUTO_OCULTAR = new Set(['4-pozo', '4-ajustar', '4-orientar-libre']);
// Las explicaciones del pozo y los paneles: burbuja ARRIBA y el equipo
// encuadrado debajo (se encimaba con la regla y el equipo; reportado).
const EQUIPO_ABAJO = /^(4-ver-|4-resultado-)/;
// Respiro tras cambiar de paso del asistente y cuánto tiene que sostenerse
// una fase antes de enfocarla (ver `objetivo`).
const ASENTAR_PASO_MS = 350;
const SOSTENER_FASE_MS = 120;

export default function GuiaAsistente({ paso, mapa, vertices, nCultivos, mecatesLibres = [], puedeSeguir, hojaRiego, onSaltar, onReiniciar, onAnterior = null, onIrAlPaso = null }) {
    const [tactil] = useState(esTactil);
    const [fase, setFase] = useState(null);
    // «Pintar más»: el paso 2 se queda libre hasta «Listo».
    // Volver a enfocar la MISMA fase: su pieza apareció o cambió (la hoja del
    // riego aún se estaba abriendo y el foco se quedaba sin pieza).
    const [refoco, setRefoco] = useState(0);
    // El término del glosario abierto (o null).
    const [glosa, setGlosa] = useState(null);
    // Oculta en ESTE paso del asistente («Ocultar» de la burbuja): queda la
    // pastilla «Ver la guía». Al cambiar de paso vuelve sola.
    const [ocultaEn, setOcultaEn] = useState(null);
    const oculta = ocultaEn === paso;
    // Dónde se monta «Guía» (la fila de botones del mapa) y si ya se dijo
    // «¡Aquí sigo!» (una vez).
    const [ranura, setRanura] = useState(null);
    const [desdeOculta, setDesdeOculta] = useState(null);
    const vivo = useRef({ d: null, fase: null, apretado: false, soltoEn: 0, refrescoEn: 0, visto: null });
    const datos = useRef({});
    // El recuadro de las zonas del mapa que se explican (ver `ponerZona`).
    const zonaRef = useRef(null);
    useEffect(() => {
        const div = document.createElement('div');
        div.className = 'guia-zona';
        document.body.appendChild(div);
        zonaRef.current = div;
        return () => { div.remove(); zonaRef.current = null; };
    }, []);
    useLayoutEffect(() => {
        datos.current = { paso, mapa, vertices, nCultivos, mecatesLibres, puedeSeguir, hojaRiego, onSaltar, onReiniciar, onAnterior, onIrAlPaso, oculta };
    });
    // «Ocultar» y volver («Guía»).
    const ocultar = (desde) => {
        // En los pasos de trabajo del pozo la frase sigue aunque se oculte.
        if (AUTO_OCULTAR.has(vivo.current.fase)) soltarDeBurbuja();
        setDesdeOculta(desde ?? null);
        setOcultaEn(datos.current.paso);
    };
    const mostrar = () => { vivo.current.vuelve = true; setOcultaEn(null); };

    // La tarjeta de ayuda del paso se calla mientras tanto.
    useEffect(() => {
        fijarTutorialActivo(true);
        return () => fijarTutorialActivo(false);
    }, []);

    // driver.js, y si el dedo (o el clic) está apretado: pintando.
    useEffect(() => {
        const v = vivo.current;
        v.d = driver({ ...BASE_DRIVER, animate: animacionesActivas() });
        const baja = () => { v.apretado = true; };
        const sube = () => { v.apretado = false; v.soltoEn = performance.now(); };
        window.addEventListener('pointerdown', baja, true);
        window.addEventListener('pointerup', sube, true);
        window.addEventListener('pointercancel', sube, true);
        return () => {
            v.d?.destroy();
            v.d = null;
            window.removeEventListener('pointerdown', baja, true);
            window.removeEventListener('pointerup', sube, true);
            window.removeEventListener('pointercancel', sube, true);
        };
    }, []);

    // En qué momento del paso está, por lo que se ve.
    const calcularFase = (t) => {
        const d = datos.current;
        const v = vivo.current;
        if (hayAvisoEncima()) return 'pausa';
        if (!mapaListo(d, v, t)) return 'pausa';
        switch (d.paso) {
            case 1:
                if (!v.vioResumen && visible(RESUMEN)) return '1-resumen';
                // «Tu terreno» sale cuando el servidor contesta: si llega después,
                // se explica entonces.
                if (!v.vioTerreno && visible(TERRENO)) return '1-terreno';
                return '1';
            case 2: {
                // Como el riego (pedido): pintar uno → mezclar con otro →
                // cómo quitar → reparto libre, y «Listo» para seguir.
                // Nada obliga a borrar ni a mezclar: cada parte se puede pasar
                // con su botón y al final se deja como se quiere (pedido).
                if (v.cultivosListo) return d.puedeSeguir ? '2-seguir' : '2-falta';
                if (v.vioQuitar) return '2-libre';
                if (v.vioOtro) return '2-quitar';
                const usados = v.usados ?? [];
                const pintando = v.apretado || t - v.soltoEn < RESPIRO_PINTAR_MS;
                // Mezcló (dos cultivos) o ya pasó por «otro» y dejó de pintar.
                if (usados.length >= 2 && !pintando) { v.vioOtro = true; return '2-quitar'; }
                // «Sin usar» armado no es un cultivo: se pide uno.
                const armado = nombreChip(document.querySelector('.pintor__pincel--activo'));
                const activo = /sin usar/i.test(armado) ? '' : armado;
                if (!activo) return usados.length ? '2-otro' : '2-paleta';
                // Sin mecates libres no hay más que pintar: se sigue YA (se
                // quedaba pidiendo pintar con todo pintado; reportado).
                if (!d.mecatesLibres.length && !v.apretado && usados.length) return usados.length >= 2 ? '2-quitar' : '2-otro';
                const usado = usados.includes(activo);
                if (usado && (v.fase === '2-otro' || !pintando)) return '2-otro';
                return '2-pintar';
            }
            case 3: {
                if (v.riegoListo) {
                    if (d.puedeSeguir) return '3-seguir';
                    return !d.hojaRiego && visible(BARRA_RIEGO) ? '3-barra' : '3-form';
                }
                // En el teléfono el riego vive en una hoja: primero abrirla.
                if (!d.hojaRiego && visible(BARRA_RIEGO)) return '3-barra';
                const raiz = raizRiego();
                // La hoja aún entrando o el catálogo cargando: se espera (si
                // no, daba por vistos aspersión y goteo sin enseñarlos).
                if (!raiz || (!opcionRiego(raiz, /./) && raiz.querySelector('.esqueleto__textos'))) return 'pausa';
                // Se explican los dos (con «Siguiente»); si no hay opciones a la
                // vista (con «Regar todos igual»), se dan por vistos.
                if (!v.vioAspersion) {
                    if (opcionRiego(raiz, /aspers/i)) return '3-aspersion';
                    v.vioAspersion = true;
                }
                if (!v.vioGoteo) {
                    if (opcionRiego(raiz, /goteo/i)) return '3-goteo';
                    v.vioGoteo = true;
                }
                if (!v.vioCintas && raiz?.querySelector('.paso-goteros')) return '3-cintas';
                return '3-libre';
            }
            case 4:
                if (!d.puedeSeguir) return '4-pozo';
                if (!v.vistoPozo && equipoDibujado()) return '4-ver-pozo';
                if (!v.vistoPaneles && equipoDibujado()) return '4-ver-paneles';
                if (!v.pozoAcomodado) return '4-ajustar';
                if (v.orientado) return '4-seguir';
                {
                    const i = v.demo ?? 0;
                    const menu = visible(MENU_POZO);
                    if (i >= DEMO_ORIENTAR.length) return menu ? '4-menu-libre' : '4-orientar-libre';
                    // Tocó la flecha de la demo: se enseña cómo quedó. Por la
                    // orientación que el pozo DIBUJÓ (en el teléfono la
                    // brújula vive en un menú que se cierra al elegir).
                    if (v.demoHecha === i) return `4-resultado-${i}`;
                    const ahora = equipoDibujado()?.orientacion ?? null;
                    const quiero = DEMO_ORIENTAR[i].grados;
                    if (v.demoPara !== i) { v.demoPara = i; v.demoOrigen = ahora; v.demoMenu = false; }
                    if (menu) v.demoMenu = true;
                    if (!menu && ahora === quiero && (v.demoOrigen !== quiero || v.demoMenu)) {
                        v.demoHecha = i;
                        return `4-resultado-${i}`;
                    }
                    return menu ? `4-menu-${i}` : `4-orientar-${i}`;
                }
            case 5: {
                if (!v.vioTemporada && visible('.alta-parcela__temporada')) return '5-temporada';
                const escribiendo = document.activeElement?.matches?.('.alta-parcela .campo__entrada');
                return d.puedeSeguir && !escribiendo ? '5-seguir' : '5-nombre';
            }
            default: return null;
        }
    };

    // Lo que se resalta en cada fase.
    const piezaDe = (f) => {
        switch (f) {
            case '2-paleta': return visible('.pintor__paleta');
            case '2-pintar': return datos.current.mapa?.getContainer() ?? null;
            // La página entera: se puede elegir otro cultivo Y pintar.
            case '2-otro': case '2-quitar': case '2-libre': case '2-falta': return visible(ASISTENTE) ?? visible(CONTENIDO);
            case '4-pozo': case '4-ajustar': return visible(CONTENIDO);
            case '4-ver-pozo': return ponerZona(zonaRef.current, datos.current.mapa, [equipoDibujado()?.pozo].filter(Boolean), 34);
            case '4-ver-paneles': return ponerZona(zonaRef.current, datos.current.mapa, equipoDibujado()?.paneles, 12);
            case '4-menu-libre': return visible(MENU_POZO);
            case '3-barra': return visible(BARRA_RIEGO);
            case '1-resumen': return visible(RESUMEN);
            case '1-terreno': return visible(TERRENO);
            default: break;
        }
        // La demo de la orientación (y su parte libre).
        if (/^4-resultado-/.test(f)) return ponerZona(zonaRef.current, datos.current.mapa, equipoDibujado()?.paneles, 12);
        if (/^4-menu-/.test(f)) return visible(MENU_POZO);
        // Táctil: todo el contenido (el pozo se mantiene presionado);
        // escritorio: la sección de la orientación, debajo del mapa.
        if (/^4-orientar-/.test(f)) {
            return esTactil()
                ? visible(CONTENIDO)
                : document.querySelector('.alta-parcela .cuadricula-pozo__brujula')?.closest('.cuadricula-pozo__seccion') ?? visible(CONTENIDO);
        }
        switch (f) {
            // El formulario entero, no la opción: se puede elegir en cualquier
            // cultivo o en «Regar todos igual» mientras se explica.
            case '3-aspersion':
            case '3-goteo': return hojaAbierta()?.querySelector('.hoja-paso__pagina') ?? visible('.paso-riego');
            case '3-cintas': return raizRiego()?.querySelector('.paso-goteros') ?? null;
            case '3-libre': return hojaAbierta()?.querySelector('.hoja-paso__pagina') ?? visible('.paso-riego');
            case '3-form': return hojaAbierta()?.querySelector('.hoja-paso__pagina') ?? visible('.paso-riego');
            case '5-temporada': return visible('.alta-parcela__temporada');
            case '5-nombre': {
                const campo = visible(NOMBRE);
                return campo?.closest('ion-item') ?? campo?.parentElement ?? null;
            }
            // Con la hoja del riego abierta, su propio «Continuar» (el de
            // abajo queda detrás de la hoja).
            default: return hojaAbierta()?.querySelector('.alta-parcela__seguir-hoja') ?? visible(SEGUIR);
        }
    };

    // Las banderas de lo ya explicado en cada paso: todas a `valor` (saltar
    // el paso = todo visto; repetirlo = nada visto) y se vuelve a enfocar.
    const marcarPaso = (valor) => {
        const v = vivo.current;
        const flags = {
            1: ['vioResumen', 'vioTerreno'],
            2: ['vioOtro', 'vioQuitar', 'cultivosListo'],
            3: ['vioAspersion', 'vioGoteo', 'vioCintas', 'riegoListo'],
            4: ['vistoPozo', 'vistoPaneles', 'pozoAcomodado', 'orientado'],
            5: ['vioTemporada'],
        }[datos.current.paso] ?? [];
        flags.forEach((k) => { v[k] = valor; });
        if (datos.current.paso === 4) {
            v.demo = valor ? DEMO_ORIENTAR.length : 0;
            v.demoHecha = null;
            v.demoPara = null;
            v.encuadreEquipo = false;
        }
        // Repetir los cultivos: también suelta el cultivo elegido (quedaba
        // armado; reportado).
        if (!valor && datos.current.paso === 2) document.querySelector('.pintor__pincel--activo')?.click();
        v.fase = null;
        setRefoco((r) => r + 1);
    };

    // Ocultarse sola al terminar de decirla (una vez por fase); sin voz o si
    // no llega a hablar, al tiempo de leerla.
    useEffect(() => {
        if (!AUTO_OCULTAR.has(fase) || oculta) return undefined;
        const v = vivo.current;
        if (v.autoOculto === fase) return undefined;
        let reloj = 0;
        const ocultarYa = () => {
            if (datos.current.oculta || vivo.current.fase !== fase) return;
            v.autoOculto = fase;
            const r = document.querySelector('.driver-popover.tutorial-pop')?.getBoundingClientRect();
            soltarDeBurbuja();
            ocultar(r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
        };
        const quitar = alTerminarDeHablar((texto) => {
            const titulo = document.querySelector('.driver-popover.tutorial-pop .driver-popover-title')?.textContent ?? '';
            if (titulo && texto.startsWith(titulo.trim())) reloj = setTimeout(ocultarYa, 600);
        });
        const sinVoz = setTimeout(() => {
            if (vozActiva() && hablando()) return;
            const texto = document.querySelector('.driver-popover.tutorial-pop .driver-popover-description')?.textContent ?? '';
            reloj = setTimeout(ocultarYa, Math.max(3500, texto.length * 65 - 2500));
        }, 2500);
        return () => { quitar(); clearTimeout(reloj); clearTimeout(sinVoz); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fase, oculta]);

    // Toda la guía de nuevo: cada explicación sin ver, y al paso 1. Lo que
    // la persona ya hizo se queda.
    const reiniciarGuia = () => {
        const v = vivo.current;
        for (const k of ['vioResumen', 'vioTerreno', 'vioOtro', 'vioQuitar', 'cultivosListo', 'vioAspersion', 'vioGoteo', 'vioCintas',
            'riegoListo', 'vistoPozo', 'vistoPaneles', 'pozoAcomodado', 'orientado', 'vioTemporada']) v[k] = false;
        v.demo = 0;
        v.demoHecha = null;
        v.demoPara = null;
        v.encuadreEquipo = false;
        v.fase = null;
        datos.current.onIrAlPaso?.(1);
        setRefoco((r) => r + 1);
    };

    // Cada fase: su foco y su burbuja.
    useEffect(() => {
        const d = vivo.current.d;
        if (!d || !fase) return undefined;
        // Una alerta o un aviso encima: fuera la capa hasta que se cierre.
        if (fase === 'pausa' || oculta) { d.destroy(); return undefined; }
        const g = guion(tactil)[fase] ?? textoDemo(fase, tactil);
        if (!g) return undefined;
        // Al ver el equipo: el mapa a la vista y la cámara, UNA vez, sobre el
        // pozo, los paneles Y la parcela. Solo el equipo, de cerca, dejaba la
        // parcela fuera y el paso del pozo re-encuadraba de golpe (su
        // "parcela fuera de la vista" en CuadriculaPozo): el zoom brincaba
        // hacia atrás (reportado).
        if (fase === '4-ver-pozo' || /^4-resultado-/.test(fase)) {
            document.querySelector('.alta-parcela .maplibregl-map')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        }
        if (fase === '4-ver-pozo' && !vivo.current.encuadreEquipo) {
            vivo.current.encuadreEquipo = true;
            const m = datos.current.mapa;
            const eq = equipoDibujado();
            if (m && eq) {
                const todos = [eq.pozo, ...eq.paneles, ...(datos.current.vertices ?? [])];
                const lngs = todos.map((p) => p[0]);
                const lats = todos.map((p) => p[1]);
                m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
                    // Arriba, el sitio de la burbuja; a la izquierda, la regla.
                    padding: {
                        top: Math.round(m.getContainer().clientHeight * 0.42), bottom: 50,
                        left: 72, right: 56,
                    },
                    maxZoom: 19,
                    duration: animacionesActivas() ? 700 : 0,
                });
            }
        }
        const pieza0 = piezaDe(fase);
        vivo.current.pieza = pieza0;
        // Lo resaltado, a la vista (el riego en escritorio va bajo el mapa).
        pieza0?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        const grande = fase === '2-pintar' || fase === '2-otro' || fase === '2-quitar' || fase === '2-libre' || fase === '2-falta'
            || fase === '4-pozo' || fase === '4-ajustar' || EQUIPO_ABAJO.test(fase)
            || (/^4-orientar-/.test(fase) && tactil);
        // Cuando lo que se resalta ya está quieto (la hoja, el desplazamiento).
        const enfocar = () => {
            if (vivo.current.d !== d) return;
            // Vuelve de «Ocultar»: entra con su animación (una vez).
            const vuelve = vivo.current.vuelve;
            vivo.current.vuelve = false;
            const pieza = piezaDe(fase);
            vivo.current.pieza = pieza;
            d.setConfig({ ...BASE_DRIVER, animate: animacionesActivas(), stagePadding: grande ? 0 : 6, stageRadius: grande ? 0 : 14 });
            d.highlight({
                element: pieza ?? undefined,
                popover: {
                    title: g.titulo,
                    // En los pasos libres, la guía misma dice que se puede quitar.
                    description: LIBRES.has(fase) ? `${g.texto} Si te estorbo, toca «Ocultar»: vuelvo con «Guía».` : g.texto,
                    popoverClass: `tutorial-pop${grande ? ' tutorial-pop--arriba' : ''}${vuelve ? ' tutorial-pop--vuelve' : ''}`,
                    // Lo de abajo (Continuar, la barra del riego): la burbuja
                    // ENCIMA (al lado elegía taparlo en el teléfono).
                    ...(pieza && pieza.getBoundingClientRect().top > window.innerHeight / 2 ? { side: 'top', align: 'center' } : {}),
                    showButtons: g.siguiente ? ['previous', 'next', 'close'] : ['previous', 'close'],
                    prevBtnText: TEXTO_SALIR,
                    nextBtnText: g.siguiente,
                    doneBtnText: g.siguiente,
                    // Salir pide confirmación (se salía de un toque; pedido).
                    onPrevClick: () => confirmarSalida(() => { avisoInfo(TEXTO_RETOMAR); datos.current.onSaltar?.(); }),
                    onCloseClick: () => confirmarSalida(() => { avisoInfo(TEXTO_RETOMAR); datos.current.onSaltar?.(); }),
                    onPopoverRender: conAcciones(fase === '1' || fase === '1-resumen' || fase === '1-terreno' || fase === 'pausa' ? {
                        animo: animoDeFase(fase, g.titulo),
                        glosario: (GLOSARIO_DE[fase] ?? []).map((k) => ({ texto: GLOSA[k], alPulsar: () => setGlosa(k) })),
                        // «Repetir la explicación» de lo que se marcó (resumen y
                        // «Tu terreno»), sin tocar lo hecho.
                        repetir: fase === '1' ? () => { marcarPaso(false); } : null,
                        reiniciarTodo: fase === '1' && datos.current.onIrAlPaso ? () => reiniciarGuia() : null,
                    } : {
                        animo: animoDeFase(fase, g.titulo),
                        glosario: (GLOSARIO_DE[fase] ?? []).map((k) => ({ texto: GLOSA[k], alPulsar: () => setGlosa(k) })),
                        // Volver un paso del asistente, y esconder la guía
                        // para trabajar sin la burbuja encima.
                        // En el paso 1, «Paso anterior» vuelve al trazo (no había por dónde;
                        // reportado).
                        anterior: datos.current.onAnterior ? () => datos.current.onAnterior?.() : null,
                        ocultar,
                        sugerirOcultar: LIBRES.has(fase),
                        // La explicación de este paso, dada por vista: queda
                        // su «Continuar» (o lo que falte para seguir).
                        saltarPaso: () => { marcarPaso(true); },
                        // La explicación del paso, de nuevo, SIN borrar lo hecho
                        // (antes vaciaba el paso entero: todo lo pintado;
                        // reportado como "repite todo").
                        repetir: () => { marcarPaso(false); },
                        // ↺ en la cabecera: toda la guía desde el paso 1.
                        reiniciarTodo: datos.current.onIrAlPaso ? () => reiniciarGuia() : null,
                    }),
                    onNextClick: () => {
                        // Deja de escribir: con nombre, pasa a guardar.
                        if (fase === '5-nombre') document.activeElement?.blur?.();
                        else if (fase === '1-resumen') vivo.current.vioResumen = true;
                        else if (fase === '1-terreno') vivo.current.vioTerreno = true;
                        else if (fase === '5-temporada') vivo.current.vioTemporada = true;
                        else if (fase === '4-ajustar') vivo.current.pozoAcomodado = true;
                        else if (fase === '4-ver-pozo') vivo.current.vistoPozo = true;
                        else if (fase === '3-cintas') vivo.current.vioCintas = true;
                        else if (fase === '3-aspersion') vivo.current.vioAspersion = true;
                        else if (fase === '3-goteo') vivo.current.vioGoteo = true;
                        else if (fase === '2-otro') vivo.current.vioOtro = true;
                        else if (fase === '2-quitar') vivo.current.vioQuitar = true;
                        else if (fase === '2-libre') vivo.current.cultivosListo = true;
                        else if (fase === '3-libre') vivo.current.riegoListo = true;
                        else if (fase === '4-ver-paneles') vivo.current.vistoPaneles = true;
                        else if (/^4-resultado-/.test(fase)) vivo.current.demo = (vivo.current.demo ?? 0) + 1;
                        else if (fase === '4-orientar-libre') vivo.current.orientado = true;
                    },
                },
            });
        };
        return enfocarCuandoQuieto(() => piezaDe(fase), enfocar);
    }, [fase, tactil, refoco, oculta]);

    // La parcela en pantalla: su centro, y junto a ella por fuera (el pozo).
    const parcela = () => {
        const { mapa: m, vertices: vs } = datos.current;
        if (!m || !vs?.length) return null;
        const r = m.getContainer().getBoundingClientRect();
        const ps = vs.map((p) => m.project(p));
        const xs = ps.map((p) => p.x);
        const ys = ps.map((p) => p.y);
        const [izq, der, arr, aba] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        // El pozo: por fuera de la parcela si hay mapa libre ahí; si la
        // parcela llena la vista, dentro, cerca de una esquina. Libre = el
        // lienzo del mapa (la regla del borde se comía el toque; medido).
        const libre = (x, y) => {
            const e = document.elementFromPoint(x, y);
            return e?.classList?.contains('maplibregl-canvas') || e?.closest?.('.pintor__lienzo, .cuadricula-pozo__malla');
        };
        const candidatos = [
            [izq - 40, (arr + aba) / 2], [der + 40, (arr + aba) / 2], [(izq + der) / 2, aba + 40],
            [izq + 36, aba - 36], [der - 36, aba - 36],
        ].map(([x, y]) => ({ x: r.left + x, y: r.top + y }))
            .filter((p) => p.x > r.left + 8 && p.x < r.right - 8 && p.y > r.top + 8 && p.y < r.bottom - 8);
        return {
            centro: { x: r.left + xs.reduce((a, b) => a + b, 0) / xs.length, y: r.top + ys.reduce((a, b) => a + b, 0) / ys.length },
            fuera: candidatos.find((p) => libre(p.x, p.y)) ?? candidatos[candidatos.length - 1],
        };
    };

    // Las fases que solo explican: la mano enseña lo explicado y luego va al
    // botón de la burbuja (pedido: "que diga ya terminaste, dale a
    // Entendido"; los botones se quedaban estáticos).
    const explicar = (t, o) => {
        const boton = document.querySelector('.driver-popover-next-btn');
        if (boton?.offsetWidth && t - (vivo.current.faseDesde ?? t) > 2200) return { punto: centroDe(boton), enBurbuja: true };
        return o;
    };

    // Cada cuadro: la fase (si cambió, se vuelve a enfocar), el foco al día
    // (el contenido del asistente se desplaza) y dónde va la mano.
    const objetivo = (t) => {
        const v = vivo.current;
        // Al cambiar de paso del asistente (Continuar, Atrás, «Paso
        // anterior») la pantalla nueva tarda en asentarse: un respiro sin
        // burbuja, y luego una fase tiene que SOSTENERSE un momento antes de
        // enfocarla. Sin esto, al ir hacia atrás se encadenaban burbujas de
        // lo que se veía a medio cambiar (reportado: "se satura de info y ya
        // luego la muestra bien").
        if (datos.current.paso !== v.pasoVisto) { v.pasoVisto = datos.current.paso; v.pasoDesde = t; }
        const f = t - (v.pasoDesde ?? 0) < ASENTAR_PASO_MS ? 'pausa' : calcularFase(t);
        if (f !== v.candidata) { v.candidata = f; v.candidataDesde = t; }
        if (f !== v.fase && t - v.candidataDesde >= SOSTENER_FASE_MS) { v.fase = f; v.faseDesde = t; setFase(f); }
        // Dónde va «Guía» cuando está oculta: en la fila de botones del mapa.
        const ranuraAhora = document.querySelector('.alta-parcela .pintor__controles-capa')
            ?? document.querySelector('.alta-parcela .pintor');
        if (ranuraAhora !== v.ranura) { v.ranura = ranuraAhora; setRanura(ranuraAhora); }
        // Oculta en los pasos de trabajo del pozo: la mano sigue con su gesto.
        if (datos.current.oculta && !AUTO_OCULTAR.has(v.fase)) return null;
        // Mientras la fase no se asienta, la mano espera.
        if (f !== v.fase) return null;
        if (LIBRES.has(f) && t - v.faseDesde > 6000) return null;
        // Los cultivos ya pintados (chips de «Ya repartido»).
        // («Sin usar» no es un cultivo.)
        // De la lista «Ya repartido» (su nombre en el aria-label: «Quitar
        // Calabaza de 8 mecates»); el rótulo del mapa se partía en bloques.
        // En el teléfono esa lista no está: también los rótulos del mapa
        // («Calabaza · 3 mecates», su primer <span> es el nombre).
        v.usados = [...new Set([
            ...[...document.querySelectorAll('.pintor__cuenta .pintor__chip')]
                .map((c) => c.getAttribute('aria-label')?.match(/^Quitar (.+) de \d+/)?.[1]?.replace(/^"|"$/g, '') ?? ''),
            ...[...document.querySelectorAll('.pintor__cultivo-chip > span:not(.pintor__cultivo-cuenta)')].map((e) => e.textContent.trim()),
        ])].filter((nm) => nm && !/sin usar/i.test(nm));
        // El foco al día SOLO si lo resaltado se movió (el contenido se
        // desplaza): `refresh` a ciegas cada 250 ms reiniciaba el fundido de
        // la burbuja y se veía medio transparente (reportado). La caja se
        // mira CADA cuadro: con el chequeo cada 250 ms el foco iba a saltos
        // detrás del desplazamiento (reportado en el riego). `refresh` solo
        // recoloca el hueco y la burbuja, sin transición.
        if (f && f !== 'pausa' && f === v.fase) {
            const cambio = t - v.refrescoEn > 250;
            if (cambio) v.refrescoEn = t;
            const pieza = cambio ? piezaDe(f) : v.pieza;
            if (pieza !== v.pieza) setRefoco((r) => r + 1);
            else {
                const r = pieza?.getBoundingClientRect();
                const caja = r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '';
                if (caja !== v.caja) { v.caja = caja; v.d?.refresh(); }
            }
        }
        switch (f) {
            case '2-paleta': return { punto: centroDe(CULTIVO) };
            case '1-resumen': return explicar(t - 1500, { punto: centroDe(`${RESUMEN} ion-item, ${RESUMEN} .renglon`), gesto: 'senalar' });
            case '1-terreno': return explicar(t - 1500, { punto: centroDe(`${TERRENO} .avisos-sitio__item`), gesto: 'senalar' });
            case '2-quitar': return explicar(t, { punto: centroDe('.pintor__pincel--sinusar'), gesto: 'senalar' });
            case '2-libre': return explicar(t - 4000, { punto: centroDe('.pintor__paleta'), gesto: 'senalar' });
            case '2-falta': return { punto: centroDe(CULTIVO) };
            case '2-otro': {
                // Un cultivo que aún no se usó.
                const libre = [...document.querySelectorAll(CULTIVO)].find((c) => !v.usados.includes(nombreChip(c)));
                return { punto: centroDe(libre ?? document.querySelector(CULTIVO)) };
            }
            case '2-pintar': {
                // En un mecate SIN pintar (su centro), no en el centro de la
                // parcela: con 2×2 caía en la raya entre cuatro (reportado).
                const m = datos.current.mapa;
                const libre = datos.current.mecatesLibres[0];
                if (!m || !libre) {
                    // Sin mecates libres (mezclando: se pinta encima): a medio
                    // camino entre la 1a esquina y el centro, dentro de un
                    // mecate y no en la raya entre cuatro.
                    const c = parcela()?.centro;
                    const vs = datos.current.vertices;
                    if (!c || !m || !vs?.length) return { punto: c };
                    const r = m.getContainer().getBoundingClientRect();
                    const p0 = m.project(vs[0]);
                    return { punto: { x: (r.left + p0.x + c.x) / 2, y: (r.top + p0.y + c.y) / 2 }, gesto: 'tocar' };
                }
                const r = m.getContainer().getBoundingClientRect();
                const p = m.project(libre);
                return { punto: { x: r.left + p.x, y: r.top + p.y }, gesto: 'tocar' };
            }
            case '3-aspersion': return explicar(t, { punto: centroDe(opcionRiego(raizRiego(), /aspers/i)), gesto: 'senalar' });
            case '3-goteo': return explicar(t, { punto: centroDe(opcionRiego(raizRiego(), /goteo/i)), gesto: 'senalar' });
            case '3-cintas': return explicar(t, { punto: centroDe(piezaDe(f)?.querySelector('.jelly-fila, [role="radio"]') ?? piezaDe(f)), gesto: 'senalar' });
            case '3-libre': return explicar(t, { punto: centroDe(opcionRiego(raizRiego(), /./)), gesto: 'senalar' });
            case '3-form': {
                // La primera opción del primer cultivo SIN método (con dos,
                // se quedaba en el ya elegido); si no hay, la lista. A la
                // vista: en escritorio queda debajo del mapa.
                const raiz = hojaAbierta() ?? document.querySelector('.paso-riego') ?? document;
                const falta = [...raiz.querySelectorAll('[role="radiogroup"]')]
                    .find((g) => !g.querySelector('[aria-checked="true"]'));
                const el = falta?.querySelector('.jelly-fila') ?? raiz.querySelector('.alta-parcela__lista');
                const r = el?.getBoundingClientRect();
                if (r && (r.top < 0 || r.bottom > window.innerHeight) && v.vistoEl !== el) {
                    v.vistoEl = el;
                    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
                }
                return { punto: centroDe(el) };
            }
            case '4-pozo': return { punto: parcela()?.fuera };
            // El marcador del pozo (el de MapLibre, con su dibujo).
            // Presionar el pozo, llevarlo y soltarlo (no es arrastrar el mapa).
            case '4-ajustar': return explicar(t - 2500, { punto: centroDe(POZO), gesto: 'colocar' });
            case '4-ver-pozo': case '4-ver-paneles': return explicar(t, { punto: centroDe(piezaDe(f)), gesto: 'senalar' });
            case '4-orientar-libre': return tactil
                ? { punto: centroDe(POZO), gesto: 'mantener' }
                : explicar(t, { punto: centroDe(`.alta-parcela .cuadricula-pozo__brujula ${FLECHA}`) });
            case '4-menu-libre': return { punto: centroDe(`${MENU_POZO} ${FLECHA}`) };
            case '5-nombre': return { punto: centroDe(NOMBRE) };
            case '5-temporada': return explicar(t, { punto: centroDe('.alta-parcela__temporada'), gesto: 'senalar' });
            case null: case 'pausa': return null;
            default: break;
        }
        // La demo de la orientación: la flecha que toca, y el resultado.
        const demo = f.match(/^4-(orientar|menu|resultado)-(\d)$/);
        if (demo) {
            const flecha = `.cuadricula-pozo__rumbo[aria-label="${DEMO_ORIENTAR[Number(demo[2])].flecha}"]`;
            if (demo[1] === 'resultado') return explicar(t, { punto: centroDe(piezaDe(f)), gesto: 'senalar' });
            if (demo[1] === 'menu') return { punto: centroDe(`${MENU_POZO} ${flecha}`) };
            return tactil
                ? { punto: centroDe(POZO), gesto: 'mantener' }
                : { punto: centroDe(`.alta-parcela .cuadricula-pozo__brujula ${flecha}`) };
        }
        return { punto: centroDe(piezaDe(f)) };
    };


    return (
        <>
            <ManoGuia objetivo={objetivo} />
            {glosa && <QueEsEsto clave={glosa} abiertoFuera onCerrar={() => setGlosa(null)} />}
            {oculta && <PastillaGuia ranura={ranura} desde={desdeOculta} onMostrar={mostrar} />}
        </>
    );
}

/**
 * El cierre de la guía, ya guardada la parcela (MapPage): felicita y dice qué
 * sigue —calcular su riego desde el aviso de arriba o en Mis parcelas—.
 * Resalta el aviso de «guardada» mientras está a la vista.
 */
export function FelicitacionGuia({ onVer, onCerrar }) {
    return (
        <AvisoGuia
            aviso=".aviso-flotante--success"
            titulo="¡Felicidades, ya tienes tu parcela!"
            texto="Lo que sigue es calcular su riego. Toca «Calcular su riego» y te enseño su pantalla paso a paso: qué es cada dato y qué sale del cálculo."
            siguiente="Calcular su riego"
            onSiguiente={onVer}
            onCerrar={onCerrar}
        />
    );
}

/**
 * Sin cuenta se llegó al TOPE de parcelas (el backend contesta 409 con
 * `limite_parcelas`): la guía se suspende y lo explica, resaltando el aviso
 * que lo dice (con su «Crear cuenta»). Pedido: "detecta que no puedo crear
 * más parcelas, enfatiza el aviso, di que debo borrar parcelas y suspéndete".
 */
export function TopeGuia({ limite, onVer, onCerrar }) {
    return (
        <AvisoGuia
            aviso=".aviso-flotante--warning"
            titulo="Ya no caben más parcelas sin cuenta"
            texto={`Sin cuenta caben ${limite} parcelas y ya las tienes. Para guardar esta: borra una en Mis parcelas, o toca «Crear cuenta» en el aviso (lo que ya hiciste se queda). La guía se detiene aquí.`}
            siguiente="Ir a mis parcelas"
            animo="preocupado"
            onSiguiente={onVer}
            onCerrar={onCerrar}
        />
    );
}

// Una burbuja sobre un AVISO de la app (avisos propios: theme/avisos-flotantes.css;
// el aviso se deja tocar con la capa de driver.js encima).
function AvisoGuia({ aviso, titulo, texto, siguiente, onSiguiente, onCerrar, animo = 'feliz' }) {
    const datos = useRef({ onSiguiente, onCerrar });
    useLayoutEffect(() => { datos.current = { onSiguiente, onCerrar }; });
    // Mientras tanto los demás asistentes se callan (la ayuda del paso
    // decía «toca Terminar» justo cuando ya no se puede).
    useEffect(() => {
        fijarTutorialActivo(true);
        return () => fijarTutorialActivo(false);
    }, []);
    useEffect(() => {
        const d = driver({ ...BASE_DRIVER, animate: animacionesActivas() });
        const avisoCaja = () => visible(aviso);
        const enfocar = () => {
            d.highlight({
                element: avisoCaja() ?? undefined,
                popover: {
                    title: titulo,
                    description: texto,
                    showButtons: ['previous', 'next', 'close'],
                    prevBtnText: 'Cerrar',
                    nextBtnText: siguiente,
                    onPrevClick: () => datos.current.onCerrar?.(),
                    onCloseClick: () => datos.current.onCerrar?.(),
                    onNextClick: () => datos.current.onSiguiente?.(),
                    onPopoverRender: conAcciones({ animo }),
                },
            });
        };
        // Los avisos hacen FILA (utils/avisos.js): el que se resalta puede
        // llegar tras otros. Se enfoca ya (sin él) y se vuelve a enfocar,
        // quieto, cada vez que aparece o se va.
        let cancelar = enfocarCuandoQuieto(avisoCaja, enfocar);
        let habia = Boolean(avisoCaja());
        const vigia = setInterval(() => {
            const hay = Boolean(avisoCaja());
            if (hay === habia) return;
            habia = hay;
            cancelar();
            cancelar = enfocarCuandoQuieto(avisoCaja, enfocar);
        }, 300);
        return () => { clearInterval(vigia); cancelar(); d.destroy(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- una vez
    }, []);
    return null;
}
