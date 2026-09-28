// Recorte por frustum de los árboles (arbolesCapa3d.js, RECORTE_GLSL): los planos que salen
// de la matriz de la cámara dejan dentro lo que se ve y fuera lo de detrás y
// los lados, con la esfera envolvente como holgura.
import * as THREE from 'three';
import { planosFrustum } from '../arbolesImpostores.js';

function assert(c, m) { if (!c) throw new Error(`FALLÓ: ${m}`); }
const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 5000);
cam.position.set(0, 2, 0);
cam.lookAt(0, 2, -10); // mira hacia −z
cam.updateMatrixWorld();
const vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
const planos = planosFrustum(vp.elements, Array.from({ length: 4 }, () => new THREE.Vector4()));
const fuera = (c, r) => planos.some((p) => p.x * c[0] + p.y * c[1] + p.z * c[2] + p.w < -r);

assert(!fuera([0, 2, -30], 3), 'un árbol enfrente se dibuja');
assert(fuera([0, 2, 30], 3), 'un árbol detrás no se dibuja');
assert(fuera([200, 2, -30], 3), 'un árbol muy a un lado no se dibuja');
assert(!fuera([0, 2, 1.5], 3), 'uno pegado a la cámara (dentro de su esfera) sí: holgura');
// Al borde de la vista: el centro fuera, pero la copa asoma.
const tanX = Math.tan(THREE.MathUtils.degToRad(30)) * (16 / 9);
assert(!fuera([30 * tanX + 2, 2, -30], 3), 'la copa que asoma por el borde se dibuja');
assert(fuera([30 * tanX + 6, 2, -30], 3), 'la que queda entera fuera del borde, no');
console.log('recorte_frustum.check.mjs: OK — enfrente sí, detrás y a los lados no, y la esfera da holgura al borde');
