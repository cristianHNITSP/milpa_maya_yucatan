// Predicción de hacia dónde va la cámara, y precarga de lo que viene.
//
// La versión anterior no podía predecir nada, por dos razones que se leen
// directamente en el log del usuario (`vel=quieta`, `precarga=no toca` en
// prácticamente todas las líneas):
//
//   1. La velocidad se medía entre remuestreos, y el remuestreo solo corre en
//      `moveend`: cuando se medía, la cámara ya estaba parada.
//   2. Elegía candidatas de `ordenConHisteresis`, que solo tiene teselas que
//      YA pasaron el frustum. Lo que está delante y fuera de pantalla —lo
//      único que vale la pena precargar— no estaba en la lista.
//
// Ahora la velocidad se muestrea en cada `move`, en coordenadas de mundo, y
// las candidatas son la rejilla 5×5 alrededor del punto previsto, estén o no
// en pantalla. Y la precarga calcula el chunk entero, no solo el dosel.
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

// ── Espejo de utils/arbolesDatos.js ─────────────────────────────────────
function teselasAPrecargar({ mx, my, vx, vy, adelantoMs, z, cuantas, cubiertas }) {
    const n = 2 ** z;
    const quieta = Math.hypot(vx, vy) * adelantoMs < 0.5 / n;
    const px = mx + (quieta ? 0 : vx * adelantoMs);
    const py = my + (quieta ? 0 : vy * adelantoMs);
    const tx = Math.floor(px * n);
    const ty = Math.floor(py * n);
    const candidatas = [];
    for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
            const x = tx + dx; const y = ty + dy;
            if (y < 0 || y >= n) continue;
            if (cubiertas.has(`${x},${y}`)) continue;
            const cx = (x + 0.5) / n - px; const cy = (y + 0.5) / n - py;
            candidatas.push({ x, y, d: cx * cx + cy * cy });
        }
    }
    return candidatas.sort((a, b) => (a.d - b.d) || (a.x - b.x) || (a.y - b.y)).slice(0, cuantas);
}
const SUAVIZADO = 0.35;
const DT_MIN = 40;
const DT_MAX = 1500;
function hacerMedidor() {
    let mov = null;
    return {
        muestra(mx, my, t) {
            if (!mov || t - mov.t > DT_MAX) { mov = { mx, my, t, vx: 0, vy: 0 }; return; }
            const dt = t - mov.t;
            if (dt < DT_MIN) return;
            const cx = (mx - mov.mx) / dt; const cy = (my - mov.my) / dt;
            mov = { mx, my, t, vx: mov.vx + (cx - mov.vx) * SUAVIZADO, vy: mov.vy + (cy - mov.vy) * SUAVIZADO };
        },
        leer(t) { return mov && t - mov.t <= DT_MAX ? [mov.vx, mov.vy] : [0, 0]; },
    };
}

const z = 17;
const n = 2 ** z;
const TX = 32847; const TY = 57662;
const centro = { mx: (TX + 0.5) / n, my: (TY + 0.5) / n };
// Lo visible: la tesela central y sus 8 vecinas.
const visibles = new Set();
for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) visibles.add(`${TX + dx},${TY + dy}`);

// ── 1. La velocidad se mide DURANTE el gesto ───────────────────────────
{
    const med = hacerMedidor();
    // Paneo hacia el este: una tesela z17 (≈285 m) cada segundo, muestras
    // cada 16 ms como los eventos `move`.
    const vReal = 1 / n / 1000;   // unidades de Mercator por ms
    for (let t = 0; t <= 1200; t += 16) med.muestra(centro.mx + vReal * t, centro.my, t);
    const [vx, vy] = med.leer(1200);
    assert(Math.abs(vx - vReal) / vReal < 0.05, `la velocidad medida durante el gesto debe acercarse a la real (${vx} vs ${vReal})`);
    assert(Math.abs(vy) < vReal * 0.01, 'sin movimiento en Y no puede aparecer velocidad en Y');
    console.log(`OK: paneando al este, la velocidad medida durante el gesto es el ${((vx / vReal) * 100).toFixed(1)} % de la real — antes se medía en el moveend, con la cámara ya parada, y salía cero`);

    // Y a los 200 ms del moveend (cuando corre el remuestreo) sigue vigente.
    assert(med.leer(1400)[0] > 0, 'la dirección debe seguir disponible cuando el remuestreo de moveend la consulta');
    // Pero tras un rato quieto, se olvida.
    assert(med.leer(1200 + DT_MAX + 1)[0] === 0, 'tras DT_MAX sin muestras la velocidad debe olvidarse');
    console.log('OK: la dirección sigue disponible 200 ms después de soltar (el remuestreo de moveend la usa) y se olvida tras 1.5 s quieto');
}

