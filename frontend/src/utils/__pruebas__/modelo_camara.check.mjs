// El tamaño en pantalla sale de la CÁMARA, no de proyectar esquinas.
//
// Tres medidas se probaron antes, y las tres fallaron con números del log:
//
//   · Un lado proyectado, topado        → sobreestimaba el escorzo 1.1-8.2x.
//   · Área del cuadrilátero proyectado  → `px=4318..4318` ↔ `px=565..1412`
//     con la cámara quieta: una esquina no finita tiraba el área a 0 y todas
//     las teselas saltaban al tope. `nacen 6958, mueren 6880` sin moverse.
//   · Homografía por árbol              → `pxArbol=..356465273.9`, mil
//     árboles en la banda de 320 caras, 10 fps.
//
// Y las dos últimas medían además la cosa equivocada: la HUELLA en el suelo,
// que se escorza. Un árbol es un objeto 3D.
//
// Aquí se construye una cámara de perspectiva de verdad (posición, pitch,
// bearing, focal) y se comprueba el modelo analítico contra la proyección.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── Cámara de referencia (metros, suelo en z=0) ────────────────────────
function camaraRef({ pitchDeg, bearingDeg = 0, altura = 400, f = 1000 }) {
    const p = (pitchDeg * Math.PI) / 180;
    const b = (bearingDeg * Math.PI) / 180;
    // Mirada: hacia adelante sobre el suelo (norte = +Y aquí) inclinada p
    // desde la vertical hacia abajo.
    const fwd = [Math.sin(b) * Math.sin(p), Math.cos(b) * Math.sin(p), -Math.cos(p)];
    const right = [Math.cos(b), -Math.sin(b), 0];
    const up = [
        right[1] * fwd[2] - right[2] * fwd[1],
        right[2] * fwd[0] - right[0] * fwd[2],
        right[0] * fwd[1] - right[1] * fwd[0],
    ];
    const pos = [0, 0, altura];
    return {
        pos, fwd, right, up, f,
        proyectar(P) {
            const v = [P[0] - pos[0], P[1] - pos[1], P[2] - pos[2]];
            const zc = v[0] * fwd[0] + v[1] * fwd[1] + v[2] * fwd[2];
            if (zc <= 1e-6) return null;
            return [
                (f * (v[0] * right[0] + v[1] * right[1] + v[2] * right[2])) / zc,
                (f * (v[0] * up[0] + v[1] * up[1] + v[2] * up[2])) / zc,
            ];
        },
    };
}
// Espejo de `tamanoArbolEnPantalla`: f·D/d.
const modelo = (cam, P, D) => (cam.f * D) / Math.hypot(P[0] - cam.pos[0], P[1] - cam.pos[1], P[2] - cam.pos[2]);
// Tamaño REAL de una copa en pantalla, por PROYECCIÓN: se proyectan dos
// puntos opuestos del contorno, perpendiculares al rayo, y se mide la
// distancia en píxeles. No usa la fórmula que se está comprobando.
function realProyectado(cam, C, D) {
    const ray = [C[0] - cam.pos[0], C[1] - cam.pos[1], C[2] - cam.pos[2]];
    // Dirección perpendicular al rayo y horizontal (el ancho de la copa).
    let perp = [ray[1], -ray[0], 0];
    const np = Math.hypot(...perp);
    if (np < 1e-9) perp = [1, 0, 0]; else perp = perp.map((v) => v / np);
    const a = cam.proyectar([C[0] + perp[0] * D / 2, C[1] + perp[1] * D / 2, C[2]]);
    const b = cam.proyectar([C[0] - perp[0] * D / 2, C[1] - perp[1] * D / 2, C[2]]);
    if (!a || !b) return null;
    return { px: Math.hypot(a[0] - b[0], a[1] - b[1]), fueraDeEje: Math.hypot(...cam.proyectar(C)) / cam.f };
}

