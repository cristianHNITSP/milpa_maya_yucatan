// El detalle de una parcela (MecateDetalleModal) sin backend: la MISMA
// MapView con una parcela sintética, su malla, mecates pintados y el equipo
// previo (bomba, tubería, rótulo de ramal). Lo usa la fase "parcela" del
// arnés para comprobar orden de capas, aplastado y que nada se reconstruya
// en cada render del padre.
/* eslint-disable react-refresh/only-export-components -- página de prueba, no módulo */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { IonApp, setupIonicReact } from '@ionic/react';
import '@ionic/react/css/core.css';
// El `box-sizing: border-box` global de la app (main.jsx): sin él, los
// renglones de bits/Seccion (ancho 100 % + relleno) desbordaban el menú del
// filtro de capas y la captura del arnés no se parecía a la app.
import '@ionic/react/css/structure.css';
// Los tokens del tema: sin ellos los avisos salen con el negro de
// fábrica de Sileo y el texto invisible (visto en una captura del arnés).
import '../../../theme/variables.css';
import MapView from '../../../components/MapView';
// Los dos overlays que el arnés mira: los avisos de la app (Sileo, en un
// portal a `body`) y el estado de carga del mapa, que NO es un aviso sino un
// div hermano del mapa — la misma composición que usa MapPage.
import AvisosTrabajo from '../../../components/ui/AvisosTrabajo';
import EstadoCargaMapa from '../../../components/EstadoCargaMapa';
// El módulo del estado de carga, EXPUESTO para el arnés.
//
// No es comodidad: el arnés hacía `await import('/src/utils/cargaMapa.js')`
// desde la página y en desarrollo Vite le añade `?t=<marca>` a todo módulo
// que ha recompilado, así que esa importación devolvía una SEGUNDA instancia
// —con su propio estado— y lo que marcaba ahí no llegaba nunca al componente
// de la app. Importado aquí es el MISMO módulo que usa el mapa.
import * as cargaMapa from '../../../utils/cargaMapa';
import { BASE_LAYERS } from '../../../components/mapBaseLayers';
import { mecatesPintados, segmentosRejilla, celdasMecate } from '../../rejillaMecates';

setupIonicReact();
const q = new URLSearchParams(location.search);
const LNG = Number(q.get('lng') ?? -89.6495), LAT = Number(q.get('lat') ?? 21.0555);
const mLat = 111132, mLng = 111320 * Math.cos(LAT * Math.PI / 180);
const aLL = (x, y) => [LNG + x / mLng, LAT + y / mLat];
// `?lado=300` y `?riego=goteo|aspersion|mixto`: una parcela GRANDE con la
// densidad real (un aspersor cada ~13 m, una cinta cada 1.2 m) para medir lo
// que cuesta pintar mucho riego (el iPhone X se atragantaba). Sin ellos, la
// parcela chica de siempre.
const LADO = Number(q.get('lado') ?? 80);
const RIEGO = q.get('riego') ?? 'ejemplo';
const vertices = [aLL(0, 0), aLL(LADO, 0), aLL(LADO, LADO), aLL(0, LADO)];
const NOMBRES = ['Maíz', 'Frijol', 'Calabaza', 'Maíz'];
const celdas = Object.fromEntries(celdasMecate(vertices, vertices[0]).map((c, i) => [c.clave, NOMBRES[i % NOMBRES.length]]));
const color = (n) => ({ 'Maíz': '#c9a227', Frijol: '#7a4e2d', Calabaza: '#d98c2b' })[n] ?? '#8b8f8a';
// Partida como la manda el backend (calculos/trazado.py::partir_red): la
// tubería del pozo a la orilla y la MANGUERA entre mecates del bloque.
const tuberia = [aLL(-10, -10), aLL(0, 0)];
const mangueraRed = [aLL(0, 0), aLL(40, 0), aLL(40, 40)];
// El RECINTO del equipo, FUERA del contorno de la parcela a propósito: es
// donde de verdad cae (el hueco de al lado del pozo) y es lo que hace falta
// para comprobar el claro de árboles del equipo — ver utils/claroEquipo.js.
const recintoEquipo = [aLL(-22, -22), aLL(-2, -22), aLL(-2, -2), aLL(-22, -2), aLL(-22, -22)];
const trazado = { type: 'FeatureCollection', features: [
  { type: 'Feature', geometry: { type: 'Point', coordinates: aLL(-10, -10) }, properties: { tipo: 'bomba', etiqueta: 'Tu pozo y tu bomba', dim_m: [1.2, 1.2, 1.1] } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: aLL(-16, -16) }, properties: { tipo: 'controlador', etiqueta: 'Controlador', dim_m: [0.45, 0.25, 0.55] } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: aLL(-24, -24) }, properties: { tipo: 'estructura', etiqueta: 'Estructura (2 paneles)', n: 2, paneles_en_fila: 2, dim_m: [2.288, 2.278, 1.0] } },
  // Una fila de UN módulo al lado de la de dos: el arreglo real de 5 paneles
  // es 4 + 1, y cada fila crecía por su cuenta (la chica el doble).
  { type: 'Feature', geometry: { type: 'Point', coordinates: aLL(-24, -19) }, properties: { tipo: 'estructura', etiqueta: 'Estructura (1 panel)', n: 1, paneles_en_fila: 1, dim_m: [1.134, 2.278, 1.0] } },
  { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [tuberia] }, properties: { tipo: 'tuberia', longitud_m: 14.1, manguera_m: 80 } },
  { type: 'Feature', geometry: { type: 'MultiLineString', coordinates: [mangueraRed] }, properties: { tipo: 'manguera_red', etiqueta: 'Manguera entre los mecates', longitud_m: 80 } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: aLL(-5, -5) }, properties: { tipo: 'tuberia_total', longitud_m: 14.1, manguera_m: 80 } },
  { type: 'Feature', geometry: { type: 'Point', coordinates: aLL(40, 20) }, properties: { tipo: 'tuberia_ramal', etiqueta: 'Manguera', longitud_m: 40, manguera: true } },
  { type: 'Feature', geometry: { type: 'Polygon', coordinates: [recintoEquipo] }, properties: { tipo: 'zona_equipo' } },
] };
// Las CINTAS: paralelas entre sí y con los arranques ESCALONADOS, que es el
// caso real (el borde de la parcela es oblicuo a los mecates) y el que hacía
// salir los goteros en diagonal. Ver utils/goterosAlineados.js.
const cintasGrandes = Array.from({ length: Math.floor(LADO / 1.2) }, (_, i) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: [aLL(2, 1 + i * 1.2), aLL(LADO - 2, 1 + i * 1.2)] },
  properties: { tipo: 'cinta', metodo: 'goteo', sector: i % 3 + 1, turnos_total: 3, cultivo_id: 1, cultivo: 'Maíz', separacion_goteros_m: 0.5, origen_separacion_goteros: 'preset', nombre_separacion_goteros: 'Goteros muy separados', separacion_cintas_m: 1.2 },
}));
const n13 = Math.floor(LADO / 13);
const aspersoresGrandes = Array.from({ length: n13 * n13 }, (_, i) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: aLL(6 + (i % n13) * 13, 6 + Math.floor(i / n13) * 13) },
  properties: { tipo: 'aspersor', metodo: 'aspersion', sector: i % 3, marco_m: 12.96, radio_mojado_m: 9.164, cultivo: 'Maíz / Milpa', cultivo_id: 1 },
}));
const cintas = Array.from({ length: 8 }, (_, i) => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: [aLL(4 + i * 0.7, 6 + i * 9), aLL(70 + i * 0.7, 6 + i * 9)] },
  properties: { tipo: 'cinta', metodo: 'goteo', sector: i % 3, cultivo_id: 1, cultivo: 'Maíz' },
}));
const emisores = { type: 'FeatureCollection', features: [
  ...Array.from({ length: 16 }, (_, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: aLL(10 + (i % 4) * 20, 10 + Math.floor(i / 4) * 20) },
    // Con las medidas REALES que ahora manda el backend
    // (calculos/trazado.py): `radio_mojado_m` es lo que de verdad alcanza el
    // aspersor — 9.16 m para un marco de 12.96, no los 2 m que el sprite
    // dibujaba a ojo.
    properties: { tipo: 'aspersor', metodo: 'aspersion', sector: i % 3, marco_m: 12.96, radio_mojado_m: 9.164, cultivo: 'Maíz / Milpa', cultivo_id: 1 },
  })),
  ...cintas,
] };
const emisoresGrandes = { type: 'FeatureCollection', features: [
  ...(RIEGO === 'aspersion' || RIEGO === 'mixto' ? aspersoresGrandes : []),
  ...(RIEGO === 'goteo' || RIEGO === 'mixto' ? cintasGrandes : []),
] };
const trazadoRiego = q.get('riego') === '0' ? null
  : { equipo: trazado, emisores: RIEGO === 'ejemplo' ? emisores : emisoresGrandes };