// ── 2. Precarga ADELANTE, incluidas teselas fuera de pantalla ──────────
{
    const vx = 1 / n / 1000;   // una tesela por segundo al este
    const elegidas = teselasAPrecargar({ ...centro, vx, vy: 0, adelantoMs: 1100, z, cuantas: 8, cubiertas: visibles });
    assert(elegidas.length === 8, `deben salir 8 candidatas (salieron ${elegidas.length})`);
    const alEste = elegidas.filter((t) => t.x > TX).length;
    assert(alEste >= 6, `paneando al este, casi toda la precarga debe caer al este (cayeron ${alEste} de 8)`);
    const fueraDePantalla = elegidas.filter((t) => !visibles.has(`${t.x},${t.y}`)).length;
    assert(fueraDePantalla === 8, 'todas deben ser teselas que NO están en pantalla — es lo que la versión anterior no podía elegir');
    console.log(`OK: paneando al este, ${alEste} de 8 precargas caen al este y las 8 están FUERA de pantalla — la versión anterior solo elegía entre teselas ya visibles`);

    // Y ninguna al oeste lejano (lo que se deja atrás).
    const atras = elegidas.filter((t) => t.x < TX - 1).length;
    assert(atras === 0, `no se puede precargar terreno que se deja atrás (salieron ${atras})`);
    console.log('OK: cero precargas en el terreno que se deja atrás');
}

// ── 3. Quieta: el anillo alrededor de lo visible ───────────────────────
{
    const elegidas = teselasAPrecargar({ ...centro, vx: 0, vy: 0, adelantoMs: 1100, z, cuantas: 8, cubiertas: visibles });
    for (const t of elegidas) {
        assert(Math.abs(t.x - TX) === 2 || Math.abs(t.y - TY) === 2,
            `con la cámara quieta la precarga debe ser el anillo inmediato fuera de lo visible (${t.x - TX},${t.y - TY})`);
    }
    const lados = new Set(elegidas.map((t) => `${Math.sign(t.x - TX)},${Math.sign(t.y - TY)}`));
    assert(lados.size >= 4, 'con la cámara quieta la precarga debe repartirse alrededor, no hacia un lado');
    console.log(`OK: con la cámara quieta, las 8 precargas son el anillo inmediato fuera de lo visible, repartidas en ${lados.size} direcciones`);
}

// ── 4. Lo ya conocido no se precarga ───────────────────────────────────
{
    const conocidas = new Set(visibles);
    for (let dx = 2; dx <= 3; dx++) for (let dy = -2; dy <= 2; dy++) conocidas.add(`${TX + dx},${TY + dy}`);
    const elegidas = teselasAPrecargar({ ...centro, vx: 1 / n / 1000, vy: 0, adelantoMs: 1100, z, cuantas: 8, cubiertas: conocidas });
    assert(elegidas.every((t) => !conocidas.has(`${t.x},${t.y}`)), 'ninguna tesela ya conocida puede volver a precargarse');
    console.log(`OK: con el terreno del este ya calculado, la precarga no lo repite (${elegidas.length} teselas nuevas, ninguna conocida)`);
}

// ── 5. El temblor no mueve la precarga ─────────────────────────────────
{
    const med = hacerMedidor();
    const sitios = new Set();
    for (let t = 0; t < 2000; t += 16) {
        // ±2 m de temblor de mano alrededor del centro
        const jit = ((t / 16) % 2 === 0 ? 1 : -1) * (2 / 285) / n;
        med.muestra(centro.mx + jit, centro.my, t);
        const [vx, vy] = med.leer(t);
        sitios.add(teselasAPrecargar({ ...centro, vx, vy, adelantoMs: 1100, z, cuantas: 8, cubiertas: visibles })
            .map((q) => `${q.x},${q.y}`).join('|'));
    }
    assert(sitios.size === 1, `el temblor de mano no puede mover la precarga (la movió a ${sitios.size} sitios)`);
    console.log('OK: 2 s de temblor de ±2 m → la precarga no se mueve de sitio ni una vez');
}

console.log('precarga_dirigida.check.mjs: OK — la velocidad se mide durante el gesto y se precarga lo que viene, esté o no en pantalla');