// ── 1. El modelo coincide con la proyección real ───────────────────────
//
// En el eje óptico coincide exacto. Fuera del eje, la proyección plana
// DILATA los objetos hacia los bordes (hasta 1/cos θ): con la focal de
// MapLibre (fov 36.87°, θ ≤ ~22° en la esquina) eso es un 8 % como mucho. Para
// elegir una malla es irrelevante, y es la medida estándar de LOD — pero se
// deja medido, no supuesto.
{
    let peorCentro = 0; let peorBorde = 0;
    for (const pitchDeg of [0, 30, 45, 60, 75]) {
        const cam = camaraRef({ pitchDeg, f: 1411 });
        for (const [x, y] of [[0, 50], [0, 400], [120, 900], [-300, 2500], [50, 8000], [0, 230]]) {
            const C = [x, y, 5];
            const r = realProyectado(cam, C, 10);
            if (!r) continue;
            const m = modelo(cam, C, 10);
            const err = Math.abs(m - r.px) / r.px;
            if (r.fueraDeEje < 0.05) peorCentro = Math.max(peorCentro, err);
            else if (r.fueraDeEje < 0.42) peorBorde = Math.max(peorBorde, err);
        }
    }
    assert(peorCentro < 0.005, `cerca del eje óptico f·D/d debe clavar la proyección (error ${(peorCentro * 100).toFixed(2)} %)`);
    assert(peorBorde < 0.12, `dentro del campo de visión, la dilatación de borde no puede pasar del 12 % (dio ${(peorBorde * 100).toFixed(1)} %)`);
    console.log(`OK: contra la proyección real — cerca del eje error ${(peorCentro * 100).toFixed(3)} %, hacia los bordes de la pantalla ${(peorBorde * 100).toFixed(1)} % (la dilatación propia de la perspectiva plana, irrelevante para elegir malla)`);
}

// ── 2. La huella en el suelo NO es el tamaño del árbol ─────────────────
//
// Es lo que medían el área proyectada y la homografía. Con la cámara rasante
// la huella se aplasta y el árbol no. Focal de la pantalla del usuario
// (941 px de alto, fov 36.87°) y cámara baja.
{
    const f = 0.5 / Math.tan((36.87 / 2) * Math.PI / 180) * 941;
    const cam = camaraRef({ pitchDeg: 80, altura: 150, f });
    const C = [0, 700, 5];
    const arbol = modelo(cam, C, 10);
    const d = Math.hypot(C[0], C[1], C[2] - cam.pos[2]);
    const huella = arbol * Math.sqrt(cam.pos[2] / d);   // f·D/d · √(h/d)
    const banda = (px) => (px >= 110 ? 'D' : px >= 40 ? 'C' : px >= 14 ? 'M' : 'L');
    assert(arbol > huella * 1.8, `con la cámara rasante la huella debe aplastarse mucho frente al árbol (${arbol.toFixed(1)} vs ${huella.toFixed(1)})`);
    assert(banda(arbol) !== banda(huella),
        `y eso debe cambiar de banda: árbol ${banda(arbol)} (${arbol.toFixed(1)} px), huella ${banda(huella)} (${huella.toFixed(1)} px)`);
    console.log(`OK: cámara rasante (pitch 80, 150 m) — un árbol a 700 m mide ${arbol.toFixed(1)} px (banda ${banda(arbol)}) y su huella ${huella.toFixed(1)} px (banda ${banda(huella)}): medir la huella lo mandaba a una malla peor, "lo que está cerca se renderiza como si estuviera lejos"`);
}

