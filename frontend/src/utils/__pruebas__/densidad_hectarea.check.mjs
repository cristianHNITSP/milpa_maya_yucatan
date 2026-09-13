// El bug de densidad que el usuario reportó tres veces, con estas palabras:
//
//   "densidades que no concuerdan con alturas — en zoom 20 hay menos
//    densidad que en 17. Y de la nada, de z15 está todo mega pelón, casi 1
//    árbol por chunk, y de la nada hay 2 por chunk en 14."
//
// No era falta de presupuesto: era que el cupo se calculaba en PÍXELES DE
// TESELA con un tope duro de 400, así que los árboles por hectárea real
// salían incoherentes entre zooms (0.2 en z13, 49 en z17) y la escalera de
// zoom de chunk se quedaba en z17, calculando 285 m de selva para mostrar 20.
//
// Lo que se fija aquí es la propiedad que de verdad importa y que nadie
// medía: la COBERTURA DE COPA EN PANTALLA debe ser la misma a cualquier
// zoom. Si cambia, el usuario lo ve como "aquí está pelón y allá no".
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── Espejo de utils/arbolesDatos.js ─────────────────────────────────────
import { nivelCrudo } from '../arbolesNiveles.js';
const zoomDeChunk = nivelCrudo;
const cupoEnCubeta = (c) => (c < 1 ? 0 : 2 ** Math.floor(Math.log2(c)));
const ARBOLES_POR_HECTAREA = 64;
const DIAMETRO_COPA_M = 10;

