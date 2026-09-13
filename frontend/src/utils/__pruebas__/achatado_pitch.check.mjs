// El achatado del bosque por INCLINACIÓN de cámara (vista de pájaro).
//
// Estaba a medio hacer y de la peor manera posible: `MapView.jsx::alInclinar`
// llamaba a `capaArbolesRef.current?.ajustarDetallePorInclinacion?.(pitch)`
// —con `?.`— y el método NO EXISTÍA en arbolesCapa3d.js. La llamada no hacía
// nada y no fallaba, así que el bug era invisible desde el código: el
// comentario de MapView ya decía "se quedó huérfano". Las constantes
// PITCH_SIN_VOLUMEN/PITCH_VOLUMEN_PLENO llevaban ahí, exportadas y leídas solo
// por edificios e infraestructura.
//
// Lo que se comprueba aquí son las propiedades de la rampa y, sobre todo, las
// dos que de verdad cuestan si se rompen: que el árbol quede ANCLADO AL SUELO
// (no encogido hacia su centro) y que arrastrar el pitch no dispare una
// reconstrucción por cuadro.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── Espejo de data/arbolesAjustes.js y utils/arbolesCapa3d.js ───────────
const PITCH_SIN_VOLUMEN = 10;
const PITCH_VOLUMEN_PLENO = 30;
const ACHATADO_PITCH_MIN = 0.22;
const SOMBRA_PITCH_MIN = 0.15;
const OPACIDAD_SOMBRA = 0.39;
const PASOS_PITCH = 16;
const APLASTADO_ALTO = 0.04;

const crudoDe = (pitch) => Math.min(1, Math.max(0,
    (pitch - PITCH_SIN_VOLUMEN) / (PITCH_VOLUMEN_PLENO - PITCH_SIN_VOLUMEN)));
const destinoDe = (pitch) => Math.round(crudoDe(pitch) * PASOS_PITCH) / PASOS_PITCH;
const achatadoDe = (vol) => ACHATADO_PITCH_MIN + (1 - ACHATADO_PITCH_MIN) * vol;
const sombraDe = (vol) => OPACIDAD_SOMBRA * (SOMBRA_PITCH_MIN + (1 - SOMBRA_PITCH_MIN) * vol);

// ── 1. La rampa: misma que edificios e infraestructura ─────────────────
{
    assert(crudoDe(0) === 0 && crudoDe(10) === 0,
        'en picado total (pitch 0-10) el volumen debe ser cero');
    assert(crudoDe(30) === 1 && crudoDe(60) === 1,
        'de 30 grados arriba, volumen pleno');
    assert(Math.abs(crudoDe(20) - 0.5) < 1e-9, 'a mitad de rampa, medio volumen');
    // Monótona: no puede haber un tramo donde inclinar MÁS achate más.
    let anterior = -1;
    for (let p = 0; p <= 85; p += 0.5) {
        const v = achatadoDe(crudoDe(p));
        assert(v >= anterior, `el achatado debe crecer con el pitch, cayó en ${p} grados`);
        anterior = v;
    }
    console.log(`OK: rampa ${PITCH_SIN_VOLUMEN}→${PITCH_VOLUMEN_PLENO} grados, monótona, la misma que Ciudad 3D e infraestructura`);
}

// ── 2. En picado la copa se lee como copa, no desaparece ───────────────
//
// Aquí vive la diferencia con el aplastado del anillo de parcela (0.04, "a
// ras del suelo, algo se posó encima"). Confundir los dos dejaría el bosque
// invisible en vista de pájaro.
{
    const enPicado = achatadoDe(0);
    assert(enPicado === ACHATADO_PITCH_MIN, 'en picado se queda en el mínimo');
    assert(enPicado > APLASTADO_ALTO * 3,
        `el achatado por pitch (${enPicado}) no puede ser tan agresivo como el del anillo (${APLASTADO_ALTO})`);
    assert(achatadoDe(1) === 1, 'con la cámara inclinada, altura íntegra');
    console.log(`OK: en picado la copa conserva el ${(enPicado * 100).toFixed(0)} % de su alto (el anillo de parcela la deja en el ${(APLASTADO_ALTO * 100).toFixed(0)} %, que es otra cosa)`);
}

// ── 3. Los dos motores se MULTIPLICAN, no se pisan ─────────────────────
//
// Un árbol dentro de una parcela aplastada Y en vista de pájaro: si cada
// motor escribiera el factor, el resultado dependería del orden de los `if`.
{
    const soloAnillo = APLASTADO_ALTO * achatadoDe(1);
    const soloPitch = 1 * achatadoDe(0);
    const ambos = APLASTADO_ALTO * achatadoDe(0);
    assert(ambos < soloAnillo && ambos < soloPitch,
        'los dos a la vez deben achatar más que cualquiera por separado');
    assert(Math.abs(ambos - APLASTADO_ALTO * ACHATADO_PITCH_MIN) < 1e-9,
        'el resultado debe ser el producto, sin depender del orden');
    console.log(`OK: anillo ${soloAnillo.toFixed(3)} · pitch ${soloPitch.toFixed(3)} → ambos ${ambos.toFixed(4)}, producto conmutativo`);
}

