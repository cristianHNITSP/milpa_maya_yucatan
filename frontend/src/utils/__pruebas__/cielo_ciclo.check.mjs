// El ciclo del clima de utils/cieloCapa.js: más lluvia en el mes = más
// chubascos y más fuertes; nunca llueve el primer minuto; todo acotado.
import assert from 'node:assert/strict';
import { climaDelCiclo } from '../cieloCapa.js';

const HORA = 3600e3;
const muestrear = (mm, desde = -Infinity) => {
    let conLluvia = 0; let suma = 0; let n = 0;
    for (let t = 0; t < 48 * HORA; t += 10e3) {
        const c = climaDelCiclo(1.7e12 + t, mm, desde);
        assert.ok(c.cobertura >= 0 && c.cobertura <= 1, `cobertura ${c.cobertura}`);
        assert.ok(c.lluvia >= 0 && c.lluvia <= 1, `lluvia ${c.lluvia}`);
        if (c.lluvia > 0.01) { conLluvia += 1; suma += c.lluvia; }
        n += 1;
    }
    return { fraccion: conLluvia / n, media: conLluvia ? suma / conLluvia : 0 };
};

const secas = muestrear(20);
const lluvias = muestrear(200);
assert.ok(secas.fraccion > 0, 'en secas llueve alguna vez');
assert.ok(secas.fraccion < 0.08, `en secas casi nunca (${secas.fraccion})`);
assert.ok(lluvias.fraccion > secas.fraccion * 3, `en lluvias mucho más (${lluvias.fraccion} vs ${secas.fraccion})`);
assert.ok(lluvias.media > secas.media, 'y más fuerte');
assert.ok(climaDelCiclo(0, null).cobertura > 0, 'sin dato: cielo con alguna nube');

// El primer minuto con el mapa abierto no llueve, aunque toque chubasco.
const t0 = 1.7e12;
for (let t = t0; t < t0 + 48 * HORA; t += 10e3) {
    if (climaDelCiclo(t, 250).lluvia > 0.2) {
        assert.equal(climaDelCiclo(t, 250, t - 30e3).lluvia, 0, 'recién entrado: sin lluvia');
        assert.ok(climaDelCiclo(t, 250, t - 5 * 60e3).lluvia > 0.2, 'tras un rato: sí');
        break;
    }
}
console.log(`cielo_ciclo: ok (secas ${(secas.fraccion * 100).toFixed(1)} % del tiempo, lluvias ${(lluvias.fraccion * 100).toFixed(1)} %)`);
