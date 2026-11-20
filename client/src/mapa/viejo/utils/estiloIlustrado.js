// El estilo «Ilustrado» en las capas del mapa (equipo, aspersores; cultivos y árboles lo usan también).
//
// Pedido: cambiar los modelos 3D por piezas 2D ilustradas con perspectiva y animadas (mapa/ilustrado/),
// «por el momento como algo que puede cambiarse». Esta capa de pegado solo traduce lo que las capas ya
// esperaban de un modelo 3D (userData.alVer / animar / anchoM / escalar...) a las familias de tarjetas:
// una llamada de dibujo por familia, el giro hacia la cámara y la animación viven en el sombreador.
//
// Las capas llaman a todo esto SOLO con estiloVisual() === 'ilustrado'; en los otros estilos este
// módulo ni se importa (carga diferida con import()).
import * as THREE from 'three';
import { crearFamiliaIlustradaAsync, crearPaneles, PIEZAS } from '../../ilustrado/index.js';
import { GAMA } from '../../gama.js';
import { RIEGO_GAMA_BAJA } from './capacidadDispositivo';

/** Gama de los atlas: lado de celda 1 / 0.75 / 0.5 (ilustrado/atlas.js). */
export const gamaIlustrada = () => (RIEGO_GAMA_BAJA ? 'baja' : GAMA.tactil ? 'media' : 'alta');

// ── Familias vivas: re-hornear los atlas al pasar de claro a oscuro ──────────────────────────────
const vivas = new Set();
const alTema = new Set(); // lo que solo cambia de color (uniformes), sin atlas: p. ej. los goteros
/** `cb()` al pasar de claro a oscuro o de paleta; devuelve cómo dejar de escuchar. */
export function alCambiarTema(cb) { alTema.add(cb); vigilarTema(); return () => alTema.delete(cb); }
let observador = null;
function vigilarTema() {
    if (observador || typeof MutationObserver === 'undefined') return;
    const raiz = document.documentElement;
    const clave = () => `${raiz.classList.contains('dark')}|${raiz.dataset.paleta ?? ''}`; // claro/oscuro Y paleta
    let oscuro = clave();
    observador = new MutationObserver(() => {
        const ahora = clave();
        if (ahora === oscuro) return;
        oscuro = ahora;
        for (const e of vivas) e.recargar();
        if (alTema.size) { for (const cb of alTema) cb(); repintar(); }
    });
    observador.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-paleta'] });
}

/**
 * Una familia que se hornea en pedazos (sin congelar el hilo). `alListo(f, recarga)` se llama cuando
 * hay familia (poner las instancias ahí) y de nuevo, con `recarga = true`, al cambiar el tema.
 * @returns {{ f: object|null, recargar(): void, dispose(): void }}
 */
export function familiaDiferida(tipo, opts, alListo) {
    const e = {
        f: null, muerto: false,
        dispose() { e.muerto = true; vivas.delete(e); e.f?.dispose(); e.f = null; },
        recargar() { e.f?.recargarTemaAsync().then(() => { if (!e.muerto) alListo(e.f, true); }).catch(() => {}); },
    };
    crearFamiliaIlustradaAsync(tipo, { gama: gamaIlustrada(), ...opts }).then((f) => {
        if (e.muerto) { f.dispose(); return; }
        e.f = f; vivas.add(e); vigilarTema();
        alListo(f, false);
    }).catch((err) => console.warn('[ilustrado]', tipo, err?.message ?? err));
    return e;
}

/** Las capas se anotan para repintar cuando un atlas termina de hornearse (el mapa quieto no pinta solo). */
const repintadores = new Set();
export function alHornear(cb) { repintadores.add(cb); return () => repintadores.delete(cb); }
const repintar = () => { for (const cb of repintadores) cb(); };

const _v = new THREE.Vector3();
const caja = (w, alto) => new THREE.Box3(new THREE.Vector3(-w / 2, 0, -w / 2), new THREE.Vector3(w / 2, alto, w / 2));

/**
 * Bomba, controlador o fila de paneles como UN grupo con las mismas «manijas» que el modelo 3D:
 * `tipo`, `anchoM` (el mínimo en píxeles de equipoModelos3d.js::ajustarAlZoom lo escala), `alVer`
 * (gira la tarjeta hacia el ojo y la anima) y `liberar`.
 */
