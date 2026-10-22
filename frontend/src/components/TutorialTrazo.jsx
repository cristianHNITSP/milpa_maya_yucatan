/**
 * El tutorial GUIADO del trazo: una mano (en el teléfono) o un cursor (con
 * ratón) que enseña, en vivo, cada gesto sobre el mapa de verdad, y avanza
 * cuando el usuario lo hace (no con "Siguiente"):
 *
 *   ubicarse → buscar el terreno (arrastrar y acercar) → punto de referencia
 *   → 3 esquinas → unir tocando la primera → deshacer → unir con el botón →
 *   deshacer todo → elegir un tamaño → colocarlo de un toque → listo.
 *
 * Arranca solo la primera vez (sin parcelas registradas, MapPage) y con el
 * botón de la mano (`BotonTutorial`) cuando se quiera repetir.
 *
 * El foco y las burbujas los pone driver.js (resalta una pieza y deja inerte
 * lo demás). En los pasos sobre el mapa se resalta el mapa ENTERO: cualquier
 * toque vale, la mano solo sugiere dónde (pedido: "se presiona en cualquier
 * lado para marcar una esquina"). La mano es nuestra: ninguna librería anima
 * gestos (tocar, arrastrar, pellizcar).
 *
 * Mientras corre, los demás asistentes se callan (utils/tutorialGuiado.js).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Mascota from './Mascota';
import { createPortal } from 'react-dom';
import maplibregl from 'maplibre-gl';
import { driver } from 'driver.js';
import { fijarDeshacerTutorial, fijarToquesTutorial, fijarTutorialActivo } from '../utils/tutorialGuiado';
import { distanciaM, MECATE_LADO_M, rectanguloDesdeCentro } from '../utils/mecates';
import { animacionesActivas } from '../utils/movimiento';
import ManoGuia from './ManoGuia';
import PastillaGuia from './PastillaGuia';
import {
    BASE_DRIVER, centroDe, conAcciones, confirmarSalida, enfocarCuandoQuieto, esTactil, hayAvisoEncima, TEXTO_RETOMAR, TEXTO_SALIR,
} from '../utils/manoGuia';
import { alTerminarDeHablar, hablando, soltarDeBurbuja, vozActiva } from '../utils/vozHojita';
import { avisoInfo, cerrarAvisosFijos } from '../utils/avisos';
import './TutorialTrazo.css';

// El error de ubicación ya lo dice un aviso (MapPage lo deja fijo).
const CON_AVISO = 'con-aviso';
// Donde la burbuja más estorba (sobre todo en el teléfono): la hoja de
// tamaños, colocar, moverse por el mapa y mover o rotar la parcela. Ahí
// «Ocultar» se resalta y el texto lo sugiere (pedido).
const SUGERIR_OCULTAR = new Set(['buscar', 'buscar-malo', 'tamano', 'colocar', 'mover-arrastrar', 'rotar-arrastrar', 'ilegal-arrastrar', 'fin']);
const PISTA_OCULTAR = ' Si te estorbo, toca «Ocultar»: vuelvo con «Guía».';
// Pasos en que hay que MOVER el mapa (buscar tu lugar): la burbuja tapaba
// todo. Cuando Hojita termina de decirla se oculta SOLA y la mano enseña los
// gestos para moverse; si se toca «Ocultar» a media frase, la voz sigue y
// salen los gestos; al volver a abrirla, los gestos se van (pedido).
const AUTO_OCULTAR = new Set(['buscar', 'buscar-malo']);
// Cuánto tiene que sostenerse una fase antes de mostrarla (ver `fase`).
const SOSTENER_FASE_MS = 120;
// Desde aquí se distinguen las esquinas de una parcela.
const ZOOM_CERCA = 16;
// El «Empezar en mi ubicación» del panel si está (también guarda el
// municipio); si no, el de la columna del mapa.
const UBICAR = () => document.querySelector('.trazado-panel__sugerencia-accion')
    ?? document.querySelector('.maplibregl-ctrl-geolocate');
const DESHACER = '.trazado-panel [aria-label="Deshacer"]';
// La lupa del mapa (MapView la deja ver trazando mientras no hay esquinas).
const BUSCADOR = '.buscador-ctrl';
// El + y − del mapa (acercar y alejar).
const ZOOM_CTRL = () => document.querySelector('.maplibregl-ctrl-zoom-in')?.closest('.maplibregl-ctrl-group') ?? null;
const EDITAR = '.trazado-panel [aria-label^="Editar el trazo"]';
const LISTO_EDITAR = '.trazado-panel [aria-label^="Listo, terminar de"]';
const PRINCIPAL = '.trazado-panel__principal';
const TAMANO = '.trazado-panel__tamano';
const HOJA_TAMANO = '.tamano-parcela';
const OPCION_TAMANO = '.tamano-parcela__opcion';
// La parcela de práctica: un CUADRADO (pedido: "deberíamos hacer un cuadrado,
// no un triángulo") de mecates enteros, de un tercio de la vista más o menos.
const FRACCION_VISTA = 0.32;

// Lo que avanza solo, por lo que el usuario hizo en el trazo.
function avanzar(paso, { n, cerrado, preset, moviendo, rotando }) {
    switch (paso) {
        case 'limpiar': return n === 0 && !cerrado && !preset ? 'buscar-lugar' : paso;
        case 'esquina1': return n >= 1 ? 'esquina2' : paso;
        case 'esquina2': return n >= 2 ? 'esquina3' : n < 1 ? 'esquina1' : paso;
        case 'esquina3': return n >= 3 ? 'esquina4' : n < 2 ? 'esquina2' : paso;
        case 'esquina4': return n >= 4 ? 'unir' : n < 3 ? 'esquina3' : paso;
        case 'unir': return cerrado ? 'deshacerUnion' : paso;
        case 'deshacerUnion': return cerrado ? paso : 'unirBoton';
        case 'unirBoton': return cerrado ? 'deshacerTodo' : paso;
        case 'deshacerTodo': return n === 0 && !cerrado ? 'tamano' : paso;
        case 'tamano': return preset ? 'colocar' : paso;
        case 'colocar': return cerrado && n >= 3 ? 'editar-mover' : paso;
        // Editar: Mover (arrastrar, ✓) y luego Rotar (arrastrar, ✓).
        case 'editar-mover': return moviendo ? 'mover-arrastrar' : paso;
        case 'mover-arrastrar': return moviendo ? paso : 'editar-rotar';
        case 'editar-rotar': return rotando ? 'rotar-arrastrar' : paso;
        case 'rotar-arrastrar': return rotando ? paso : 'fin';
        default: return paso;
    }
}

// SIEMPRE desde el principio: con algo ya trazado (o un tamaño armado),
// primero se ofrece limpiar el mapa. Empezar a la mitad rompía el flujo al
// repetirlo (reportado: "doy Entendido o Saltar, lo vuelvo a activar y se
// rompe").
const pasoInicial = (n, cerrado, preset) => (n > 0 || cerrado || preset ? 'limpiar' : 'buscar-lugar');

// Mientras hay esquinas que poner se ve el punto de partida; después estorba
// (reportado: "ese punto dorado llama mucho la atención y no sé por qué").
const CON_PUNTO = new Set(['esquina1', 'esquina2', 'esquina3', 'esquina4']);
// Mientras se ponen las esquinas el mapa NO se mueve (arrastrarlo o hacer
// zoom rompía el ejercicio; reportado): solo vale hacer clic.
const MAPA_FIJO = new Set([...CON_PUNTO, 'unir', 'colocar']);
// Al mover o rotar, la parcela a la vista (en el teléfono quedaba fuera y no
// se sabía qué hacer; reportado).
const ENCUADRA = new Set(['editar-mover', 'mover-arrastrar', 'editar-rotar', 'rotar-arrastrar', 'ilegal', 'ilegal-deshacer']);

// Por qué no se pudo tocar ahí (MapPage: `sitioMalo`).
const SITIO = {
    agua: ['Ahí es agua', 'Ahí hay agua y no se puede sembrar'],
    manglar: ['Ahí es manglar', 'Es manglar: el suelo está inundado y es zona protegida'],
    cienaga: ['Ahí es humedal', 'Es humedal: el suelo se inunda y no sirve para milpa'],
    fueraDeYucatan: ['Fuera de Yucatán', 'Ese punto queda fuera del estado de Yucatán'],
};

// Qué dice cada paso, según se toque con el dedo o con el ratón.
function guion(t, {
    sobreCiudad, encimaDe, invalido, bienPuesta, sitio, mapaFijo, arrastrando, ubicacionFallo, ubicacionNegada, lugarNoSirve,
    etapaUbicacion, errorUbicacion, ubicado,
} = {}) {
    const toca = t ? 'Toca' : 'Haz clic en';
    const tocar = t ? 'toca' : 'haz clic';
    const mayus = (x) => (x ? `${x[0].toUpperCase()}${x.slice(1)}` : '');
    return {
        // Quedó donde no puede ir (pedido: "detectar si se puso en un lugar
        // ilegal y guiar a moverla a una zona segura"). Lo que se arregla
        // moviéndola: la ciudad y otra parcela.
        ilegal: {
            titulo: encimaDe ? 'Quedó encima de otra parcela' : 'Quedó sobre la ciudad',
            texto: `${encimaDe ? `Pisa «${encimaDe}»` : mayus(sobreCiudad)}. Una parcela no puede ir sobre calles, casas ni otras parcelas. Vamos a moverla a un lugar libre: ${tocar} el botón de editar (las flechas en cruz) y elige «Mover».`,
        },
        'ilegal-arrastrar': {
            titulo: 'Llévala a un lugar libre',
            texto: `Arrástrala por la etiqueta «Moviendo» hasta el campo, lejos de casas y calles. Cuando el contorno deje de verse en rojo, ${tocar} ✓ (abajo).`,
        },
        // Las esquinas de práctica cayeron donde no se puede: el contorno no
        // se deja unir (la guía se quedaba atorada en «unir»). Se practica en
        // otro lado.
        'ilegal-esquinas': {
            titulo: encimaDe ? 'Aquí pisa otra parcela' : invalido ? 'El contorno se cruza' : 'Aquí no se puede',
            texto: `${encimaDe ? `Pisa «${encimaDe}»` : invalido ? 'Los lados se cruzan' : mayus(sobreCiudad) || 'Es demasiado grande'}. Una parcela no puede ir sobre calles, casas ni otras parcelas, así que este contorno no se puede unir. Vamos a practicar en un lugar libre: en el campo, en una zona verde.`,
            siguiente: 'Buscar otro lugar',
        },
        // Recién soltada: el backend revisa el lugar nuevo (medio segundo).
        'ilegal-revisa': {
            titulo: 'Revisando el lugar…',
            texto: 'Un momento: reviso que no pise calles, casas ni otras parcelas.',
        },
        // Lo que moverla no arregla: se deshace.
        'ilegal-deshacer': {
            titulo: invalido ? 'El contorno se cruza' : 'Quedó demasiado grande',
            texto: invalido
                ? `Los lados no pueden cruzarse. ${toca} Deshacer hasta quitar la esquina que lo cruza y ponla en otro lugar.`
                : `Es más grande de lo que cabe en una parcela. ${toca} Deshacer y elige un tamaño menor.`,
        },
        limpiar: {
            titulo: 'Empecemos con el mapa limpio',
            texto: 'Para practicar quitamos lo que ya trazaste; luego lo recuperas con Deshacer. Si prefieres no tocarlo, toca «Saltar».',
            siguiente: 'Limpiar y empezar',
        },
        // Encontrar el terreno, en tres: a mano (buscador), automático (mi
        // ubicación) y acomodarse en un lugar LIBRE (pedido, en ese orden).
        'buscar-lugar': {
            titulo: 'Primero, busca tu lugar',
            texto: `Con la lupa escribes tu pueblo, tu comisaría o un negocio cercano; eliges uno de la lista y te llevo ahí. ${toca} «Abrir el buscador» y pruébalo.`,
            siguiente: 'Abrir el buscador',
        },
        ubicar: {
            titulo: 'O ve a donde estás',
            texto: ubicacionNegada
                ? `Tu dispositivo no deja usar tu ubicación, así que este botón no funciona aquí; para eso está el buscador. ${toca} «Lo busco yo».`
                : `Si estás en tu terreno, este botón te lleva directo: usa la ubicación de tu ${t ? 'teléfono' : 'equipo'}. ${toca} el botón; si no te lleva, ${tocar} en «Lo busco yo».`,
            siguiente: 'Lo busco yo',
        },
        // En vivo mientras se busca (pedido: "no da estados de buscando,
        // localizado…").
        'ubicar-buscando': {
            titulo: etapaUbicacion === 'guardando' ? '¡Te encontré!' : 'Buscando tu ubicación…',
            texto: etapaUbicacion === 'permiso'
                ? 'Tu navegador te pregunta si me deja ver tu ubicación: elige «Permitir». Si no ves la pregunta, búscala junto a la barra de direcciones.'
                : etapaUbicacion === 'guardando'
                    ? 'Guardo tu municipio y te llevo ahí.'
                    : `Se la pido a tu ${t ? 'teléfono' : 'equipo'}; puede tardar unos segundos. Una computadora sin GPS a veces no la encuentra.`,
            siguiente: 'Lo busco yo',
        },
        // Falló: se dice qué pasó (el aviso que salió, resaltado) y qué hacer.
        'ubicar-error': {
            titulo: 'No pude encontrarte',
            // Con aviso, se remite a él (repetirlo era redundante); sin aviso
            // (el botón del mapa), la causa va aquí.
            texto: `${errorUbicacion === CON_AVISO ? 'El aviso de arriba dice qué pasó.' : errorUbicacion ?? ''} No pasa nada: ${tocar} «Lo busco yo» y te acomodas tú en el mapa, o vuelve a intentarlo con el botón.`,
            siguiente: 'Lo busco yo',
        },
        buscar: {
            titulo: 'Ve a un lugar libre',
            texto: `${ubicado ? '¡Te encontré! Revisa que sea tu terreno. ' : ubicacionFallo ? 'No pude encontrar tu ubicación (falta el permiso o el GPS está apagado); no pasa nada. ' : ''}Una parcela va en el campo: sin casas, calles, agua ni otras parcelas encima. ${t
                ? 'Arrastra con un dedo para moverte y abre dos dedos para acercarte'
                : 'Mantén el clic y arrastra para moverte; gira la rueda del ratón para acercarte'} hasta tu terreno o, para practicar, cualquier zona verde. Luego ${tocar} «Ya estoy aquí».`,
            siguiente: 'Ya estoy aquí',
        },
        'buscar-revisa': {
            titulo: 'Reviso el lugar…',
            texto: 'Un momento: miro que ahí no haya casas, calles, agua ni otras parcelas.',
        },
        'buscar-malo': {
            titulo: 'Aquí no se puede',
            texto: `${mayus(lugarNoSirve ?? '')}. Una parcela no puede ir ahí. Muévete a un lugar libre, en el campo (zona verde), y ${tocar} otra vez «Ya estoy aquí».`,
            siguiente: 'Ya estoy aquí',
        },
        // Tocó donde no se puede (agua, manglar, fuera del estado): lo dice
        // la guía, con qué hacer en ESTE paso (pedido: sin el modal).
        fuera: {
            titulo: SITIO[sitio]?.[0] ?? 'Ahí no se puede',
            texto: `${SITIO[sitio]?.[1] ?? 'Ahí no se puede marcar'}. ${arrastrando
                ? 'La parcela se queda en el último lugar bueno: arrástrala por tierra firme.'
                : mapaFijo
                    ? `En este paso el mapa no se mueve (así no se pierde lo marcado): ${tocar} el punto, ahí sí se puede. Para practicar en otro lugar, ${tocar} «Repetir esta parte».`
                    : `${toca} un punto de tierra firme dentro de Yucatán. Para ver otra parte, ${t ? 'arrastra el mapa' : 'arrastra el mapa'} o usa + y − para acercarte o alejarte.`}`,
            siguiente: 'Entendido',
        },
        // El punto está JUSTO donde va cada esquina (pedido: "que diga dar
        // clic en el punto").
        esquina1: {
            titulo: 'Marca la primera esquina',
            texto: `${toca} el punto: ahí va la primera esquina de tu parcela. Cada ${t ? 'toque' : 'clic'} en el mapa pone una esquina.`,
        },
        esquina2: { titulo: 'Ahora la segunda', texto: `${toca} el punto: la segunda esquina.` },
        esquina3: { titulo: 'La tercera', texto: `${toca} el punto: vas dándole la vuelta a tu parcela.` },
        esquina4: { titulo: 'Y la cuarta', texto: `${toca} el último punto: con cuatro esquinas tu parcela queda cuadrada.` },
        unir: {
            titulo: '¡Muy bien, ya tienes 4 esquinas!',
            texto: `Para cerrar el contorno, ${tocar} en la primera esquina, la que dice «Aquí empecé».`,
        },
        deshacerUnion: {
            titulo: '¡Qué bien, quedó unido!',
            texto: `Hay otra forma de unirlo. ${toca} Deshacer (la flecha) para abrirlo otra vez.`,
        },
        unirBoton: {
            titulo: 'Únelo con el botón',
            texto: `${toca} «Unir el trazo»: cierra el contorno igual que tocar la primera esquina.`,
        },
        deshacerTodo: {
            titulo: 'Ahora, por tamaño',
            texto: `${toca} Deshacer hasta borrar todas las esquinas: vamos a colocar una parcela por su tamaño.`,
        },
        tamano: {
            titulo: 'Elige un tamaño',
            texto: `${toca} «Tamaño» y elige cuántos mecates mide tu parcela.`,
        },
        colocar: {
            titulo: 'Colócala de un toque',
            texto: `${toca} donde señala la ${t ? 'mano' : 'flecha'}: ahí queda el CENTRO de tu parcela, entera y con el tamaño que elegiste. Luego la puedes mover.`,
        },
        'editar-mover': {
            titulo: 'Mueve tu parcela',
            // Si quedó bien desde el principio, solo se menciona de pasada.
            texto: `${bienPuesta ? 'Quedó en un lugar libre (sin calles, casas ni otras parcelas encima), como debe ser. ' : ''}Si no quedó justo sobre tu terreno, se mueve. En el panel de abajo te aviso de lo que dicen los mapas de ahí (la tierra, la pendiente, si hay agua cerca). ${toca} el botón de editar (las flechas en cruz) y elige «Mover».`,
        },
        'mover-arrastrar': {
            titulo: 'Arrástrala',
            texto: t
                ? 'Agarra la parcela por la etiqueta «Moviendo» (o por dentro) y arrástrala hasta su lugar. Cuando quede, toca ✓ (abajo).'
                : 'Mantén el clic sobre la etiqueta «Moviendo» (o dentro de la parcela) y arrástrala hasta su lugar. Cuando quede, haz clic en ✓ (abajo).',
        },
        'editar-rotar': {
            titulo: 'Gírala',
            texto: `Si está chueca respecto a tu terreno, se gira. ${toca} otra vez el botón de editar y elige «Rotar».`,
        },
        'rotar-arrastrar': {
            titulo: 'Arrastra para girar',
            texto: t
                ? 'Agarra la etiqueta «Rotando» y arrástrala alrededor: la parcela gira sobre su centro. Cuando quede, toca ✓ (abajo).'
                : 'Mantén el clic sobre la etiqueta «Rotando» y muévela alrededor: la parcela gira sobre su centro. Cuando quede, haz clic en ✓ (abajo).',
        },
        // LIBRE: ya practicó; ahora su parcela, como sea (pedido: "que su
        // parcela quede a la primera, como la quiere"). Nada bloqueado.
        // Sin «Entendido»: cerraba la guía y dejaba al usuario solo (reportado).
        // Se queda acompañando, con la mano en «Dimensionar», hasta que lo toca.
        fin: {
            titulo: 'Ahora haz TU parcela',
            texto: `Déjala como es tu terreno: muévela o gírala con el botón de editar (las flechas en cruz), cambia de tamaño (Deshacer y luego «Tamaño») o deshaz y marca tus propias esquinas. Cuando quede bien, ${toca.toLowerCase()} «Dimensionar» (donde señala la ${t ? 'mano' : 'flecha'}).`,
        },
    };
}

// Las PARTES del tutorial: «Saltar este paso» lleva al principio de la
// siguiente y «Repetir esta parte», limpio, al principio de la suya.
const PARTE = {
    limpiar: 'inicio',
    'buscar-lugar': 'ubicar', ubicar: 'ubicar', buscar: 'ubicar',
    esquina1: 'esquinas', esquina2: 'esquinas', esquina3: 'esquinas', esquina4: 'esquinas',
    unir: 'esquinas', deshacerUnion: 'esquinas', unirBoton: 'esquinas', deshacerTodo: 'esquinas',
    tamano: 'tamano', colocar: 'tamano',
    'editar-mover': 'editar', 'mover-arrastrar': 'editar', 'editar-rotar': 'editar', 'rotar-arrastrar': 'editar',
    fin: 'libre',
};
const INICIO_PARTE = { ubicar: 'buscar-lugar', esquinas: 'esquina1', tamano: 'tamano', editar: 'editar-mover', libre: 'fin' };
const SIGUIENTE_PARTE = { inicio: 'libre', ubicar: 'esquinas', esquinas: 'tamano', tamano: 'editar', editar: 'libre' };

// Qué toques sobre el mapa valen en cada paso (utils/tutorialGuiado.js);
// el resto, ninguno.
const TOQUES = { esquina1: 'esquinas', esquina2: 'esquinas', esquina3: 'esquinas', esquina4: 'esquinas', unir: 'cerrar', colocar: 'colocar', fin: null };

// Qué se resalta en cada paso: el mapa entero o un botón.
const FOCO = {
    'buscar-lugar': () => {
        const el = document.querySelector(BUSCADOR);
        return el && el.offsetWidth ? el : null;
    },
    ubicar: UBICAR,
    'ubicar-buscando': UBICAR,
    // El aviso del error, resaltado (se quedaba de fondo sin que nadie lo
    // explicara; reportado); sin él, el botón.
    'ubicar-error': () => document.querySelector('.aviso-flotante--error') ?? UBICAR(),
    deshacerUnion: DESHACER,
    unirBoton: PRINCIPAL,
    deshacerTodo: DESHACER,
    tamano: TAMANO,
    'editar-mover': EDITAR,
    'editar-rotar': EDITAR,
    // Arrastrando: toda la app (el gesto es sobre el mapa y el ✓ en el panel).
    'mover-arrastrar': () => document.querySelector('ion-app') ?? document.body,
    'rotar-arrastrar': () => document.querySelector('ion-app') ?? document.body,
    // Libre: toda la app (nada inerte). `ion-app` y no `body`: driver.js
    // deja tocar lo que está DENTRO de su pieza, y el body no cuenta.
    fin: () => document.querySelector('ion-app') ?? document.body,
    ilegal: EDITAR,
    'ilegal-deshacer': DESHACER,
    'ilegal-arrastrar': () => document.querySelector('ion-app') ?? document.body,
    'ilegal-revisa': () => document.querySelector('ion-app') ?? document.body,
};

// Los pasos con la parcela ya puesta: ahí se vigila que quede donde se puede.
const VIGILA = new Set(['editar-mover', 'mover-arrastrar', 'editar-rotar', 'rotar-arrastrar', 'fin']);
const ARRASTRE = new Set(['mover-arrastrar', 'rotar-arrastrar', 'ilegal-arrastrar']);

/** El botón del hub que (re)inicia el tutorial: una mano. */
export function BotonTutorial({ mapa, onIniciar }) {
    const [ranura] = useState(() => {
        const div = document.createElement('div');
        div.className = 'maplibregl-ctrl maplibregl-ctrl-group tutorial-ctrl';
        return div;
    });
    useLayoutEffect(() => {
        const esquina = mapa?.getContainer().querySelector('.maplibregl-ctrl-bottom-right');
        if (!esquina) return undefined;
        esquina.prepend(ranura);
        return () => ranura.remove();
    }, [mapa, ranura]);
    return createPortal(
        <button type="button" title="¿Cómo se marca? Ver el tutorial" aria-label="Ver el tutorial para marcar tu parcela" onClick={onIniciar}>
            {/* La carita de Hojita, la misma de la pastilla «Guía»: una mano
                no decía qué era (reportado). */}
            <Mascota animo="saludo" tam={24} />
        </button>,
        ranura,
    );
}

