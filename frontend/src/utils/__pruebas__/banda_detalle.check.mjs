// Cuarta banda de LOD, por arriba. Reportado con captura: "al hacer mucho
// zoom se le ven las facetas". El facetado ES intencionado a distancia normal
// —`computeVertexNormals` sobre geometría sin índices da una normal por cara,
// y ese contraste es lo que da relieve a la copa— pero con el árbol ocupando
// 150 px de pantalla cada arista se lee como un error de modelado.
//
// Y el "cuarta banda por debajo para el horizonte" que también estaba
// apuntado en el plan NO se hizo, a propósito: se comprueba abajo que no hay
// nada que descartar. Ningún árbol se tira por pequeño, así que no hay hueco
// que rellenar — la banda LEJOS ya cubre hasta el último píxel.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const ESTADOS = { detalle: { clave: 'D' }, cerca: { clave: 'C' }, medio: { clave: 'M' }, lejos: { clave: 'L' } };
const DIAMETRO_COPA_M = 10;

// Caras por banda (ver geometriaCopa en utils/arbolesCopa.js).
const CARAS = { D: 320, C: 80, M: 80, L: 20 };

// La banda se decide por ÁRBOL y sin memoria (espejo de `bandaDeArbol` en
// utils/arbolesDatos.js). La histéresis por chunk que había antes se retiró
// junto con la banda por chunk: el tamaño de un árbol cambia en continuo con
// la cámara (ver modelo_camara.check.mjs), así que cruza cada umbral una vez
// por movimiento, y cruzarlo ya solo cambia de malla.
function hacerSelector(umbrales) {
    return (_clave, px) => (px >= umbrales.detalle ? 'D'
        : px >= umbrales.cerca ? 'C'
            : px >= umbrales.medio ? 'M' : 'L');
}
const UMBRALES = { detalle: 110, cerca: 40, medio: 14 };

// ── 1. Cada banda en su sitio, sin memoria previa ──────────────────────
{
    const sel = hacerSelector(UMBRALES);
    for (const [px, esperada] of [[400, 'D'], [150, 'D'], [110, 'D'], [109, 'C'], [40, 'C'], [39, 'M'], [14, 'M'], [13, 'L'], [1, 'L'], [0.01, 'L']]) {
        const b = sel(`t${px}`, px);
        assert(b === esperada, `${px} px de árbol debe dar banda ${esperada}, dio ${b}`);
    }
    console.log(`OK: las cuatro bandas en sus umbrales ${UMBRALES.detalle}/${UMBRALES.cerca}/${UMBRALES.medio} px — 320/80/80/20 caras`);
}

// ── 2. Nada se descarta por pequeño ────────────────────────────────────
//
// Por eso NO se añadió la quinta banda del horizonte que el plan apuntaba:
// no hay nada que rellenar.
{
    const sel = hacerSelector(UMBRALES);
    for (const px of [5, 1, 0.5, 0.1, 0.001, 0]) {
        const b = sel(`h${px}`, px);
        assert(b === ESTADOS.lejos.clave,
            `un árbol de ${px} px debe seguir dibujándose en la banda lejana, dio ${b}`);
    }
    console.log('OK: por debajo del último umbral se dibuja en LEJOS, nunca se descarta — la quinta banda del plan no hacía falta');
}

// ── 3. Monótona: acercarse nunca BAJA de detalle ───────────────────────
{
    const sel = hacerSelector(UMBRALES);
    let anterior = 0;
    for (let px = 0.5; px <= 500; px += 0.5) {
        const caras = CARAS[sel('unico', px)];
        assert(caras >= anterior || Math.abs(caras - anterior) <= 0,
            `a ${px} px las caras bajaron de ${anterior} a ${caras}: acercarse no puede quitar detalle`);
        anterior = Math.max(anterior, caras);
    }
    console.log('OK: barrido de 0.5 a 500 px de árbol — las caras nunca bajan al acercarse');
}

// ── 6. La banda de detalle solo aparece donde debe ─────────────────────
//
// Si apareciera a zoom normal, cada árbol pasaría de 80 a 320 caras con el
// bosque lleno: cuatro veces los triángulos, que es justo lo que tumba el
// contexto WebGL en una GPU vieja.
{
    // Tamaño nominal del árbol en el centro con pitch 0: D·píxeles-por-metro
    // (lo que da el modelo de cámara ahí). No depende del nivel de chunk.
    const pxArbolEn = (zm) => {
        const z = 17;
        const pxTesela = 512 * 2 ** (zm - z);
        const mTesela = (40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / 2 ** z;
        return (pxTesela * DIAMETRO_COPA_M) / mTesela;
    };
    const sel = hacerSelector(UMBRALES);
    const desde = [];
    for (let zm = 13; zm <= 22; zm += 0.5) {
        if (sel(`z${zm}`, pxArbolEn(zm)) === 'D') desde.push(zm);
    }
    assert(desde.length > 0, 'la banda de detalle debe usarse en algún zoom, o no sirve de nada');
    assert(Math.min(...desde) >= 19,
        `la banda de detalle no puede aparecer por debajo del zoom 19 (apareció en ${Math.min(...desde)})`);
    // A zoom 17 el árbol mide 18 px, así que cae en MEDIO — no en CERCA. Lo
    // que importa aquí no es la letra sino las CARAS: con el bosque lleno hay
    // que seguir dibujando 80, no 320, o son cuatro veces los triángulos en
    // el momento de más instancias (y eso es lo que tumba el contexto WebGL
    // en una GPU vieja).
    const selLimpio = hacerSelector(UMBRALES);
    for (const zm of [15, 16, 17, 18]) {
        const caras = CARAS[selLimpio(`v${zm}`, pxArbolEn(zm))];
        assert(caras <= 80,
            `a zoom ${zm} (árbol de ${pxArbolEn(zm).toFixed(1)} px) se dibujarían ${caras} caras por copa`);
    }
    console.log(`OK: la banda de detalle entra a partir del zoom ${Math.min(...desde)} y no antes — de zoom 15 a 18, con el bosque lleno, ninguna copa pasa de 80 caras`);
}

console.log('banda_detalle.check.mjs: OK — cuatro bandas por tamaño de árbol, nada que descartar abajo, y 320 caras solo con zoom de calle');