export function modeloIlustrado(pieza) {
    const tipo = pieza?.tipo;
    const g = new THREE.Group();
    let t = 0;
    if (tipo === 'bomba' || tipo === 'controlador') {
        const ancho = tipo === 'bomba' ? 2.4 : 1.6; // lo que mide de verdad (el dibujo trae cables y sombra)
        const alto = tipo === 'bomba' ? 1.8 : 2.6;
        const fam = familiaDiferida(tipo, { capacidad: 1, lejos: 400 }, (f) => {
            f.poner(0, 0, 0, 0, 1, 0, 0); f.confirmar(1);
            f.mesh.geometry.boundingBox = caja(ancho, alto);
            if (!f.mesh.parent) g.add(f.mesh);
            repintar();
        });
        g.userData.anchoM = ancho;
        g.userData.alVer = (_fr, ojo) => { if (fam.f) fam.f.animar(t, _v.copy(ojo).sub(g.position)); };
        g.userData.animar = (tt) => { t = tt; };
        g.userData.liberar = () => fam.dispose();
        g.userData.tipo = tipo;
        return g;
    }
    if (tipo === 'estructura') {
        const [anchoFila, largo] = pieza.dim ?? [2, 1.7, 0.4];
        const tilt = ((pieza.inclinacion ?? 21) * Math.PI) / 180;
        // El panel dibujado mide 2.0 × 1.3 (inclinado 28°); se reparten los que quepan por fila y cada uno
        // toma el ancho que le toca (el fondo sale parecido al real: largo · cos(inclinación)).
        const sIdeal = (largo * Math.cos(tilt)) / (1.3 * Math.cos((28 * Math.PI) / 180));
        const k = Math.max(1, Math.round(anchoFila / (2 * Math.max(0.3, sIdeal))));
        const sw = anchoFila / k / 2;
        const fondo = 1.3 * Math.cos((28 * Math.PI) / 180) * sw;
        const p = crearPaneles({ capacidad: k });
        for (let i = 0; i < k; i += 1) p.poner(i, -anchoFila / 2 + (anchoFila / k) * (i + 0.5), 0, 0, sw, (i * 0.37) % 1, 0);
        p.confirmar(k);
        p.mesh.geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-anchoFila / 2, 0, -fondo / 2), new THREE.Vector3(anchoFila / 2, 1.2 * sw, fondo / 2));
        g.add(p.mesh);
        g.userData.fijo = true; // mira al pozo, como el modelo 3D
        g.userData.anchoM = anchoFila;
        g.userData.animar = (tt) => { p.animar(tt); };
        g.userData.liberar = () => p.dispose();
        g.userData.tipo = 'estructura';
        return g;
    }
    return null;
}

// ── Aspersores: un solo lote de tarjetas ────────────────────────────────────────────────────────
const H0 = 1.45; // altura de la cabeza en el dibujo (dibujos.js)
const R_CHORRO = 1.6; // radio del chorro dibujado
const ANCHO = PIEZAS.aspersor.ancho;
const PX_VISIBLE = 20; // por debajo de este ancho en pantalla ya hablan los puntos fijos (marcasAspersor)

/**
 * Mismo contrato que equipoModelos3d.js::aspersores (lote instanciado), pero con la tarjeta ilustrada:
 * el chorro y el charco ya vienen en el dibujo. La tarjeta nace en el SUELO y se escala para que su
 * cabeza llegue a la altura de la cabeza real (sobre el dosel): sin piezas flotando.
 */
