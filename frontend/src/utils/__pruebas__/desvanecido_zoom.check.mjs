// Réplica de `factorZoom` en arbolesCapa3d.js::_reconstruirInstancias.
// Verifica: 1 (pleno) en ZOOM_MINIMO_ARBOLES o más, 0 en ZOOM_DESVANECE_ARBOLES
// o menos, y CONTINUO entre los dos (sin escalón).
const ZOOM_DESVANECE_ARBOLES = 10;
const ZOOM_MINIMO_ARBOLES = 14.5;

const factorZoom = (zoomAhora) => Math.max(0, Math.min(1,
    (zoomAhora - ZOOM_DESVANECE_ARBOLES) / (ZOOM_MINIMO_ARBOLES - ZOOM_DESVANECE_ARBOLES)));

console.log(`z=9.0  -> ${factorZoom(9.0)}   (esperado 0, por debajo del piso)`);
console.log(`z=10.0 -> ${factorZoom(10.0)}   (esperado 0, exacto en el piso)`);
console.log(`z=12.25-> ${factorZoom(12.25).toFixed(3)} (esperado ~0.5, punto medio)`);
console.log(`z=14.5 -> ${factorZoom(14.5)}   (esperado 1, pleno)`);
console.log(`z=17.0 -> ${factorZoom(17.0)}   (esperado 1, saturado arriba)`);

const ok1 = factorZoom(9.0) === 0 && factorZoom(5) === 0;
const ok2 = factorZoom(14.5) === 1 && factorZoom(20) === 1;
const ok3 = Math.abs(factorZoom(12.25) - 0.5) < 1e-9;

// Sin escalón: el salto entre dos zooms MUY cercanos debe ser proporcional
// al paso, nunca un salto grande (eso sería el corte de golpe que se retiró).
let peorSalto = 0;
for (let z = 9; z < 15; z += 0.01) {
    peorSalto = Math.max(peorSalto, Math.abs(factorZoom(z + 0.01) - factorZoom(z)));
}
const ok4 = peorSalto < 0.01; // un paso de 0.01 de zoom no puede mover el factor más que eso

console.log(`\npiso a cero: ${ok1 ? 'OK' : 'FALLA'}`);
console.log(`techo a uno: ${ok2 ? 'OK' : 'FALLA'}`);
console.log(`punto medio exacto: ${ok3 ? 'OK' : 'FALLA'}`);
console.log(`sin escalon (peor salto=${peorSalto.toFixed(4)}): ${ok4 ? 'OK' : 'FALLA'}`);