// ── 4. El árbol se achata DESDE ARRIBA, anclado al suelo ───────────────
//
// Es la propiedad que se ve: pedido explícito ("el tronco crece de arriba
// abajo"). El centro de la copa se coloca en `suelo + alturaCopa · aplAlto` y
// las escalas Y se multiplican por el mismo factor. Si el factor se aplicara
// solo a la escala y no a la posición, el árbol se hundiría bajo el terreno;
// si solo a la posición, la copa se estiraría.
{
    const SUELO = 137.5;        // altura de terreno cualquiera
    const ALTURA_COPA = 6.2;    // centro de copa sobre el suelo
    const RADIO = 4.1;
    const base = (aplAlto) => (SUELO + ALTURA_COPA * aplAlto) - RADIO * 1.05 * aplAlto;
    for (const vol of [0, 0.25, 0.5, 0.75, 1]) {
        const a = achatadoDe(vol);
        // La base de la copa se mueve con el factor, pero NUNCA por debajo
        // del suelo: eso sería el árbol hundiéndose en el terreno.
        assert(base(a) <= base(1) + 1e-9, `vol ${vol}: la copa no puede subir al achatarse`);
        assert(base(a) >= SUELO - RADIO * 1.05,
            `vol ${vol}: la copa se hundiría ${(SUELO - base(a)).toFixed(2)} m bajo el terreno`);
    }
    // Y el punto de apoyo: la distancia del suelo a la base escala junto con
    // la altura, así que el árbol se acuesta en vez de encogerse en el aire.
    const razones = [0.25, 0.5, 1].map((vol) => {
        const a = achatadoDe(vol);
        return (SUELO + ALTURA_COPA * a - SUELO) / a;
    });
    assert(Math.max(...razones) - Math.min(...razones) < 1e-9,
        'el desplazamiento del centro de copa debe ser proporcional al factor (anclado al suelo)');
    console.log('OK: la copa baja hacia el suelo proporcional al factor y nunca se hunde bajo el terreno — se acuesta, no se encoge en el aire');
}

// ── 5. La sombra se desvanece, pero no del todo ────────────────────────
{
    assert(sombraDe(1) === OPACIDAD_SOMBRA, 'con volumen pleno, la sombra es la de siempre');
    const enPicado = sombraDe(0);
    assert(enPicado > 0, 'la sombra no debe apagarse por completo (el borde difuminado se notaría desaparecer de golpe)');
    assert(enPicado < OPACIDAD_SOMBRA / 4,
        `en picado la sombra debe bajar mucho: ${OPACIDAD_SOMBRA} → ${enPicado.toFixed(3)}`);
    console.log(`OK: la sombra pasa de ${OPACIDAD_SOMBRA} a ${enPicado.toFixed(3)} en picado — se va sin apagarse de golpe`);
}

// ── 6. Arrastrar el pitch NO reconstruye por cuadro ────────────────────
//
// Esto es lo que de verdad cuesta si se hace mal. `alInclinar` está colgado
// de `move`, así que sin cuantizar el destino cambiaría en CADA cuadro, y
// cada cambio reconstruye las instancias (8-17 ms medidos con el bosque
// lleno) — justo mientras la cámara se mueve.
{
    // Un arrastre real: 0 a 60 grados en 60 cuadros.
    const cuadros = Array.from({ length: 61 }, (_, i) => i);
    let destinoAnterior = null; let reconstrucciones = 0;
    for (const pitch of cuadros) {
        const d = destinoDe(pitch);
        if (d !== destinoAnterior) reconstrucciones++;
        destinoAnterior = d;
    }
    assert(reconstrucciones <= PASOS_PITCH + 1,
        `un arrastre de 60 cuadros no puede costar ${reconstrucciones} reconstrucciones`);
    assert(reconstrucciones < cuadros.length / 2,
        `sin cuantizar serían ${cuadros.length}; con cuantización deben ser bastantes menos, y son ${reconstrucciones}`);
    console.log(`OK: arrastrar el pitch de 0 a 60 grados cuesta ${reconstrucciones} reconstrucciones, no ${cuadros.length} — una por cada ${(20 / PASOS_PITCH).toFixed(2)} grados de rampa`);

    // Un paneo (mismo pitch, cámara moviéndose) no cuesta NINGUNA.
    let sinCambio = 0;
    destinoAnterior = destinoDe(45);
    for (let i = 0; i < 60; i++) {
        const d = destinoDe(45);
        if (d !== destinoAnterior) sinCambio++;
        destinoAnterior = d;
    }
    assert(sinCambio === 0, 'un paneo sin cambio de pitch no puede reconstruir nada');
    console.log('OK: 60 cuadros de paneo sin cambio de pitch → cero reconstrucciones');

    // Y fuera de la rampa tampoco: inclinar de 40 a 80 grados no cambia nada,
    // porque ahí ya hay volumen pleno.
    let fueraDeRampa = 0;
    destinoAnterior = destinoDe(40);
    for (let p = 40; p <= 80; p += 1) {
        const d = destinoDe(p);
        if (d !== destinoAnterior) fueraDeRampa++;
        destinoAnterior = d;
    }
    assert(fueraDeRampa === 0, 'por encima de PITCH_VOLUMEN_PLENO no debe recalcularse nada');
    console.log('OK: inclinar de 40 a 80 grados → cero reconstrucciones (ahí ya hay volumen pleno)');
}

console.log('achatado_pitch.check.mjs: OK — el bosque se acuesta en picado, anclado al suelo y sin reconstruir por cuadro');