export function aspersoresIlustrados(lista) {
    if (!lista.length) return null;
    const n = lista.length;
    const g = new THREE.Group();
    // ×1.35 de exageración (como el «exagéralos tantito» de los aspersores 3D): la cabeza real mide 25 cm.
    const esc0 = lista.map((a) => Math.min(3.2, Math.max(1.3, ((a.y || H0) / H0) * 1.35)));
    const tipica = [...esc0].sort((a, b) => a - b)[Math.floor(n / 2)];
    const deforme = new Float32Array(n).fill(1);
    let escala = 1, sucio = false, t = 0, caudal = 1, tAnim = 0, dentro = true;
    // Caja de todo el lote, para decidir de un vistazo si se ve.
    const total = new THREE.Box3().makeEmpty();
    for (const a of lista) total.expandByPoint(_v.set(a.x, 0, a.z));
    const holgura = (ANCHO * tipica * 0.5) + 2;
    const dim = new THREE.Box3();
    let fam = null;
    const escribir = () => {
        const f = fam?.f;
        if (!f) return;
        lista.forEach((a, i) => f.poner(i, a.x, 0, a.z, esc0[i] * deforme[i], (i * 0.618034) % 1, 0));
        f.confirmar(n);
        f.escalar(escala);
        sucio = false;
    };
    fam = familiaDiferida('aspersor', { capacidad: n, lejos: 120 }, (f, recarga) => {
        if (!recarga) { f.mesh.geometry.boundingBox = new THREE.Box3(new THREE.Vector3(-1e5, 0, -1e5), new THREE.Vector3(1e5, 6, 1e5)); g.add(f.mesh); }
        escribir();
        repintar();
    });
    const radios = lista.map((a) => a.radio).filter((r) => r > 0).sort((a, b) => a - b);
    const radioTipico = radios.length ? radios[Math.floor(radios.length / 2)] : ANCHO * 1.5;
    g.userData.ilustrado = true;
    g.userData.tipo = 'aspersor';
    g.userData.lote = lista;
    // Ancho de REFERENCIA de la cabeza (≈ un tercio de la tarjeta, donde está el aspersor), no de la tarjeta:
    // así el mínimo en píxeles (56, el del aspersor natural) hace crecer el dibujo de cerca, como el modelo 3D.
    g.userData.anchoM = ANCHO * tipica * 0.35;
    g.userData.altoM = 2.4 * tipica;
    g.userData.altoCabezalM = 0;
    g.userData.minPx = 56; // = MIN_PX.aspersor del natural (ajustarAlZoom)
    // El chorro dibujado llega a R_CHORRO·esc: nunca más allá del radio que moja de verdad.
    g.userData.escalaMax = Math.min(2, Math.max(1, radioTipico / (R_CHORRO * tipica)));
    g.userData.escala = () => escala;
    g.userData.escalar = (s) => { if (s === escala) return; escala = s; fam.f?.escalar(s); };
    g.userData.deformar = (i, dxz) => { deforme[i] = Math.max(1e-3, dxz); sucio = true; };
    g.userData.recolocar = () => {};
    g.userData.cajaDe = (i, c) => {
        const a = lista[i];
        const w = (ANCHO * esc0[i] * escala) / 2;
        return c.set(new THREE.Vector3(a.x - w * 0.3, 0, a.z - w * 0.3), new THREE.Vector3(a.x + w * 0.3, H0 * esc0[i] * escala * 1.2, a.z + w * 0.3));
    };
    g.userData.animar = (tt, enc = 1) => { t = tt; caudal = enc; };
    g.userData.trozos = () => 1;
    /** Cada cuadro: ¿se ve el lote? (frustum + píxeles de la tarjeta) y, si sí, animarlo y girarlo al ojo. */
    g.userData.alVer = (frustum, ojo, focal, recalcular = true) => {
        if (recalcular) {
            const w = ANCHO * tipica * escala;
            dim.copy(total); dim.min.set(total.min.x - holgura * escala, 0, total.min.z - holgura * escala);
            dim.max.set(total.max.x + holgura * escala, H0 * tipica * escala * 1.3, total.max.z + holgura * escala);
            dentro = frustum.intersectsBox(dim) && (w * focal) / Math.max(1, dim.distanceToPoint(ojo)) >= PX_VISIBLE;
            g.visible = dentro;
        } else g.visible = dentro;
        if (!dentro || !fam.f) return 0;
        if (sucio) escribir();
        if (caudal >= 0.05) tAnim = t; // con pausa por lluvia queda congelado el chorro
        fam.f.animar(tAnim, ojo);
        return n;
    };
    g.userData.liberar = () => fam.dispose();
    return g;
}
