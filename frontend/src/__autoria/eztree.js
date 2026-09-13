// Puente de AUTORÍA, no de runtime. NADIE en `src/` importa este archivo: lo
// carga a mano el navegador headless de `scripts/generar_especies.mjs`, para
// que Vite resuelva las importaciones bare (`three`) que el bundle de EZ-Tree
// trae dentro y que un `<script type=module>` crudo no sabe resolver.
//
// Que no lo importe nadie es lo que lo mantiene FUERA del bundle de
// producción: Vite construye desde el entry de index.html, así que un módulo
// inalcanzable no se empaqueta. Medido: con EZ-Tree importado de verdad el
// bundle pasa de 1 063 KB a 4 051 KB en gzip (20 texturas base64 que no
// comprimen); con este puente sin importar, se queda en 1 063 KB.
export { Tree, TreePreset } from '@dgreenheck/ez-tree';
export { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
export { MeshStandardMaterial, Color } from 'three';