// ── 3. Comprobación nominal: centro de pantalla, pitch 0 ───────────────
//
// Ahí d = h = f/ppm y el árbol debe medir exactamente D·ppm, el tamaño que
// da la escala del mapa.
{
    for (const zoom of [15, 17, 19, 21]) {
        const worldPx = 512 * 2 ** zoom;
        const mPorPx = (40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / worldPx;
        const ppm = 1 / mPorPx;
        const alturaM = 700 / ppm;                         // f=700 px
        const cam = camaraRef({ pitchDeg: 0, altura: alturaM, f: 700 });
        const px = modelo(cam, [0, 0, 0], 10);
        assert(Math.abs(px - 10 * ppm) / (10 * ppm) < 1e-9,
            `zoom ${zoom}: en el centro con pitch 0 debe medir D·ppm = ${(10 * ppm).toFixed(2)} y mide ${px.toFixed(2)}`);
    }
    console.log('OK: en el centro con pitch 0 el modelo da exactamente D·píxeles-por-metro del mapa, en zoom 15, 17, 19 y 21');
}

// ── 4. Estable: girar y desplazarse cambian la medida en CONTINUO ──────
//
// El baile `px=4318 ↔ 565` salía de proyectar esquinas pegadas al plano de
// la cámara. El modelo analítico depende SOLO de la posición de la cámara.
{
    // 4a. Girar en MapLibre NO es pivotar: la cámara ORBITA alrededor del
    // centro del mapa, a radio f·sin(pitch) sobre el suelo. Así que girar sí
    // mueve la cámara y sí cambia distancias — lo que el modelo garantiza es
    // que ese cambio es CONTINUO y proporcional al giro. Un grado de rumbo
    // no puede producir un salto.
    const orbitar = (bearingDeg, pitchDeg = 60, distCentro = 800) => {
        const bR = (bearingDeg * Math.PI) / 180;
        const pR = (pitchDeg * Math.PI) / 180;
        // Centro del mapa fijo en (0, 1000, 0); la cámara detrás de él.
        const cx = 0; const cy = 1000;
        return {
            f: 1411,
            pos: [
                cx - Math.sin(bR) * distCentro * Math.sin(pR),
                cy - Math.cos(bR) * distCentro * Math.sin(pR),
                distCentro * Math.cos(pR),
            ],
        };
    };
    const banda = (px) => (px >= 110 ? 'D' : px >= 40 ? 'C' : px >= 14 ? 'M' : 'L');
    let peorUnGrado = 0; let cambiosUnGrado = 0; let total = 0;
    const a = orbitar(10); const b = orbitar(11);
    for (let y = 200; y < 3000; y += 23) {
        for (const x of [-900, -300, 0, 300, 900]) {
            const va = modelo(a, [x, y, 0], 10);
            const vb = modelo(b, [x, y, 0], 10);
            peorUnGrado = Math.max(peorUnGrado, Math.abs(va - vb) / va);
            if (banda(va) !== banda(vb)) cambiosUnGrado++;
            total++;
        }
    }
    assert(peorUnGrado < 0.03, `un grado de rumbo no puede mover el tamaño de un árbol más del 3 % (movió ${(peorUnGrado * 100).toFixed(2)} %)`);
    assert(cambiosUnGrado / total < 0.02,
        `un grado de rumbo no puede cambiar de banda más del 2 % de los árboles (cambió ${cambiosUnGrado} de ${total})`);
    console.log(`OK: girar 1° en MapLibre (la cámara orbita) mueve el tamaño de un árbol como mucho un ${(peorUnGrado * 100).toFixed(2)} % y cambia de banda ${cambiosUnGrado} de ${total} — y cambiar de banda ya solo cambia de malla, no mata ni hace nacer`);

    // 4b. Desplazarse medio metro: cambio continuo y diminuto, sin saltos ni
    // valores no finitos en ningún punto, incluso pegado a la cámara.
    const c = camaraRef({ pitchDeg: 60 });
    const d = { ...c, pos: [c.pos[0] + 0.5, c.pos[1] + 0.5, c.pos[2]] };
    let peor = 0;
    for (let y = -200; y < 3000; y += 37) {
        for (const x of [-800, -100, 0, 250, 900]) {
            const va = modelo(c, [x, y, 0], 10);
            const vb = modelo(d, [x, y, 0], 10);
            assert(Number.isFinite(va) && Number.isFinite(vb), 'el modelo nunca puede dar un valor no finito');
            peor = Math.max(peor, Math.abs(va - vb) / va);
        }
    }
    assert(peor < 0.005, `medio metro de desplazamiento no puede mover la medida más del 0.5 % (movió ${(peor * 100).toFixed(3)} %)`);
    console.log(`OK: medio metro de desplazamiento mueve la medida como mucho un ${(peor * 100).toFixed(3)} %, sin un solo valor no finito — ni siquiera en árboles detrás o bajo la cámara`);
}

// ── 5. Tesela detrás de la cámara fuera, tesela bajo la cámara dentro ───
{
    // Espejo del frustum: adelante = (sin b, −cos b) en Mercator (y hacia el
    // sur). Aquí, en el marco de la cámara de referencia, (sin b, cos b).
    const b = 0;
    const adelante = [Math.sin(b), Math.cos(b)];
    const L = 285;
    const detras = (cx, cy) => cx * adelante[0] + cy * adelante[1] < -L * 0.75;
    const pegada = (cx, cy) => Math.abs(cx) < L && Math.abs(cy) < L;
    assert(detras(0, -1200), 'una tesela 1.2 km detrás de la cámara debe descartarse');
    assert(!detras(0, -100), 'la tesela con el centro 100 m detrás pero una esquina delante NO puede descartarse');
    assert(pegada(0, -100) && pegada(40, 60), 'la tesela bajo la cámara debe entrar siempre');
    assert(!pegada(0, 900), 'una tesela lejana no es "pegada"');
    console.log('OK: tesela entera detrás de la cámara → descartada; la que tiene el pie de la cámara → entra siempre, aunque sus esquinas no se puedan proyectar');
}

console.log('modelo_camara.check.mjs: OK — tamaño de árbol = f·D/d, exacto, estable, y sin proyectar esquinas');