export default function TutorialTrazo({
    mapa, vertices, cerrado, presetElegido, moviendo = false, rotando = false,
    invalido = false, enorme = false, encimaDe = null, sobreCiudad = null, revisando = false,
    sitioMalo = null, lugaresElegidos = 0, revisarLugar = null, vistaEstado = null, onBuscar = null,
    etapaUbicacion = null, resultadoUbicacion = null,
    onTerminar, onLimpiar,
}) {
    const [tactil] = useState(esTactil);
    const n = vertices.length;
    const [paso, setPaso] = useState(() => pasoInicial(n, cerrado, Boolean(presetElegido)));
    // Volver a enfocar el MISMO paso (la hoja de tamaños se cerró sin elegir:
    // el foco se quedaba en ella y «Tamaño» quedaba bloqueado).
    const [refoco, setRefoco] = useState(0);
    // Una alerta o un aviso de Ionic encima («Fuera de Yucatán»…): pausa.
    const [pausa, setPausa] = useState(false);
    // Oculta en ESTE paso («Ocultar» de la burbuja): queda la pastilla «Guía».
    // Al avanzar de paso vuelve sola.
    const [ocultaEn, setOcultaEn] = useState(null);
    const [desdeOculta, setDesdeOculta] = useState(null);
    const oculta = ocultaEn === paso;
    // ¿Quedó donde no puede ir? Lo de la ciudad solo cuando ya respondió
    // por ESTE trazo (mientras revisa, el backend aún trae el del anterior).
    const ciudad = revisando ? null : sobreCiudad;
    const fijo = invalido || enorme;
    const hayProblema = cerrado && n >= 3 && Boolean(fijo || encimaDe || ciudad);
    const editando = moviendo || rotando;
    // El rescate: se abre al soltar la parcela en un mal lugar y se cierra
    // cuando queda libre (ya revisada). Mientras, el paso no avanza.
    const [arreglo, setArreglo] = useState(false);
    if (!arreglo && hayProblema && VIGILA.has(paso) && !editando) setArreglo(true);
    if (arreglo && !hayProblema && !editando && !revisando) {
        setArreglo(false);
        // Ya se movió para arreglarlo: la lección de mover está vista.
        if (paso === 'editar-mover') setPaso('editar-rotar');
    }
    // Lo que el usuario ya hizo empuja el paso (estado derivado, en el render).
    const sigue = arreglo ? paso : avanzar(paso, { n, cerrado, preset: Boolean(presetElegido), moviendo, rotando });
    if (sigue !== paso) setPaso(sigue);
    // Lo que se ve: el paso, o el rescate.
    // Se eligió un lugar en el buscador: lo enseñado ya se usó.
    const [lugaresVistos, setLugaresVistos] = useState(lugaresElegidos);
    if (lugaresElegidos !== lugaresVistos) {
        setLugaresVistos(lugaresElegidos);
        if (paso === 'buscar-lugar') setPaso('ubicar');
    }
    // Un toque donde no se puede (agua, fuera del estado…): lo explica la
    // guía hasta «Entendido» o hasta que el paso avance.
    const [sitioVisto, setSitioVisto] = useState(sitioMalo?.en ?? null);
    const [sitio, setSitio] = useState(null);
    if ((sitioMalo?.en ?? null) !== sitioVisto) {
        setSitioVisto(sitioMalo?.en ?? null);
        if (sitioMalo) setSitio({ clave: sitioMalo.clave, paso });
    }
    if (sitio && sitio.paso !== paso) setSitio(null);
    // La ubicación automática: el botón del mapa (GeolocateControl) avisa por
    // eventos; el del panel, por `etapaUbicacion` / `resultadoUbicacion`.
    const [ubicandoCtrl, setUbicandoCtrl] = useState(false);
    const [errorUbicacion, setErrorUbicacion] = useState(null);
    const [ubicado, setUbicado] = useState(false);
    const [resultadoVisto, setResultadoVisto] = useState(resultadoUbicacion?.en ?? null);
    if ((resultadoUbicacion?.en ?? null) !== resultadoVisto) {
        setResultadoVisto(resultadoUbicacion?.en ?? null);
        if (resultadoUbicacion && paso === 'ubicar') {
            if (resultadoUbicacion.ok) setUbicado(true);
            else setErrorUbicacion(CON_AVISO);
        }
    }
    // Reintentar borra el error de antes.
    if ((etapaUbicacion || ubicandoCtrl) && errorUbicacion) setErrorUbicacion(null);
    // «Ya estoy aquí»: se revisa el lugar antes de practicar.
    const [revisandoLugar, setRevisandoLugar] = useState(false);
    const [lugarNoSirve, setLugarNoSirve] = useState(null);
    // Al mover el mapa después de un «Aquí no se puede», ese aviso ya no es
    // de donde estás: se quita (se quedaba diciendo lo de antes).
    useEffect(() => {
        if (!lugarNoSirve || !mapa) return undefined;
        const quitar = () => setLugarNoSirve(null);
        mapa.once('dragstart', quitar);
        mapa.once('zoomstart', quitar);
        return () => { mapa.off('dragstart', quitar); mapa.off('zoomstart', quitar); };
    }, [lugarNoSirve, mapa]);
    const [ubicacionFallo, setUbicacionFallo] = useState(false);
    // Las esquinas de práctica, abiertas, sobre algo que no se puede.
    const esquinasIlegales = paso === 'unir' && !cerrado && n >= 3 && Boolean(fijo || encimaDe || ciudad);
    const faseAhora = sitio ? 'fuera'
        : paso === 'ubicar' && (etapaUbicacion || ubicandoCtrl) ? 'ubicar-buscando'
            : paso === 'ubicar' && errorUbicacion ? 'ubicar-error'
                : paso === 'buscar' && revisandoLugar ? 'buscar-revisa'
            : paso === 'buscar' && lugarNoSirve ? 'buscar-malo'
                : esquinasIlegales ? 'ilegal-esquinas'
        : !arreglo ? paso : editando ? 'ilegal-arrastrar' : revisando ? 'ilegal-revisa'
            : fijo ? 'ilegal-deshacer' : 'ilegal';
    // Lo que se MUESTRA: la fase solo cuando se sostiene un momento. Las
    // validaciones (revisando, ilegal, toque fallido…) cambian en
    // milisegundos y la burbuja parpadeaba con estados que no duraban
    // (pedido: "valide su estado y espere tantito antes de mostrar").
    const [fase, setFase] = useState(faseAhora);
    useEffect(() => {
        if (faseAhora === fase) return undefined;
        const id = setTimeout(() => setFase(faseAhora), SOSTENER_FASE_MS);
        return () => clearTimeout(id);
    }, [faseAhora, fase]);
    // Lo que cambia el texto del rescate (no cada vuelta de la revisión).
    const claveTexto = fase === 'ilegal' || fase === 'ilegal-esquinas' ? `${ciudad}|${encimaDe}|${invalido}`
        : fase === 'ilegal-deshacer' ? String(invalido)
            : fase === 'fuera' ? `${sitio?.clave}|${sitioMalo?.en}`
                : fase === 'buscar-malo' ? lugarNoSirve
                    : fase === 'ubicar-buscando' ? String(etapaUbicacion)
                        : fase === 'ubicar-error' ? errorUbicacion
                    : fase === 'buscar' ? `${ubicacionFallo}|${ubicado}` : '';
    // Puesta bien a la primera: se dice de pasada (con la revisión ya hecha).
    const bienPuesta = paso === 'editar-mover' && !arreglo && !hayProblema && !revisando;

    const vivo = useRef({ d: null, referencia: null, esquinas: null, marcador: null, verts: vertices, hoja: false, desde: 0 });
    // Lo de AHORA, para las burbujas que llegan tarde (esperan a que su
    // pieza se quede quieta): si el paso ya cambió, no se muestran.
    useLayoutEffect(() => { vivo.current.verts = vertices; vivo.current.pasoActual = paso; vivo.current.oculta = oculta; });
    const datosRef = useRef({ n, cerrado });
    useLayoutEffect(() => { datosRef.current = { n, cerrado }; });
    const terminarRef = useRef(onTerminar);
    const limpiarRef = useRef(onLimpiar);
    useLayoutEffect(() => { terminarRef.current = onTerminar; limpiarRef.current = onLimpiar; });
    const onBuscarRef = useRef(onBuscar);
    const revisarRef = useRef(revisarLugar);
    const vistaRef = useRef(vistaEstado);
    useLayoutEffect(() => { onBuscarRef.current = onBuscar; revisarRef.current = revisarLugar; vistaRef.current = vistaEstado; });

    // Los demás asistentes se callan mientras tanto.
    useEffect(() => {
        fijarTutorialActivo(true);
        // Una hoja abierta (p. ej. la de «Tamaño») quedaba debajo, tapando.
        document.querySelectorAll('ion-modal.hoja-paso.show-modal').forEach((m) => m.dismiss?.());
        return () => {
            fijarTutorialActivo(false);
            fijarToquesTutorial(null);
            fijarDeshacerTutorial(null);
            document.body.classList.remove('tutorial-libre');
        };
    }, []);

    // driver.js: una instancia, con nuestros pasos (no su lista lineal).
    useEffect(() => {
        const v = vivo.current;
        v.d = driver({ ...BASE_DRIVER, animate: animacionesActivas() });
        return () => {
            v.d?.destroy();
            v.d = null;
            v.marcador?.remove();
            v.marcador = null;
        };
    }, []);

    // El punto de referencia: el centro de la vista al llegar (acercándose si
    // hace falta), y las esquinas de ejemplo alrededor.
    const fijarReferencia = () => {
        const v = vivo.current;
        if (!mapa) return;
        if (!v.referencia) Object.assign(v, practicaAqui());
        if (!v.marcador) {
            const el = document.createElement('div');
            el.className = 'tutorial-referencia';
            v.marcador = new maplibregl.Marker({ element: el }).setLngLat(v.esquinas[0]).addTo(mapa);
        }
        // El punto, en la esquina que toca ahora.
        if (paso.startsWith('esquina')) v.marcador.setLngLat(v.esquinas[Number(paso.slice(-1)) - 1]);
    };

    // El cuadro de práctica en el centro de la vista, del tamaño que tendrá
    // ya acercado (ZOOM_CERCA): una fracción de la vista, en mecates enteros.
    // El cuadro va en el centro de la parte del mapa que SE VE (entre la
    // franja de arriba y el panel del trazo), no del mapa entero: en el
    // teléfono el panel tapa la mitad de abajo, el centro caía en la calle
    // de al lado y salía «Aquí no se puede» estando sobre un rancho
    // (reportado).
    const centroLibre = () => {
        const caja = mapa.getContainer().getBoundingClientRect();
        const arriba = Math.max(caja.top, document.querySelector('.map-hud-arriba')?.getBoundingClientRect().bottom ?? caja.top);
        const panel = document.querySelector('.trazado-panel')?.getBoundingClientRect();
        const abajo = panel?.height ? Math.min(caja.bottom, panel.top) : caja.bottom;
        const libre = abajo > arriba + 40;
        const y = libre ? (arriba + abajo) / 2 : (caja.top + caja.bottom) / 2;
        const punto = mapa.unproject([caja.width / 2, y - caja.top]);
        punto.alto = libre ? abajo - arriba : caja.height;
        punto.pantalla = { x: caja.left + caja.width / 2, y };
        return punto;
    };
    const practicaAqui = () => {
        const c = centroLibre();
        const referencia = [c.lng, c.lat];
        const p = mapa.project(c);
        const mPorPx = (distanciaM(referencia, mapa.unproject([p.x + 100, p.y]).toArray()) / 100)
            / 2 ** (Math.max(mapa.getZoom(), ZOOM_CERCA) - mapa.getZoom());
        const ladoPx = Math.min(mapa.getContainer().clientWidth, c.alto) * FRACCION_VISTA;
        const lado = Math.max(MECATE_LADO_M, Math.round((ladoPx * mPorPx) / MECATE_LADO_M) * MECATE_LADO_M);
        return { referencia, esquinas: rectanguloDesdeCentro(referencia, lado, lado) };
    };

    // «Ya estoy aquí»: ANTES de practicar se revisa que el cuadro sirva (si
    // no, las esquinas caían en la ciudad o el agua y el contorno no se podía
    // unir; reportado). Si sirve, se acerca y empiezan las esquinas.
    const comprobarLugar = async () => {
        const v = vivo.current;
        const practica = practicaAqui();
        setLugarNoSirve(null);
        setRevisandoLugar(true);
        const malo = await Promise.resolve(revisarRef.current?.(practica.esquinas)).catch(() => null);
        setRevisandoLugar(false);
        if (malo) { setLugarNoSirve(malo); return; }
        Object.assign(v, practica);
        if (mapa.getZoom() < ZOOM_CERCA) mapa.easeTo({ center: practica.referencia, zoom: ZOOM_CERCA, duration: 500 });
        setPaso('esquina1');
    };

    // La parcela entera a la vista entre la burbuja (arriba) y el panel
    // (abajo), y sin inclinación. Solo si no se ve ya completa.
    const encuadrarParcela = () => {
        const vs = vivo.current.verts;
        if (!vs || vs.length < 3) return;
        const caja = mapa.getContainer().getBoundingClientRect();
        const panel = document.querySelector('.trazado-panel')?.getBoundingClientRect();
        const bajoPanel = panel ? Math.max(0, caja.bottom - panel.top) : 0;
        const pad = {
            top: Math.round(caja.height * 0.28),
            bottom: Math.min(Math.round(caja.height * 0.6), bajoPanel + Math.round(caja.height * 0.18)),
            left: 32,
            right: 32,
        };
        const dentro = vs.every((ll) => {
            const q = mapa.project(ll);
            return q.x >= pad.left && q.x <= caja.width - pad.right && q.y >= pad.top && q.y <= caja.height - pad.bottom;
        });
        if (dentro && mapa.getPitch() < 20) return;
        const lngs = vs.map((x) => x[0]);
        const lats = vs.map((x) => x[1]);
        mapa.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], {
            padding: pad, pitch: 0, maxZoom: 18, duration: animacionesActivas() ? 600 : 0,
        });
    };

    // «Ocultar» y volver: al volver se rehace el foco del paso (la hoja de
    // tamaños vuelve a su primera explicación).
    const ocultarGuia = (desde) => {
        // La frase sigue aunque la burbuja se vaya (en los pasos de buscar).
        if (AUTO_OCULTAR.has(fase)) soltarDeBurbuja();
        setDesdeOculta(desde ?? null);
        setOcultaEn(paso);
    };
    // Ocultarse sola al terminar de decirla (una vez por mensaje: si se
    // vuelve a abrir para consultarla, se queda). Sin voz, al tiempo de
    // leerla.
    useEffect(() => {
        if (!AUTO_OCULTAR.has(fase) || oculta || pausa) return undefined;
        const v = vivo.current;
        const clave = `${fase}|${claveTexto ?? ''}`;
        if (v.autoOculto === clave) return undefined;
        let reloj = 0;
        const ocultarYa = () => {
            if (vivo.current.oculta || vivo.current.pasoActual !== paso) return;
            v.autoOculto = clave;
            const r = document.querySelector('.driver-popover.tutorial-pop')?.getBoundingClientRect();
            ocultarGuia(r?.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null);
        };
        const quitar = alTerminarDeHablar((texto) => {
            const titulo = document.querySelector('.driver-popover.tutorial-pop .driver-popover-title')?.textContent ?? '';
            if (titulo && texto.startsWith(titulo.replace(/[«»"“”]/g, '').trim())) reloj = setTimeout(ocultarYa, 600);
        });
        // Sin voz (apagada, o el aparato no tiene voz en español y no llega
        // a hablar): al tiempo de leerla.
        const porLectura = () => {
            const texto = document.querySelector('.driver-popover.tutorial-pop .driver-popover-description')?.textContent ?? '';
            reloj = setTimeout(ocultarYa, Math.max(3500, texto.length * 65 - 2500));
        };
        const sinVoz = setTimeout(() => { if (!vozActiva() || !hablando()) porLectura(); }, 2500);
        return () => { quitar(); clearTimeout(reloj); clearTimeout(sinVoz); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fase, oculta, pausa, claveTexto]);

    const mostrarGuia = () => {
        vivo.current.hoja = false;
        vivo.current.menu = false;
        setOcultaEn(null);
        setRefoco((r) => r + 1);
    };

    // Terminar TODO (y decir cómo volver).
    const salir = () => { avisoInfo(TEXTO_RETOMAR); terminarRef.current?.(); };
    // Ir al principio de una parte. Las de práctica empiezan con el mapa
    // limpio (lo de antes queda en Deshacer) y sin el ejercicio anterior.
    const irAParte = (parte) => {
        const v = vivo.current;
        if (parte === 'libre') { setPaso('fin'); setRefoco((r) => r + 1); return; }
        setLugarNoSirve(null);
        if (parte === 'esquinas' || parte === 'tamano') {
            limpiarRef.current?.();
            v.referencia = null;
            v.esquinas = null;
            v.marcador?.remove();
            v.marcador = null;
        }
        // A las esquinas, siempre por la revisión del lugar (saltar o repetir
        // las ponía donde estuviera la vista, aunque fuera la ciudad).
        if (parte === 'esquinas') {
            setPaso('buscar');
            setRefoco((r) => r + 1);
            comprobarLugar();
            return;
        }
        setPaso(INICIO_PARTE[parte]);
        setRefoco((r) => r + 1);
    };
    // Otra vez a buscar terreno, sin las esquinas de práctica.
    const irABuscar = () => {
        const v = vivo.current;
        limpiarRef.current?.();
        v.referencia = null;
        v.esquinas = null;
        v.marcador?.remove();
        v.marcador = null;
        setPaso('buscar');
        setRefoco((r) => r + 1);
    };
    const saltarParte = () => {
        const sig = SIGUIENTE_PARTE[PARTE[paso]];
        if (sig) irAParte(sig);
        // La última (libre): saltarla es terminar; la mano sigue en el asistente.
        else terminarRef.current?.(true);
    };
    const repetirParte = () => irAParte(PARTE[paso]);

    // Cada fase: su foco y su burbuja, cuando lo que se resalta ya está
    // quieto (las hojas y el mapa entran con animación).
    useEffect(() => {
        const v = vivo.current;
        const d = v.d;
        if (!d || !mapa) return undefined;
        if (pausa || oculta) { d.destroy(); return undefined; }
        v.desde = performance.now();
        v.hoja = false;
        // Lo de ESTE paso aunque la burbuja explique un toque fallido.
        const base = fase === 'fuera' ? paso : fase;
        fijarToquesTutorial(base in TOQUES ? TOQUES[base] : 'nada');
        // Deshacer: uno solo al deshacer la unión; mientras quede algo en
        // «deshacer todo» (más allá saldría el trazo de antes del limpiar);
        // libre al final; en lo demás, nada.
        let deshechos = 0;
        fijarDeshacerTutorial(base === 'fin' || base === 'ilegal-deshacer' ? null
            : base === 'deshacerUnion' ? () => deshechos++ === 0
                : base === 'deshacerTodo' ? () => datosRef.current.n > 0 || datosRef.current.cerrado
                    : () => false);
        document.body.classList.toggle('tutorial-libre', base === 'fin' || ARRASTRE.has(base));
        if (!CON_PUNTO.has(fase)) { v.marcador?.remove(); v.marcador = null; }
        const g = guion(tactil, {
            sobreCiudad: ciudad, encimaDe, invalido, bienPuesta, lugarNoSirve, ubicacionFallo,
            sitio: sitio?.clave, mapaFijo: MAPA_FIJO.has(paso), arrastrando: ARRASTRE.has(paso),
            ubicacionNegada: Boolean(UBICAR()?.disabled) && !etapaUbicacion,
            etapaUbicacion, errorUbicacion, ubicado,
        })[fase];
        if ((fase.startsWith('esquina') || fase === 'colocar') && mapa.getZoom() < ZOOM_CERCA && !v.referencia) {
            mapa.easeTo({ zoom: ZOOM_CERCA, duration: 500 });
        }
        const conSiguiente = Boolean(g.siguiente);
        v.menu = false;
        const libre = base === 'fin' || ARRASTRE.has(base);
        // «limpiar»: sin pieza (la burbuja al centro y todo quieto).
        const pieza = () => {
            if (fase === 'limpiar' || fase === 'buscar-revisa') return null;
            // El toque fallido: con el mapa fijo (o arrastrando), el mapa;
            // si se puede mover, el + y − (pedido: "hacer énfasis en esos
            // controles").
            if (fase === 'fuera') {
                return MAPA_FIJO.has(paso) || ARRASTRE.has(paso) ? mapa.getContainer() : (ZOOM_CTRL() ?? mapa.getContainer());
            }
            const foco = FOCO[fase];
            if (typeof foco === 'function') return foco();
            return foco ? document.querySelector(foco) : mapa.getContainer();
        };
        const enfocar = () => {
            if (vivo.current.d !== d) return;
            if (CON_PUNTO.has(fase)) fijarReferencia();
            // El mapa entero, A RAS (con margen el hueco se metía en la barra
            // lateral y quedaba una franja clara; reportado); un botón, con aire.
            const enMapa = pieza() === mapa.getContainer();
            d.setConfig({ ...BASE_DRIVER, animate: animacionesActivas(), stagePadding: enMapa ? 0 : 6, stageRadius: enMapa ? 0 : 14 });
            d.highlight({
                element: pieza() ?? undefined,
                popover: {
                    title: g.titulo,
                    description: SUGERIR_OCULTAR.has(fase) ? g.texto + PISTA_OCULTAR : g.texto,
                    popoverClass: `tutorial-pop${enMapa || libre ? ' tutorial-pop--arriba' : ''}`,
                    // «Saltar» en todos los pasos (pedido): termina el tutorial.
                    showButtons: conSiguiente ? ['previous', 'next', 'close'] : ['previous', 'close'],
                    prevBtnText: TEXTO_SALIR,
                    onPrevClick: () => confirmarSalida(() => salir()),
                    nextBtnText: g.siguiente,
                    doneBtnText: g.siguiente,
                    onNextClick: () => {
                        // Terminado de verdad: la mano sigue en el asistente.
                        if (fase === 'fin') { terminarRef.current?.(true); return; }
                        // Al quedar limpio, `avanzar` pasa solo a «ubicar».
                        if (fase === 'limpiar') { limpiarRef.current?.(); return; }
                        if (fase === 'ilegal-esquinas') { irABuscar(); return; }
                        if (fase === 'fuera') { setSitio(null); return; }
                        if (fase === 'buscar-lugar') { onBuscarRef.current?.(); return; }
                        if (fase === 'buscar' || fase === 'buscar-malo') { comprobarLugar(); return; }
                        if (fase.startsWith('ubicar')) { setErrorUbicacion(null); cerrarAvisosFijos(); setPaso('buscar'); }
                    },
                    onCloseClick: () => confirmarSalida(() => salir()),
                    onPopoverRender: conAcciones({
                        // Celebra lo logrado; si no, contenta.
                        animo: fase === 'ilegal-revisa' ? 'pensativo' : fase.startsWith('ilegal') ? 'preocupado' : g.titulo.startsWith('¡') || bienPuesta ? 'feliz' : fase === 'limpiar' ? 'saludo' : 'contento',
                        ocultar: ocultarGuia,
                        sugerirOcultar: SUGERIR_OCULTAR.has(fase),
                        // El rescate no se salta: hasta que quede libre.
                        ...(fase.startsWith('ilegal') ? {} : {
                            saltarPaso: () => saltarParte(),
                            repetir: PARTE[fase] === 'inicio' ? null : () => repetirParte(),
                        }),
                    }),
                },
            });
        };
        // Al mover o rotar: la parcela entera a la vista, entre la burbuja y
        // el panel, y sin inclinación (inclinada, la etiqueta «Moviendo»
        // quedaba en el cielo).
        if (ENCUADRA.has(fase)) encuadrarParcela();
        // Tras acercarse, y con lo que se resalta ya quieto.
        let cancelar = () => {};
        // Sin esperar: enfoca ya y sigue a la pieza mientras se acomoda.
        const esperar = () => { cancelar = enfocarCuandoQuieto(pieza, enfocar, { alMoverse: () => d.refresh(), tope: 1200 }); };
        if (mapa.isMoving()) mapa.once('moveend', esperar);
        else esperar();
        return () => { mapa.off('moveend', esperar); cancelar(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de fase
    }, [fase, mapa, tactil, refoco, pausa, oculta, bienPuesta, claveTexto, fase === 'fuera' ? paso : null]);

    // El mapa quieto mientras se ponen las esquinas: sin arrastre ni zoom
    // (gestos ni rueda); el clic sigue llegando. Los controles del mapa, que
    // lo moverían, se apagan con `body.tutorial-mapa-fijo` (CSS).
    useEffect(() => {
        if (!mapa || !MAPA_FIJO.has(paso)) return undefined;
        const manejos = ['dragPan', 'scrollZoom', 'boxZoom', 'dragRotate', 'keyboard', 'doubleClickZoom', 'touchZoomRotate', 'touchPitch']
            .map((k) => mapa[k]).filter(Boolean);
        const antes = manejos.map((h) => h.isEnabled());
        manejos.forEach((h) => h.disable());
        document.body.classList.add('tutorial-mapa-fijo');
        return () => {
            manejos.forEach((h, i) => { if (antes[i]) h.enable(); });
            document.body.classList.remove('tutorial-mapa-fijo');
        };
    }, [mapa, paso]);

    // Buscar a mano y «mi ubicación»: el mapa vuelve primero a la vista del
    // estado (pedido: "en ambos casos el mapa se reinicia al zoom del
    // estado"), así se ve a dónde lleva cada uno. En «ubicar», el viaje que
    // hace el botón (moveend) pasa a «Ve a un lugar libre»; si la ubicación
    // falla, también, diciéndolo. Buscar NO avanza por moverse: avanza al
    // elegir un lugar en el buscador (`lugaresElegidos`).
    useEffect(() => {
        if (!mapa || (paso !== 'buscar-lugar' && paso !== 'ubicar')) return undefined;
        const vista = vistaRef.current;
        let listo = false;
        // Se distingue el viaje de la guía (eventData `reinicioGuia`) del que
        // hace el botón de ubicación: sin eso, el final del viaje del
        // buscador contaba como "ya te ubicaste" y se saltaba el paso.
        const alParar = (e) => {
            if (e?.reinicioGuia) { listo = true; return; }
            if (paso === 'ubicar' && listo) setPaso('buscar');
        };
        const reiniciar = () => {
            if (vista && mapa.getZoom() > vista.zoom + 0.5) {
                mapa.flyTo({ center: vista.center, zoom: vista.zoom, pitch: 0, bearing: 0, duration: animacionesActivas() ? 1000 : 0 },
                    { reinicioGuia: true });
            } else listo = true;
        };
        // Lo que se esté moviendo (el viaje del buscador) termina primero.
        const alTerminarViaje = () => reiniciar();
        if (mapa.isMoving()) mapa.once('moveend', alTerminarViaje);
        else reiniciar();
        mapa.on('moveend', alParar);
        const geo = mapa._controls?.find((c) => c instanceof maplibregl.GeolocateControl);
        // El botón del mapa: buscando → encontrado / falló, en vivo.
        const empieza = () => setUbicandoCtrl(true);
        const encontrado = () => { setUbicandoCtrl(false); setUbicado(true); };
        const fallo = () => {
            setUbicandoCtrl(false);
            setUbicacionFallo(true);
            setErrorUbicacion('No pude encontrar tu ubicación: falta el permiso o el GPS está apagado.');
        };
        if (paso === 'ubicar') {
            geo?.on('trackuserlocationstart', empieza);
            geo?.on('geolocate', encontrado);
            geo?.on('error', fallo);
        }
        return () => {
            mapa.off('moveend', alTerminarViaje);
            mapa.off('moveend', alParar);
            geo?.off('trackuserlocationstart', empieza);
            geo?.off('geolocate', encontrado);
            geo?.off('error', fallo);
        };
    }, [mapa, paso]);

    // La mano: su objetivo en cada cuadro (un botón, un punto del mapa o el
    // centro), con el gesto del paso.
    const caja = useRef({ r: null, en: 0 });
    const objetivo = (t) => {
        if (!mapa) return null;
        const v = vivo.current;
        // Asentándose (la fase nueva aún no se muestra): la mano espera y la
        // lógica del paso de antes no vuelve a enfocar nada.
        if (faseAhora !== fase) return null;
        const enPausa = hayAvisoEncima({ menus: false });
        if (enPausa !== pausa) setPausa(enPausa);
        // Oculta en los pasos de buscar: la mano enseña los gestos.
        if (enPausa || (oculta && !AUTO_OCULTAR.has(fase))) return null;
        // Un menú abierto que este paso no pide (p. ej. «Editar» en el paso
        // libre): la mano se va; señalaba lo de detrás (reportado).
        if (!/^editar-|^ilegal$/.test(fase) && document.querySelector('ion-action-sheet:not(.overlay-hidden)')) return null;
        const c = caja.current;
        if (!c.r || t - c.en > 500) { c.r = mapa.getContainer().getBoundingClientRect(); c.en = t; }
        const proyectar = (ll) => {
            if (!ll) return null;
            const p = mapa.project(ll);
            if (p.x < 0 || p.y < 0 || p.x > c.r.width || p.y > c.r.height) return null;
            return { x: c.r.left + p.x, y: c.r.top + p.y };
        };
        switch (fase) {
            case 'ilegal-revisa': return null;
            case 'ilegal-esquinas': return { punto: centroDe('.driver-popover-next-btn'), enBurbuja: true };
            case 'buscar-lugar': {
                const lupa = document.querySelector(BUSCADOR);
                return lupa?.offsetWidth ? { punto: centroDe(lupa) } : { punto: centroDe('.driver-popover-next-btn'), enBurbuja: true };
            }
            case 'buscar-revisa': return null;
            case 'fuera': {
                if (ARRASTRE.has(paso)) return null;
                if (paso.startsWith('esquina')) return { punto: proyectar(v.esquinas?.[Number(paso.slice(-1)) - 1]) };
                if (paso === 'colocar') return { punto: proyectar(v.referencia) };
                if (paso === 'unir') return { punto: proyectar(v.verts[0]) };
                return { punto: centroDe(ZOOM_CTRL()) };
            }
            case 'ubicar': case 'ubicar-buscando': return { punto: centroDe(UBICAR) };
            case 'ubicar-error': return { punto: centroDe(FOCO['ubicar-error']()) };
            case 'buscar-malo':
            case 'buscar':
                // Con la burbuja a la vista, sin gestos (se leen ahí).
                if (!oculta) return null;
                // Alterna moverse y acercarse, donde irá el cuadro.
                return {
                    punto: centroLibre().pantalla,
                    gesto: Math.floor(t / 2600) % 2 ? 'acercar' : 'arrastrar',
                };
            case 'esquina1': case 'esquina2': case 'esquina3': case 'esquina4':
                return { punto: proyectar(v.esquinas?.[Number(fase.slice(-1)) - 1]) };
            case 'unir': return { punto: proyectar(v.verts[0]) };
            case 'tamano': {
                // Para practicar, una de 4 mecates o más: con 1 no hay qué
                // pintar arrastrando en el asistente (reportado).
                const opciones = [...document.querySelectorAll(OPCION_TAMANO)];
                const opcion = centroDe(opciones.find((o) => parseInt(o.querySelector('strong')?.textContent, 10) >= 4) ?? opciones[0]);
                if (!opcion && v.hoja) { v.hoja = null; setRefoco((r) => r + 1); }
                // La hoja de tamaños abierta, en DOS tiempos: primero los
                // GRUPOS (pedido: "no me enseñó a usar los presets"), luego
                // elegir uno. Cada uno con la hoja ya quieta.
                const grupo = document.querySelector('.tamano-parcela .jelly-radio__chip[aria-checked="true"]')?.textContent;
                if (opcion && v.hoja === 'grupos' && v.grupo0 != null && grupo !== v.grupo0) v.hoja = 'a-elegir';
                const enfocarHoja = (titulo, texto, siguiente) => enfocarCuandoQuieto(() => document.querySelector(HOJA_TAMANO), () => vivo.current.pasoActual === 'tamano' && !vivo.current.oculta && v.d?.highlight({
                    element: HOJA_TAMANO,
                    popover: {
                        title: titulo,
                        description: texto + PISTA_OCULTAR,
                        showButtons: siguiente ? ['previous', 'next', 'close'] : ['previous', 'close'],
                        nextBtnText: siguiente,
                        onNextClick: () => { v.hoja = 'a-elegir'; },
                        prevBtnText: TEXTO_SALIR,
                        onPrevClick: () => confirmarSalida(() => salir()),
                        onCloseClick: () => confirmarSalida(() => salir()),
                        onPopoverRender: conAcciones({
                            saltarPaso: () => saltarParte(), repetir: () => repetirParte(), ocultar: ocultarGuia, sugerirOcultar: true,
                        }),
                    },
                }));
                if (opcion && !v.hoja && v.d) {
                    v.hoja = 'grupos';
                    v.grupo0 = grupo;
                    enfocarHoja('Tamaños por grupos',
                        `Van en grupos: Chica, Mediana, Grande y Hectáreas. ${tactil ? 'Toca' : 'Haz clic en'} otro grupo para ver sus medidas (cada cuadrito dibuja la forma).`,
                        'Siguiente');
                }
                if (v.hoja === 'a-elegir' && v.d) {
                    v.hoja = 'elegir';
                    enfocarHoja('Elige uno',
                        'Elige el que más se parezca a tu parcela; para practicar, uno de 4 mecates o más. Luego lo colocas en el mapa de un toque.');
                }
                // Mostrando los grupos: la mano, en otro grupo.
                if (v.hoja === 'grupos') return { punto: centroDe('.tamano-parcela .jelly-radio__chip[aria-checked="false"]') };
                return { punto: opcion ?? centroDe(TAMANO) };
            }
            case 'colocar': return { punto: proyectar(v.referencia) ?? { x: c.r.left + c.r.width / 2, y: c.r.top + c.r.height / 2 } };
            case 'fin': return { punto: centroDe(PRINCIPAL) };
            case 'editar-mover': case 'editar-rotar': case 'ilegal': {
                // Con su menú abierto: la opción («Mover» / «Rotar»).
                const quiero = fase === 'editar-rotar' ? /rotar/i : /mover/i;
                const opcion = [...document.querySelectorAll('ion-action-sheet:not(.overlay-hidden) .action-sheet-button')]
                    .find((b) => quiero.test(b.textContent));
                if (opcion && !v.menu && v.d) {
                    v.menu = true;
                    const pasoMenu = paso;
                    enfocarCuandoQuieto(() => opcion, () => vivo.current.pasoActual === pasoMenu && !vivo.current.oculta && opcion.isConnected && v.d?.highlight({
                        element: opcion,
                        popover: {
                            title: fase === 'editar-rotar' ? 'Elige «Rotar»' : 'Elige «Mover»',
                            description: 'En este menú están Mover, Rotar y Ajustar la rejilla de mecates.',
                            showButtons: ['previous', 'close'],
                            prevBtnText: TEXTO_SALIR,
                            onPrevClick: () => confirmarSalida(() => salir()),
                            onCloseClick: () => confirmarSalida(() => salir()),
                            onPopoverRender: conAcciones(fase === 'ilegal' ? { animo: 'preocupado' }
                                : { saltarPaso: () => saltarParte(), repetir: () => repetirParte() }),
                        },
                    }));
                }
                // Se cerró el menú sin elegir: el foco vuelve al botón.
                if (!opcion && v.menu) { v.menu = false; setRefoco((r) => r + 1); }
                return { punto: opcion ? centroDe(opcion) : centroDe(EDITAR) };
            }
            case 'mover-arrastrar': case 'rotar-arrastrar': case 'ilegal-arrastrar': {
                // Sobre la etiqueta del modo («Moviendo» / «Rotando»), que es
                // de donde se agarra (pedido: "que busque esos íconos"), y el
                // ✓ cuando se soltó un rato.
                // En el rescate, el ✓ cuando ya quedó libre (no por tiempo).
                const listo = fase === 'ilegal-arrastrar' ? !hayProblema && !revisando : performance.now() - v.desde > 7000;
                if (listo) return { punto: centroDe(LISTO_EDITAR) };
                const quiero = rotando ? /rotando/i : /moviendo/i;
                const insignia = [...document.querySelectorAll('.vertice-rotulo')]
                    .find((e) => quiero.test(e.querySelector('.vertice-rotulo__pie')?.textContent ?? ''));
                return { punto: centroDe(insignia) ?? centroDe(LISTO_EDITAR), gesto: 'arrastrar' };
            }
            default: return { punto: centroDe(FOCO[fase]) };
        }
    };

    return (
        <>
            <ManoGuia objetivo={objetivo} />
            {oculta && <PastillaGuia arriba desde={desdeOculta} onMostrar={mostrarGuia} />}
        </>
    );
}
