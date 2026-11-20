// Hornea el atlas de una familia: UNA textura con 8 azimuts (columnas) × cuadros
// y variantes (filas), dibujada en canvas 2D con las funciones de dibujos.js.
// Se comparte entre familias del mismo (tipo, gama, tema) y se cuenta quién la usa.
import * as THREE from 'three';
import { leerPaleta } from './colores.js';
import { Escena, ELEVACION } from './escena2d.js';
import { PIEZAS } from './dibujos.js';

export const AZIMUTS = 8;
// Lado de celda por pieza y gama (px). Los árboles y el resto tienen detalle distinto.
const LADO = { aspersor: 128, bomba: 160, controlador: 80, maiz: 96, frijol: 72, calabaza: 72, planta: 64, arbol: 128 };
const ESCALA_GAMA = { alta: 1, media: 0.75, baja: 0.5 };
const lado = (tipo, gama) => Math.max(32, Math.round((LADO[tipo] * (ESCALA_GAMA[gama] ?? 1)) / 8) * 8);

const cache = new Map();
const lienzo = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

function* hornear(tipo, gama, paleta) {
    const pz = PIEZAS[tipo];
    const S = lado(tipo, gama);
    const filas = pz.variantes * pz.frames;
    const atlas = lienzo(AZIMUTS * S, filas * S);
    const A = atlas.getContext('2d');
    const obj = lienzo(S, S), sue = lienzo(S, S);
    const O = obj.getContext('2d'), U = sue.getContext('2d');
    const px = S / pz.ancho;
    const cx = S / 2, cy = S * (1 - pz.pie);
    for (let v = 0; v < pz.variantes; v += 1) {
        for (let f = 0; f < pz.frames; f += 1) {
            for (let k = 0; k < AZIMUTS; k += 1) {
                O.clearRect(0, 0, S, S); U.clearRect(0, 0, S, S);
                const e = new Escena(O, U, { az: k, px, cx, cy, lado: S });
                pz.dibujar(e, f, v);
                e.flush();
                const x = k * S, y = (v * pz.frames + f) * S;
                A.save();
                A.beginPath(); A.rect(x, y, S, S); A.clip();
                A.drawImage(sue, x, y); // sombras y charcos, debajo
                // SIN halo claro horneado (reportado: «parpadeo blanco»). El sombreador dibuja la tarjeta
                // opaca y solo descarta alfa < 0.42: el halo blanco (alfa 0.9) salía como borde blanco
                // sólido, y al moverse (dibujo a baja resolución → mip más grueso) se promediaba con la
                // pieza y deslavaba el campo entero. El filo de tinta de escena2d ya la despega del fondo.
                A.drawImage(obj, x, y);
                A.restore();
                yield;
            }
        }
    }
    return { canvas: atlas, S, filas, cols: AZIMUTS };
}
export function hornearCanvas(tipo, gama, paleta) {
    const it = hornear(tipo, gama, paleta);
    for (let r = it.next(); ; r = it.next()) if (r.done) return r.value;
}
const cede = () => new Promise((r) => setTimeout(r, 0));
/** Como hornearCanvas pero cediendo el hilo cada ~6 ms (iPhone X: sin congelar el mapa). */
export async function hornearCanvasAsync(tipo, gama, paleta) {
    const it = hornear(tipo, gama, paleta);
    let t0 = performance.now();
    for (let r = it.next(); ; r = it.next()) {
        if (r.done) return r.value;
        if (performance.now() - t0 > 6) { await cede(); t0 = performance.now(); }
    }
}

/** Atlas compartido. Devuelve {textura, filas, cols, S, bytes, soltar()}. */
export function pedirAtlas(tipo, gama = 'alta', horneado = null) {
    const paleta = leerPaleta();
    const clave = `${tipo}|${gama}|${paleta.oscuroTema ? 'o' : 'c'}${document.documentElement.dataset.paleta ?? ''}`;
    let a = cache.get(clave);
    if (!a) {
        const h = horneado ?? hornearCanvas(tipo, gama, paleta);
        const t = new THREE.CanvasTexture(h.canvas);
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.magFilter = THREE.LinearFilter;
        t.anisotropy = 2;
        a = { ...h, textura: t, clave, usos: 0, bytes: Math.round(h.canvas.width * h.canvas.height * 4 * 1.34) };
        cache.set(clave, a);
    }
    a.usos += 1;
    return { ...a, soltar() { if (--a.usos <= 0) { a.textura.dispose(); cache.delete(a.clave); } } };
}
export const memoriaAtlas = () => [...cache.values()].reduce((s, a) => s + a.bytes, 0);
export { ELEVACION };

/** Versión sin congelar: hornea en pedazos y luego registra el atlas. */
export async function pedirAtlasAsync(tipo, gama = 'alta') {
    const paleta = leerPaleta();
    const clave = `${tipo}|${gama}|${paleta.oscuroTema ? 'o' : 'c'}${document.documentElement.dataset.paleta ?? ''}`;
    if (cache.has(clave)) return pedirAtlas(tipo, gama);
    return pedirAtlas(tipo, gama, await hornearCanvasAsync(tipo, gama, paleta));
}
