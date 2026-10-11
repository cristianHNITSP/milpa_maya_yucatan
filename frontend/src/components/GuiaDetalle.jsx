/**
 * La guía del DETALLE de una parcela («Ver más información»): sigue a la del
 * trazo y la del asistente hasta CALCULAR y explica cada parte (pedido:
 * "extiende el tutorial hasta la sección para calcular, explicando qué es
 * cada cosa; robusto; si se cierra, poder continuar").
 *
 * Una lista de pasos en el orden en que se ven al bajar:
 *   · los que solo EXPLICAN avanzan con «Siguiente»;
 *   · los que piden HACER algo (arreglar lo que falta, guardar, calcular)
 *     esperan a que pase, con la mano señalando;
 *   · el que no aplica (ya calculada, nada que guardar…) se salta solo; una
 *     pieza que todavía no se pinta se espera un momento antes de saltarla.
 *
 * El paso en que va se GUARDA por parcela (utils/tutorialGuiado.js): cerrar
 * el detalle y volver a abrirlo sigue ahí. La burbuja es la de las demás
 * guías (cuatro bandas, voz de Hojita, glosario) y se pausa con una alerta
 * o un «¿Qué es…?» encima.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { driver } from 'driver.js';
import ManoGuia from './ManoGuia';
import QueEsEsto from './QueEsEsto';
import {
    BASE_DRIVER, centroDe, conAcciones, enfocarCuandoQuieto, hayAvisoEncima, TEXTO_SALIR,
} from '../utils/manoGuia';
import { fijarTutorialActivo, pedirGuiaDetalle, terminarGuiaDetalle } from '../utils/tutorialGuiado';
import { animacionesActivas } from '../utils/movimiento';
import { avisoInfo } from '../utils/avisos';
import './TutorialTrazo.css';

// Cada tarjeta monta SU detalle (oculto mientras no se abre): todo se busca
// en el que está ABIERTO, no en el primero del documento.
const abierto = () => [...document.querySelectorAll('ion-modal.modal-parcela')]
    .find((m) => !m.classList.contains('overlay-hidden') && m.classList.contains('show-modal')) ?? null;
const todos = (sel) => [...(abierto()?.querySelectorAll(sel) ?? [])];
// Cuánto se espera a que una pieza se pinte antes de dar el paso por no
// aplicable (el detalle carga sus partes por tandas).
const ESPERA_PIEZA_MS = 1500;

const visible = (el) => (el && el.getBoundingClientRect().width > 0 ? el : null);
const en = (sel) => visible(abierto()?.querySelector(sel) ?? null);
// El detalle ya abierto y pintado (su mapa y sus secciones): antes de eso no
// se decide nada. Al reabrirlo, «Antes de calcular» aún no se veía, se daba
// por resuelto y la guía se saltaba pasos.
const detalleListo = () => Boolean(en('.modal-parcela__mapa') && todos('header.seccion__titulo').some((h) => visible(h)));
// La primera VISIBLE con ese título (hay copias ocultas, p. ej. otra
// «Parcela» de 0×0 antes de la de verdad).
const seccion = (titulo) => todos('header.seccion__titulo')
    .filter((x) => x.textContent.trim().startsWith(titulo))
    .map((h) => visible(h.closest('section') ?? h.parentElement))
    .find(Boolean) ?? null;
const kpi = (rotulo) => visible(todos('.kpi-loseta')
    .find((k) => k.querySelector('.kpi-loseta__rotulo')?.textContent.trim().startsWith(rotulo)) ?? null);
const boton = (re) => visible(todos('button')
    .find((b) => re.test(b.textContent.trim())) ?? null);
const botonCalcular = () => boton(/^(Calcular|Calculando…)$/);
const calculando = () => /Calculando/.test(botonCalcular()?.textContent ?? '');
const hayResultado = () => Boolean(kpi('Déficit hídrico')?.querySelector('.kpi-loseta__valor'));
const guardarPendiente = () => { const b = boton(/^Guardar los ajustes$/); return b && !b.disabled ? b : null; };

const GLOSA = {
    mecate: '¿Qué es un mecate?', kc: '¿Qué es el Kc?', et0: '¿Qué es la ET₀?', hsp: '¿Horas de sol pleno?',
    tuberia: '¿Qué es la tubería?', manguera: '¿Y la manguera?', temporada: '¿Para qué la temporada?',
    separacion_goteros: '¿Separación entre goteros?', separacion_cintas: '¿Separación entre cintas?',
    demanda: '¿Qué es el déficit?', cdt: '¿Qué es la CDT?', kwp: '¿Qué es un kWp?', paneles: '¿Los paneles?', bomba: '¿La bomba?',
};

// [id, pieza, título, texto, opciones]. `espera`: el paso pide HACER algo y
// avanza solo cuando pasa. `centro`: sin pieza, la burbuja al centro.
const PASOS = [
    ['hola', () => en('.cabecera'), '¡Esta es tu parcela!',
        'Aquí está todo lo de tu parcela: arriba su dibujo con el riego; abajo, los datos con que se calcula y, ya calculada, la propuesta: cuánta agua, qué bomba y cuántos paneles. Te enseño cada parte.',
        { siguiente: 'Empezar', animo: 'saludo' }],
    ['mapa', () => en('.modal-parcela__mapa'), 'El dibujo de tu riego',
        'Tu parcela con sus mecates de colores, uno por cultivo; los puntos que riegan, la tubería desde tu pozo y, ya calculada, la bomba y los paneles. Puedes girarlo y acercarlo.',
        { glosario: ['tuberia', 'manguera'] }],
    ['cultivos', () => seccion('Cultivos'), 'Lo que siembras',
        'Cuántos mecates tiene cada cultivo y su Kc: cuánta agua gasta comparado con un pasto. De aquí sale cuánta agua pide tu parcela.',
        { glosario: ['kc', 'mecate'] }],
    ['parcela', () => seccion('Parcela'), 'Tu terreno',
        'La superficie, qué tan lejos está tu pozo (de eso sale cuánta tubería hace falta) y cuándo siembras. Si siembras en una sola temporada, elígela: el sistema puede salir más chico.',
        { glosario: ['temporada'] }],
    ['riego', () => seccion('Riego por cultivo'), 'Cómo riegas',
        'Con qué riegas cada cultivo, goteo o aspersión. Arriba de esto puedes afinar tu tipo de tierra y cada cuánto van goteros y cintas; si no lo sabes, déjalo: uso valores típicos.',
        { glosario: ['separacion_goteros', 'separacion_cintas'] }],
    ['accesorios', () => seccion('Accesorios'), 'Codos y válvulas',
        'Cada codo, te o válvula de la tubería frena un poco el agua y la bomba tiene que empujar más. Si no sabes cuántos lleva, deja lo que viene puesto.'],
    ['clima', () => seccion('Con qué se va a calcular'), 'El clima de tu zona',
        'Esto no lo llenas tú: el sol que hay, cuánta agua se evapora y cuánto llueve en tu zona, mes por mes. Lo saco de los datos de tu municipio.',
        { glosario: ['hsp', 'et0'] }],
    ['faltan', () => en('#antes-de-calcular'), 'Antes de calcular falta algo',
        'Cada renglón dice qué falta y dónde se arregla. Cuando lo resuelvas, sigo yo.',
        { espera: () => !en('#antes-de-calcular'), animo: 'preocupado' }],
    ['guardar', guardarPendiente, 'Guarda tus cambios',
        'Cambiaste algo arriba: toca «Guardar los ajustes» para que el cálculo use lo nuevo.',
        { espera: () => !guardarPendiente(), mano: true }],
    ['calcular', () => { const b = botonCalcular(); return b && !b.disabled && !hayResultado() && !calculando() ? b : null; },
        '¡Ahora sí, a calcular!',
        'Toca «Calcular»: con todo lo anterior calculo cuánta agua necesita tu parcela, qué bomba la sube de tu pozo y cuántos paneles la mueven con el sol.',
        { espera: () => calculando() || hayResultado(), mano: true, animo: 'feliz' }],
    ['calculando', () => (calculando() ? botonCalcular() : null), 'Calculando…',
        'Unos segundos: reviso los doce meses del año y busco el equipo que alcanza en el más seco.',
        { espera: () => hayResultado() && !calculando(), animo: 'pensativo' }],
    ['agua', () => kpi('Déficit hídrico'), 'El agua que necesita',
        'Cuánta agua hay que darle a tu parcela al día en el mes que más pide, el más seco. Con este número se elige todo lo demás.',
        { glosario: ['demanda'] }],
    ['cdt', () => kpi('Carga dinámica'), 'Qué tanto empuja la bomba',
        'La altura que la bomba tiene que vencer: lo hondo que está el agua en tu pozo, más la presión que pide el riego y lo que frena la tubería.',
        { glosario: ['cdt'] }],
    ['kwp', () => kpi('Potencia fotovoltaica'), 'Los paneles',
        'La potencia de paneles solares que hace falta para mover la bomba con el sol de tu zona.',
        { glosario: ['kwp', 'paneles'] }],
    ['caudal', () => kpi('Caudal de la bomba'), 'Cuánta agua da la bomba',
        'Los metros cúbicos por hora que tiene que dar la bomba mientras hay sol.',
        { glosario: ['bomba'] }],
    ['comprar', () => seccion('Cuánto hace falta'), 'Lo que hay que comprar',
        'Cuánta tubería, manguera y demás piezas hacen falta, y el equipo que cumple.'],
    ['cuando', () => visible(todos('summary').find((s) => /Cuándo regar/.test(s.textContent))?.closest('details') ?? null),
        'Cuándo regar',
        'Ábrelo para ver a qué horas conviene regar cada mes, según el sol de tu zona.'],
    ['documento', () => visible(abierto()?.querySelector('.modal-parcela__documento-texto')?.parentElement ?? null),
        'Tu documento',
        'Guarda la propuesta y aquí generas un PDF para llevarlo a cotizar o enseñárselo a un técnico.'],
    ['fin', () => null, '¡Ya conoces tu parcela!',
        'Puedes cambiar cualquier dato y volver a calcular. Si quieres repasar esta guía, toca la mano de arriba.',
        { centro: true, siguiente: 'Terminar', animo: 'feliz' }],
];

export default function GuiaDetalle({ parcelaId, pasoInicial = 0, onTerminar }) {
    const [i, setI] = useState(Math.min(pasoInicial, PASOS.length - 1));
    const [pausa, setPausa] = useState(false);
    const [glosa, setGlosa] = useState(null);
    const vivo = useRef({ d: null, haciaAtras: false, desde: 0 });
    const terminarRef = useRef(onTerminar);
    useLayoutEffect(() => { terminarRef.current = onTerminar; });

    // Los demás asistentes se callan mientras tanto.
    useEffect(() => {
        fijarTutorialActivo(true);
        const v = vivo.current;
        v.d = driver({ ...BASE_DRIVER, animate: animacionesActivas() });
        return () => { v.d?.destroy(); v.d = null; fijarTutorialActivo(false); };
    }, []);

    // El paso en que va, guardado: cerrar y volver a abrir sigue aquí.
    useEffect(() => { pedirGuiaDetalle(parcelaId, i); }, [parcelaId, i]);

    const ir = (n) => {
        vivo.current.haciaAtras = n < i;
        if (n >= PASOS.length) { terminarGuiaDetalle(); terminarRef.current?.(); return; }
        setI(Math.max(0, n));
    };
    // «Salir de la guía»: se acaba (se vuelve a empezar con la mano).
    const salir = () => {
        terminarGuiaDetalle();
        avisoInfo('Puedes volver a ver esta guía con la mano de arriba del detalle.');
        terminarRef.current?.();
    };
    // La ×: la guía se PAUSA donde iba (la capa tapaba el cerrar del detalle;
    // así se puede cerrar y, al volver a abrir la parcela, sigue aquí).
    const pausar = () => {
        avisoInfo('La guía queda donde ibas: sigue al volver a abrir tu parcela.');
        terminarRef.current?.();
    };

    // Cada paso: espera su pieza (o la salta si no llega), y la enfoca quieta.
    useEffect(() => {
        const v = vivo.current;
        const d = v.d;
        if (!d) return undefined;
        if (pausa) { d.destroy(); return undefined; }
        const [, pieza, titulo, texto, op = {}] = PASOS[i];
        let cancelar = () => {};
        let raf = 0;
        const enfocar = () => {
            if (vivo.current.d !== d) return;
            d.highlight({
                element: (op.centro ? null : pieza()) ?? undefined,
                popover: {
                    title: titulo,
                    description: texto,
                    popoverClass: 'tutorial-pop',
                    showButtons: op.espera ? ['previous', 'close'] : ['previous', 'next', 'close'],
                    prevBtnText: TEXTO_SALIR,
                    nextBtnText: op.siguiente ?? 'Siguiente',
                    doneBtnText: op.siguiente ?? 'Siguiente',
                    onPrevClick: salir,
                    onCloseClick: pausar,
                    onNextClick: () => ir(i + 1),
                    onPopoverRender: conAcciones({
                        animo: op.animo ?? 'contento',
                        glosario: (op.glosario ?? []).map((k) => ({ texto: GLOSA[k], alPulsar: () => setGlosa(k) })),
                        anterior: i > 0 ? () => ir(i - 1) : null,
                        saltarPaso: i < PASOS.length - 1 ? () => ir(i + 1) : null,
                        repetir: i > 0 ? () => { vivo.current.haciaAtras = true; setI(0); } : null,
                    }),
                },
            });
        };
        // La pieza: se espera a que se pinte; si no llega, el paso no aplica.
        // Nada se decide con el detalle a medio abrir.
        const buscar = () => {
            if (!detalleListo()) { v.desde = performance.now(); raf = requestAnimationFrame(buscar); return; }
            // Ya hecho (lo que pedía hacer ya pasó): siguiente.
            if (op.espera?.()) { ir(v.haciaAtras ? i - 1 : i + 1); return; }
            const el = op.centro ? document.body : pieza();
            if (el) {
                el.scrollIntoView?.({ block: 'center', behavior: animacionesActivas() ? 'smooth' : 'auto' });
                cancelar = enfocarCuandoQuieto(() => (op.centro ? null : pieza()), enfocar, { tope: 900 });
                return;
            }
            if (performance.now() - v.desde > ESPERA_PIEZA_MS) { ir(v.haciaAtras ? i - 1 : i + 1); return; }
            raf = requestAnimationFrame(buscar);
        };
        v.desde = performance.now();
        buscar();
        return () => { cancelAnimationFrame(raf); cancelar(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar de paso o de pausa
    }, [i, pausa]);

    // Cada cuadro: pausa con alertas, los pasos que esperan algo y la mano.
    const objetivo = () => {
        const v = vivo.current;
        const encima = hayAvisoEncima();
        if (encima !== pausa) setPausa(encima);
        if (encima) return null;
        if (!detalleListo()) return null;
        const [, pieza, , , op = {}] = PASOS[i];
        // Ya pasó lo que pedía: al siguiente (una sola vez por paso; este
        // cuadro puede repetirse antes de que React repinte).
        if (op.espera && v.salioDe !== i && performance.now() - v.desde > 400 && op.espera()) {
            v.salioDe = i;
            ir(i + 1);
            return null;
        }
        // El foco sigue a la pieza si el contenido se desplaza.
        const el = op.centro ? null : pieza();
        const r = el?.getBoundingClientRect();
        const caja = r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : '';
        if (caja !== v.caja) { v.caja = caja; v.d?.refresh(); }
        return op.mano && el ? { punto: centroDe(el) } : null;
    };

    return (
        <>
            <ManoGuia objetivo={objetivo} />
            {glosa && <QueEsEsto clave={glosa} abiertoFuera onCerrar={() => setGlosa(null)} />}
        </>
    );
}
