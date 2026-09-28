// Densidad de la vegetación baja (arbolesMuestreo.js::muestrearBaja y
// arbolesDatos.js::cupoBajaDe). Reportado a pie: "el zacate y los arbustos no
// se ven densos". Compartía las celdas de 18 m de los árboles, con techo de
// ~490 plantas/ha; ahora tiene su rejilla fina y más cupo en teselas finas.
import { muestrearChunk, ESPECIES, CLASE, densidadBajaHa } from '../arbolesMuestreo.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const baja = (arr) => arr.filter((t) => ESPECIES[t.especie].comunidad === 'baja');
const campo = (clase, alturaDosel) => {
    const N = 256;
    const alturas = new Float32Array(N * N).fill(alturaDosel);
    const cl = new Uint8Array(128 * 128).fill(clase);
    return { sup: { alturas, ancho: N, alto: N }, clases: { clases: cl, ancho: 128, alto: 128 } };
};

// Pastizal abierto, tesela z20 (~0.13 ha), la de los pies del caminante.
const Z = 20; const X = 32847 * 8; const Y = 57662 * 8;
const hectareas = (z) => ((40_075_016.686 * Math.cos((21 * Math.PI) / 180)) / 2 ** z) ** 2 / 10_000;
// El cupo como lo calcula arbolesDatos.js::cupoBajaDe (tope de 512 por hoja).
const cupoBajaDe = (z) => Math.min(512, Math.round(densidadBajaHa(z) * hectareas(z)));
const ha = hectareas(Z);
const abierto = campo(CLASE.PASTIZAL, 0);
const cupoBaja = cupoBajaDe(Z);
const plantas = baja(muestrearChunk({ z: Z, x: X, y: Y, cupo: 32, cupoBaja, ...abierto }));
const porHa = plantas.length / ha;
assert(porHa > 1500, `a los pies el pastizal debe pasar de 1 500 plantas/ha (antes el techo era ~490; dio ${porHa.toFixed(0)})`);
console.log(`OK: pastizal abierto en z${Z}: ${plantas.length} plantas (${porHa.toFixed(0)}/ha, cupo ${cupoBaja}); antes el techo era ~490/ha`);

// Más fina = más densa (LOD por distancia), nunca al revés.
const densidad = (z) => {
    const f = 2 ** (Z - z);
    return baja(muestrearChunk({ z, x: Math.floor(X / f), y: Math.floor(Y / f), cupo: 32, cupoBaja: cupoBajaDe(z), ...abierto })).length / hectareas(z);
};
const d18 = densidad(18); const d19 = densidad(19);
assert(d18 <= d19 + 1 && d19 <= porHa + 1, `la densidad sube con el nivel: z18 ${d18.toFixed(0)}, z19 ${d19.toFixed(0)}, z20 ${porHa.toFixed(0)}`);
console.log(`OK: densidad por nivel z18 ${d18.toFixed(0)}/ha, z19 ${d19.toFixed(0)}/ha, z20 ${porHa.toFixed(0)}/ha`);

// Sotobosque: bajo dosel cerrado, arbustos (y solo arbustos), ralos.
const selva = campo(CLASE.ARBOLADO, 10);
const bajo = baja(muestrearChunk({ z: Z, x: X, y: Y, cupo: 32, cupoBaja, ...selva }));
assert(bajo.length > 0 && bajo.every((t) => ESPECIES[t.especie].forma === 'arbusto'), 'bajo el dosel hay arbustos y nada más de lo bajo');
assert(bajo.length < plantas.length, 'el sotobosque es más ralo que el pastizal abierto');
console.log(`OK: sotobosque bajo dosel cerrado: ${bajo.length} arbustos (${(bajo.length / ha).toFixed(0)}/ha), solo arbustos`);
console.log('densidad_baja.check.mjs: OK');
