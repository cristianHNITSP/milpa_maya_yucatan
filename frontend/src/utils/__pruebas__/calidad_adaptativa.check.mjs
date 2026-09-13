// Réplica del controlador de calidad de arbolesCapa3d.js::render(). Simula
// una sesión de cuadros con tiempos reales (ms) y comprueba:
//   1. Baja RÁPIDO cuando el hardware se ahoga (frameMs alto sostenido).
//   2. No baja de 0.35 (nunca deja el primer plano entero en LOD1).
//   3. Sube LENTO cuando el hardware se recupera (no rebota).
//   4. Un pico aislado (un solo cuadro lento) NO mueve la calidad.
function simular(frameTimes) {
    let ema = null, calidad = 1, cuadros = 0;
    const historial = [];
    for (const dt of frameTimes) {
        if (dt > 0 && dt < 500) ema = ema == null ? dt : ema * 0.92 + dt * 0.08;
        cuadros++;
        if (cuadros >= 90 && ema != null) {
            cuadros = 0;
            if (ema > 30 && calidad > 0.35) calidad = Math.max(0.35, calidad - 0.25);
            else if (ema < 18 && calidad < 1) calidad = Math.min(1, calidad + 0.08);
            historial.push({ ema, calidad });
        }
    }
    return { ema, calidad, historial };
}

// Caso 1: hardware ahogado constante (33ms/cuadro, ~30fps) durante 900 cuadros (10 evaluaciones)
const ahogado = simular(Array(900).fill(33));
console.log(`Caso ahogado (33ms sostenidos): calidad final = ${ahogado.calidad.toFixed(2)}`);
console.log(ahogado.calidad < 1 ? '  OK: bajo la calidad' : '  FALLA: no reacciono');
console.log(ahogado.calidad >= 0.35 ? '  OK: nunca bajo de 0.35' : '  FALLA: bajo del piso');
console.log(`  trayectoria: ${ahogado.historial.map(h => h.calidad.toFixed(2)).join(' -> ')}`);

// Caso 2: recuperacion tras estar ahogado (900 cuadros a 33ms, luego 1800 a 12ms)
const recuperado = simular([...Array(900).fill(33), ...Array(1800).fill(12)]);
console.log(`\nCaso recuperacion: calidad final = ${recuperado.calidad.toFixed(2)}`);
console.log(recuperado.calidad > 0.35 ? '  OK: subio de vuelta' : '  FALLA: se quedo abajo');
console.log(recuperado.calidad <= 1 ? '  OK: no se paso de 1.0' : '  FALLA: excedio el tope');

// Caso 3: pico aislado (un cuadro de 200ms entre cuadros normales de 12ms)
const picoAislado = [...Array(45).fill(12), 200, ...Array(850).fill(12)];
const conPico = simular(picoAislado);
console.log(`\nCaso pico aislado: calidad final = ${conPico.calidad.toFixed(2)}`);
console.log(conPico.calidad === 1 ? '  OK: el pico no movio nada' : '  FALLA: un solo cuadro cambio la calidad');

// Caso 4: no oscila -- alternando rapido/lento cada evaluacion no debe rebotar sin control
const alternado = simular([...Array(90).fill(33), ...Array(90).fill(12), ...Array(90).fill(33), ...Array(90).fill(12)]);
console.log(`\nCaso alternado: trayectoria = ${alternado.historial.map(h => h.calidad.toFixed(2)).join(' -> ')}`);
console.log('  (bajar es rapido -0.25, subir es lento +0.08: la asimetria evita que oscile igual de fuerte en los dos sentidos)');
