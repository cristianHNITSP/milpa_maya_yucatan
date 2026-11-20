// API pública del estilo «Ilustrado» (fase A). Ver docs en cada módulo.
//   const arbol = crearFamiliaIlustrada('arbol', { capacidad: 2000, gama });
//   scene.add(arbol.mesh);  arbol.poner(i, x, y, z, escala, fase, variante); arbol.confirmar(n);
//   cada cuadro: arbol.animar(reloj.tiempo(), camera);
export { crearFamiliaIlustrada, crearFamiliaIlustradaAsync } from './material.js';
export { crearPaneles, crearTuberia, crearSuelo } from './planos.js';
export { crearReloj, CUADROS_POR_SEGUNDO } from './reloj.js';
export { memoriaAtlas } from './atlas.js';
export { PIEZAS, TIPOS } from './dibujos.js';
