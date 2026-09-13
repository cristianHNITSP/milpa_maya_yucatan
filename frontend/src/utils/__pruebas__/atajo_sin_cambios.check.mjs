// El atajo de `actualizarArboles`: si el conjunto de puntos es idéntico al
// último dibujado y no hay animación, no se reconstruye nada. En el log del
// usuario el 73% de las reconstrucciones producían el mismo bosque, a 8-17 ms
// cada una.
//
// El atajo es correcto SOLO si la firma se invalida en todos los sitios donde
// las instancias dejan de reflejarla. Olvidar uno deja la capa congelada en lo
// último que dibujó — que es justo el "los árboles se mueren y no vuelven".
function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }

const firmaDe = (puntos) => {
    let f = puntos.length;
    for (const p of puntos) {
        f = (f * 31 + ((p.lng * 1e6) | 0)) | 0;
        f = (f * 31 + ((p.lat * 1e6) | 0)) | 0;
        f = (f * 31 + (p.lejano ? 2 : p.medio ? 1 : 0)) | 0;
    }
    return f;
};

// Capa de mentira con las tres transiciones que importan.
function hacerCapa({ invalidarAlVaciar, invalidarAlRecrearGPU }) {
    let firmaPuntos = null;
    let dibujado = null;      // lo que de verdad hay en la GPU
    let reconstrucciones = 0;
    return {
        actualizar(puntos, { nacidos = 0, muriendo = 0 } = {}) {
            if (!puntos.length) {
                dibujado = [];
                if (invalidarAlVaciar) firmaPuntos = null;
                return;
            }
            const f = firmaDe(puntos);
            if (f === firmaPuntos && nacidos === 0 && muriendo === 0) return;
            firmaPuntos = f;
            dibujado = puntos;
            reconstrucciones += 1;
        },
        perderContextoWebGL() {
            dibujado = [];                       // los recursos de GPU se van
            if (invalidarAlRecrearGPU) firmaPuntos = null;
        },
        get dibujado() { return dibujado; },
        get reconstrucciones() { return reconstrucciones; },
    };
}

const bosque = Array.from({ length: 300 }, (_, i) => ({
    lng: -89.612 - i * 0.00001, lat: 20.987 + i * 0.00001,
}));

// ── Lo que el atajo debe ahorrar ───────────────────────────────────────
{
    const capa = hacerCapa({ invalidarAlVaciar: true, invalidarAlRecrearGPU: true });
    for (let i = 0; i < 40; i++) capa.actualizar(bosque);
    assert(capa.reconstrucciones === 1,
        `40 llamadas con el mismo bosque deben reconstruir una sola vez, y reconstruyeron ${capa.reconstrucciones}`);
    console.log(`OK: 40 remuestreos con el mismo bosque → ${capa.reconstrucciones} reconstrucción (39 evitadas)`);
}

// ── Pero un cambio real SÍ debe reconstruir ────────────────────────────
{
    const capa = hacerCapa({ invalidarAlVaciar: true, invalidarAlRecrearGPU: true });
    capa.actualizar(bosque);
    capa.actualizar([...bosque, { lng: -89.7, lat: 20.9 }]);          // uno más
    capa.actualizar(bosque.map((p, i) => (i === 0 ? { ...p, medio: true } : p))); // cambia banda
    assert(capa.reconstrucciones === 3,
        `un punto de más y un cambio de banda deben reconstruir, y hubo ${capa.reconstrucciones}`);
    console.log('OK: un punto de más o un cambio de banda SÍ reconstruyen (la firma los distingue)');
}

// ── Y con animación en curso tampoco se atajа ──────────────────────────
{
    const capa = hacerCapa({ invalidarAlVaciar: true, invalidarAlRecrearGPU: true });
    capa.actualizar(bosque);
    capa.actualizar(bosque, { nacidos: 12 });
    assert(capa.reconstrucciones === 2, 'con árboles naciendo hay que seguir reconstruyendo cada cuadro');
    console.log('OK: con animación en curso el atajo no se toma');
}

// ── EL BUG: vaciar la capa y volver al MISMO bosque ────────────────────
// Salir del rango de zoom, o apagar el dosel, vacía las instancias. Si la
// firma sobrevive, volver a la misma vista da la misma firma → el atajo
// dispara → la capa se queda vacía para siempre.
{
    const rota = hacerCapa({ invalidarAlVaciar: false, invalidarAlRecrearGPU: true });
    rota.actualizar(bosque);
    rota.actualizar([]);              // se sale del rango de zoom
    rota.actualizar(bosque);          // se vuelve a la misma vista
    assert(rota.dibujado.length === 0,
        'sin invalidar al vaciar, la capa debería quedarse vacía — si no, esta prueba no mide el bug');
    console.log(`OK: confirmado — sin invalidar la firma al vaciar, volver a la misma vista deja ${rota.dibujado.length} árboles dibujados de ${bosque.length}: los árboles NO vuelven`);

    const buena = hacerCapa({ invalidarAlVaciar: true, invalidarAlRecrearGPU: true });
    buena.actualizar(bosque);
    buena.actualizar([]);
    buena.actualizar(bosque);
    assert(buena.dibujado.length === bosque.length,
        `volver a la misma vista debe redibujar los ${bosque.length} árboles, y dibujó ${buena.dibujado.length}`);
    console.log(`OK: invalidando al vaciar, los ${bosque.length} vuelven enteros`);
}

// ── El mismo fallo por la otra vía: pérdida de contexto WebGL ──────────
{
    const rota = hacerCapa({ invalidarAlVaciar: true, invalidarAlRecrearGPU: false });
    rota.actualizar(bosque);
    rota.perderContextoWebGL();
    rota.actualizar(bosque);
    assert(rota.dibujado.length === 0,
        'sin invalidar al recrear la GPU, la capa debería quedarse vacía — si no, esta prueba no mide el bug');
    console.log('OK: confirmado — sin invalidar la firma al recrear los recursos de GPU, tras perder el contexto la capa se queda vacía');

    const buena = hacerCapa({ invalidarAlVaciar: true, invalidarAlRecrearGPU: true });
    buena.actualizar(bosque);
    buena.perderContextoWebGL();
    buena.actualizar(bosque);
    assert(buena.dibujado.length === bosque.length,
        `tras restaurar el contexto deben redibujarse los ${bosque.length}, y se dibujaron ${buena.dibujado.length}`);
    console.log(`OK: invalidando al recrear la GPU, tras restaurar el contexto vuelven los ${bosque.length}`);
}

console.log('atajo_sin_cambios.check.mjs: OK — el atajo ahorra trabajo sin dejar la capa congelada');
