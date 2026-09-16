// Que una ráfaga de preguntas iguales sea UNA sola petición.
//
// Medido en los registros del backend antes de esto:
// `/api/calculos/proyectos/sin-ver` ocho veces en el mismo segundo (una por
// cada copia viva del hook: AppHeader de cada pestaña visitada, MainTabs y
// el panel de avisos), 452 en doce horas.
import { strict as assert } from 'node:assert';
import { compartida, vaciarLecturasCompartidas, _vaciarCompartidas, FRESCO_MS } from '../peticionCompartida.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 1. Ocho a la vez → una sola petición, y todos reciben lo mismo ──────
{
    _vaciarCompartidas();
    let veces = 0;
    const pedir = () => compartida('sin-ver', async () => { veces++; await esperar(20); return { sin_ver: 3 }; });
    const todos = await Promise.all(Array.from({ length: 8 }, pedir));
    assert.equal(veces, 1, `ocho preguntas a la vez tienen que ser UNA petición, fueron ${veces}`);
    assert(todos.every((r) => r.sin_ver === 3), 'y todos reciben la misma respuesta');
}

// ── 2. En cascada (el hub manda ocho avisos seguidos) → se reusa ────────
{
    _vaciarCompartidas();
    let veces = 0;
    const pedir = () => compartida('sin-ver', async () => { veces++; return { n: veces }; });
    await pedir();
    await pedir();
    await pedir();
    assert.equal(veces, 1, `tres seguidas dentro de la ventana de frescura son una, fueron ${veces}`);
}

// ── 3. Pasada la ventana, se vuelve a preguntar de verdad ──────────────
{
    _vaciarCompartidas();
    let veces = 0;
    const pedir = () => compartida('x', async () => { veces++; return veces; });
    await pedir();
    await esperar(FRESCO_MS + 60);
    await pedir();
    assert.equal(veces, 2, 'pasada la frescura sí se vuelve a pedir');
}

// ── 4. Tras escribir, el dato viejo no vale ────────────────────────────
//
// Lo hace `apiFetch` solo en cualquier POST/PATCH/DELETE: una orden puede
// cambiar lo que respondería cualquier lectura, así que guardar y releer
// tiene que traer lo nuevo.
{
    _vaciarCompartidas();
    let veces = 0;
    const pedir = () => compartida('y', async () => { veces++; return veces; });
    await pedir();
    vaciarLecturasCompartidas();       // ← lo que hace una escritura
    assert.equal(await pedir(), 2, 'tras una escritura se pide de nuevo, no se sirve lo de antes');
}

// ── 5. Un fallo NO se guarda ───────────────────────────────────────────
{
    _vaciarCompartidas();
    let veces = 0;
    const pedir = () => compartida('z', async () => { veces++; if (veces === 1) throw new Error('500'); return 'bien'; });
    await assert.rejects(pedir, /500/, 'el error llega a quien preguntó');
    assert.equal(await pedir(), 'bien', 'y el siguiente vuelve a intentarlo de verdad');
}

// ── 6. Claves distintas no se pisan ────────────────────────────────────
{
    _vaciarCompartidas();
    const a = await compartida('a', async () => 'A');
    const b = await compartida('b', async () => 'B');
    assert.equal(a, 'A'); assert.equal(b, 'B');
}

console.log('peticion_compartida: OK — una ráfaga de ocho es una sola petición');

// ── 7. Escribir MIENTRAS una lectura vuela ─────────────────────────────
//
// Carrera estrecha pero real: se pide, se escribe antes de que la respuesta
// llegue, y se vuelve a leer dentro de la ventana de frescura. La respuesta
// en vuelo trae el estado de ANTES de la escritura: se le entrega a quien la
// pidió (ya la está esperando), pero NO se guarda.
{
    _vaciarCompartidas();
    let veces = 0;
    const pedir = () => compartida('carrera', async () => { veces++; await esperar(30); return veces; });
    const enVuelo = pedir();
    await esperar(5);
    vaciarLecturasCompartidas();       // ← una escritura, a media lectura
    assert.equal(await enVuelo, 1, 'quien pidió recibe su respuesta igual');
    assert.equal(await pedir(), 2, 'pero esa respuesta no se guarda: la siguiente lectura es fresca');
}

console.log('peticion_compartida: OK — y una escritura a media lectura no deja dato viejo guardado');