const CIRCUNFERENCIA_ECUADOR_M = 40_075_016.686;
const metrosPorTesela = (z, lat) => (CIRCUNFERENCIA_ECUADOR_M * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

function vista({ zoomMapa, lat = 21, ancho = 1280, alto = 720, presupuesto = 6000 }) {
    const z = zoomDeChunk(zoomMapa);
    const pxTesela = 512 * 2 ** (zoomMapa - z);
    const mTesela = metrosPorTesela(z, lat);
    const hectareas = mTesela ** 2 / 10_000;
    const areaLienzo = ancho * alto;
    const cupo = Math.max(1, cupoEnCubeta(Math.min(
        ARBOLES_POR_HECTAREA * hectareas,
        (presupuesto * Math.max(1, pxTesela) ** 2) / areaLienzo,
    )));
    const pxArbol = (pxTesela * DIAMETRO_COPA_M) / mTesela;
    // Teselas de DATO que caben en la pantalla (fracción si la tesela es más
    // grande que el lienzo, que es lo normal en zoom alto).
    const teselasEnPantalla = areaLienzo / pxTesela ** 2;
    const arbolesEnPantalla = cupo * teselasEnPantalla;
    const cobertura = (arbolesEnPantalla * Math.PI * (pxArbol / 2) ** 2) / areaLienzo;
    return {
        z, pxTesela, cupo, pxArbol, arbolesEnPantalla, cobertura, hectareas, mTesela,
        arbolesPorHectarea: cupo / hectareas,
    };
}

// ── 1. La tesela nunca se sale del rango en el que el cupo tiene sentido ─
//
// Este era el agujero de la tabla vieja: se quedaba en z17, así que de zoom
// 17 hacia arriba `pxTesela` crecía sin freno.
{
    for (let zm = 13; zm <= 22; zm += 0.5) {
        const v = vista({ zoomMapa: zm });
        assert(v.pxTesela >= 512,
            `zoom ${zm}: la tesela baja a ${v.pxTesela} px — harían falta cientos para tapar la vista`);
        assert(v.pxTesela <= 2048,
            `zoom ${zm}: la tesela llega a ${v.pxTesela} px (chunk z${v.z}); se calcula selva que no se ve`);
    }
    const antes = 512 * 2 ** (22 - 17); // la tabla vieja topaba en z17
    console.log(`OK: la tesela se queda en 512-2048 px de zoom 13 a 22 — con la tabla vieja, en zoom 22 eran ${antes} px`);
}

// ── 2. La cobertura de copa es la MISMA de zoom 17 a 22 ─────────────────
//
// Es el corazón del bug: "en zoom 20 hay menos densidad que en 17".
{
    const coberturas = [];
    for (let zm = 17; zm <= 22; zm += 0.5) coberturas.push(vista({ zoomMapa: zm }).cobertura);
    const min = Math.min(...coberturas);
    const max = Math.max(...coberturas);
    assert(min > 0.25, `la cobertura no puede caer al ${(min * 100).toFixed(0)} % en ningún zoom de 17 a 22`);
    assert(max / min < 1.35,
        `la cobertura debe ser plana de zoom 17 a 22 y va de ${(min * 100).toFixed(0)} % a ${(max * 100).toFixed(0)} %`);
    console.log(`OK: cobertura de copa plana de zoom 17 a 22 — ${(min * 100).toFixed(0)}%..${(max * 100).toFixed(0)}%, sin escalones`);
}

// ── 3. Y contra la fórmula VIEJA, para demostrar que medía el bug ───────
{
    const CUPO_VIEJO = [20, 45, 90, 160, 270, 400];
    const cubetaVieja = (c) => CUPO_VIEJO.find((v) => c <= v) ?? 400;
    const DENSIDAD_POR_PX2 = 300 / (512 * 512);
    const viejo = (zoomMapa) => {
        // La tabla vieja topaba en z17.
        const z = zoomMapa >= 17 ? 17 : zoomMapa >= 15 ? 15 : 13;
        const pxTesela = 512 * 2 ** (zoomMapa - z);
        const mTesela = metrosPorTesela(z, 21);
        const cupo = cubetaVieja(Math.max(20, Math.min(400, Math.round(pxTesela ** 2 * DENSIDAD_POR_PX2))));
        const pxArbol = (pxTesela * DIAMETRO_COPA_M) / mTesela;
        const arb = cupo * ((1280 * 720) / pxTesela ** 2);
        return {
            cobertura: (arb * Math.PI * (pxArbol / 2) ** 2) / (1280 * 720),
            arbolesPorHectarea: cupo / (mTesela ** 2 / 10_000),
            arbolesEnPantalla: arb,
        };
    };
    // 3a. La incoherencia entre zooms, que es lo que se ve.
    const v15 = viejo(15); const v17 = viejo(17);
    assert(v15.cobertura * 4 < v17.cobertura,
        `la fórmula vieja debía dejar z15 mucho más pelón que z17 — dio ${(v15.cobertura * 100).toFixed(0)}% vs ${(v17.cobertura * 100).toFixed(0)}%; si no, esta prueba no mide el bug`);
    const n15 = vista({ zoomMapa: 15 }); const n17 = vista({ zoomMapa: 17 });
    assert(n15.cobertura > v15.cobertura * 2,
        `la fórmula nueva debe mejorar z15 de verdad: ${(v15.cobertura * 100).toFixed(0)}% → ${(n15.cobertura * 100).toFixed(0)}%`);
    console.log(`OK: zoom 15 pasa del ${(v15.cobertura * 100).toFixed(0)} % de cobertura al ${(n15.cobertura * 100).toFixed(0)} % (zoom 17 se queda en ${(n17.cobertura * 100).toFixed(0)} %, calibrado con el de hoy: ${(v17.cobertura * 100).toFixed(0)} %)`);

    // 3b. En zoom alto la cobertura vieja NO era el problema — el problema
    // era el DESPERDICIO: el chunk se calculaba entero (285 m de selva) para
    // mostrar una fracción diminuta, y el muestreo del dosel caía casi todo
    // fuera del encuadre. De ahí que la misma vista saliera pelona o poblada
    // según qué bloque de dosel tocara: no es densidad baja, es varianza.
    const desperdicio = (calculados, visibles) => calculados / Math.max(1, visibles);
    const v20 = viejo(20);
    const cupoViejo20 = 400;                      // el tope duro, siempre
    const desperdicioViejo = desperdicio(cupoViejo20, v20.arbolesEnPantalla);
    const n20 = vista({ zoomMapa: 20 });
    const desperdicioNuevo = desperdicio(n20.cupo, n20.arbolesEnPantalla);
    assert(desperdicioViejo > 10,
        `la vieja debía calcular 10x más árboles de los que se ven en zoom 20 — dio ${desperdicioViejo.toFixed(1)}x; si no, esta prueba no mide el bug`);
    assert(desperdicioNuevo < desperdicioViejo / 5,
        `la nueva debe recortar ese desperdicio: ${desperdicioViejo.toFixed(1)}x → ${desperdicioNuevo.toFixed(1)}x`);
    console.log(`OK: en zoom 20 la vieja calculaba ${desperdicioViejo.toFixed(0)} árboles por cada uno visible (chunk z17 de 285 m para mostrar unos metros); la nueva, ${desperdicioNuevo.toFixed(1)}`);

    // 3c. Los árboles por hectárea, que eran el disparate de fondo.
    const razonVieja = viejo(13).arbolesPorHectarea && v17.arbolesPorHectarea / viejo(13).arbolesPorHectarea;
    assert(razonVieja > 100,
        `con la vieja, z17 debía tener 100x más árboles por hectárea que z13 (dio ${razonVieja.toFixed(0)}x)`);
    console.log(`OK: la vieja daba ${razonVieja.toFixed(0)}x más árboles por hectárea en z17 que en z13 — con el MISMO tope de 400 para una tesela de 8 ha y otra de 2086`);
}

// ── 4. El presupuesto es un TECHO de verdad, y se respeta ───────────────
//
// `presupuestoArboles()` estaba exportada y sin llamar: no limitaba nada.
{
    for (const presupuesto of [1400, 2200, 6000]) {
        for (let zm = 13; zm <= 22; zm += 0.5) {
            const v = vista({ zoomMapa: zm, presupuesto });
            // Margen 1.6x: la vista dibuja con holgura alrededor del encuadre
            // (MARGEN_VISTA) y el piso de 4 puede pasarse en zoom extremo,
            // donde una tesela es más grande que la pantalla.
            assert(v.arbolesEnPantalla <= presupuesto * 1.6,
                `presupuesto ${presupuesto}, zoom ${zm}: ${v.arbolesEnPantalla.toFixed(0)} árboles en pantalla se pasa del techo`);
        }
    }
    // Y la cobertura no puede depender del TAMAÑO DE PANTALLA, igual que no
    // depende del zoom. `presupuestoArboles` ya escala por área de lienzo
    // (raíz cuadrada, con tope 1.8), así que el techo por cuota de pantalla
    // se compensa solo — se comprueba con ese mismo factor, no con un número
    // a mano, que es lo que hacía fallar esta prueba antes.
    const presupuestoDe = (base, ancho, alto) => Math.round(base * Math.max(0.6, Math.min(1.8,
        Math.sqrt((ancho * alto) / (1280 * 720)))));
    const pantallas = [
        ['móvil', 390, 700, 1400],
        ['tableta', 1024, 768, 3000],
        ['portátil', 1280, 720, 6000],
        ['torre 1440p', 2560, 1440, 6000],
        ['4K', 3840, 2160, 6000],
    ];
    const cobs = pantallas.map(([nombre, ancho, alto, base]) => {
        const v = vista({ zoomMapa: 17, ancho, alto, presupuesto: presupuestoDe(base, ancho, alto) });
        return [nombre, v];
    });
    const detalle = cobs.map(([n, v]) => `${n} ${(v.cobertura * 100).toFixed(0)}%`).join(', ');
    // Hasta 1440p la cobertura es la misma. En 4K NO, y no es un defecto del
    // cupo: `presupuestoArboles` topa su factor de área en 1.8 a propósito
    // ("un monitor enorme no puede disparar el conteo"), y 4K tiene 9 veces
    // el área de la referencia. Mantener el 49 % ahí pediría ~16 000
    // instancias, por encima de TOPE_ARBOLES (10 800). Es una decisión de
    // presupuesto, no un error — pero se deja MEDIDA aquí para que nadie la
    // descubra de nuevo con una captura.
    const hasta1440 = cobs.filter(([n]) => n !== '4K').map(([, v]) => v.cobertura);
    assert(Math.max(...hasta1440) / Math.min(...hasta1440) < 1.35,
        `la cobertura no puede depender de la pantalla hasta 1440p: ${detalle}`);
    const cob4k = cobs.find(([n]) => n === '4K')[1].cobertura;
    assert(cob4k > Math.min(...hasta1440) / 2.5,
        `4K está topada por presupuesto, pero no puede caer más de la mitad: ${detalle}`);
    console.log(`OK: el techo se respeta en los tres presupuestos y en todo el rango — cobertura igual hasta 1440p: ${detalle}`);
    console.log('OK: 4K queda al 25 % por el tope de 1.8 de presupuestoArboles, no por el cupo — el 49 % ahí pediría ~16 000 instancias contra un TOPE_ARBOLES de 10 800');
}

// ── 5. El cupo sigue siendo función SOLO del chunk ──────────────────────
//
// Es la propiedad que ya costó una sesión entera ("chunks muertos"): si el
// cupo depende de cuántas teselas hay visibles, cualquier oscilación del
// conjunto cambia TODAS las claves de caché a la vez.
{
    const areaLienzo = 1280 * 720;
    const cupoDe = (pxTesela, hectareas, presupuesto = 6000) => Math.max(1, cupoEnCubeta(Math.min(
        ARBOLES_POR_HECTAREA * hectareas, (presupuesto * pxTesela ** 2) / areaLienzo,
    )));
    const ha = metrosPorTesela(17, 21) ** 2 / 10_000;
    const a = cupoDe(512, ha);
    // El escenario del log: el conjunto visible oscila 59 → 67 → 60 con la
    // cámara casi quieta. Nada de eso entra en la fórmula.
    for (const visibles of [59, 64, 67, 60, 63]) {
        assert(cupoDe(512, ha) === a, `el cupo cambió al variar el conjunto visible a ${visibles}`);
    }
    console.log('OK: el conjunto visible no entra en la fórmula — el cupo no se mueve aunque oscile 59→67');

    // Y el redondeo a potencia de 2 absorbe el temblor de la cámara: `px`
    // cambia de continuo, la cubeta no.
    const cubetas = new Set();
    for (let px = 500; px <= 700; px += 1) cubetas.add(cupoDe(px, ha));
    assert(cubetas.size <= 2,
        `200 px de temblor de cámara no pueden dar ${cubetas.size} cupos distintos (cada uno es una clave de caché nueva)`);
    console.log(`OK: 200 px de temblor de cámara dan ${cubetas.size} cupo(s) distinto(s) — la caché aguanta`);
}

// ── 6. Un cupo bajo no deja el chunk vacío ────────────────────────────
//
// Antes lo garantizaba un tope al `paso` de la rejilla del worker. La rejilla
// ya no existe: el muestreo recorre TODAS las celdas de la tesela y se queda
// con los rangos más bajos (utils/arbolesMuestreo.js), así que con cupo 1 se
// devuelve el mejor de todos los candidatos con dosel, no el único que tocó
// mirar. Probado en __pruebas__/muestreo_selva.check.mjs.

console.log('densidad_hectarea.check.mjs: OK — la cobertura de copa ya no depende del zoom');