const DIBUJO = q.get('modo') === 'dibujo';

function Detalle() {
  // Como el modal: derivados SIN memorizar, recalculados en cada render.
  const [, setTic] = useState(0);
  // `?modo=dibujo`: el mapa grande trazando (MapPage), con "Mover el trazo":
  // `__mover(dx, dy, enGesto)` desplaza el polígono en metros.
  const [desplazo, setDesplazo] = useState([0, 0, false]);
  useEffect(() => {
    window.__renderPadre = () => setTic((n) => n + 1);
    window.__mover = (dx, dy, enGesto = true) => setDesplazo([dx, dy, enGesto]);
  }, []);
  const [dx, dy, arrastrando] = desplazo;
  const verticesVista = vertices.map(([lng, lat]) => [lng + dx / mLng, lat + dy / mLat]);
  const rejilla = q.get('malla') === '0' ? null : segmentosRejilla(vertices, vertices[0], 0);
  const celdasPintadas = q.get('celdas') === '0' ? null : mecatesPintados(vertices, celdas, null, color, 0);
  return (
    <>
    <AvisosTrabajo />
    <EstadoCargaMapa />
    <MapView
      center={q.get('cx') ? aLL(Number(q.get('cx')), Number(q.get('cy'))) : aLL(Math.min(40, LADO / 2), Math.min(40, LADO / 2))} zoom={Number(q.get('zoom') ?? 19)} pitch={Number(q.get('pitch') ?? 55)} bearing={-20}
      baseLayer={q.get("base") ?? BASE_LAYERS.CIUDAD3D} terrain mostrarDosel interactive controles="basicos"
      dibujo={verticesVista} dibujoCerrado dibujoSoloArea={!DIBUJO}
      enDibujo={DIBUJO} arrastrandoTrazo={arrastrando} mostrarRejillaEnGesto
      rejilla={DIBUJO ? null : rejilla} celdasPintadas={DIBUJO ? null : celdasPintadas}
      trazadoRiego={DIBUJO ? null : trazadoRiego}
      parcelaVistaId={q.get('sel') ? 1 : null} parcelaVistaNombre="Milpa de prueba"
      onReady={(m) => { window.__mapa = m; window.__cargaMapa = cargaMapa; }}
      style={{ position: 'absolute', inset: 0 }}
    />
    </>
  );
}
createRoot(document.getElementById('raiz')).render(<StrictMode><IonApp><Detalle /></IonApp></StrictMode>);
