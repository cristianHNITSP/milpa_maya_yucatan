/**
 * Panel de rendimiento del mapa (BETA): Preferencias → Mapa, o `?rendimiento` en la dirección.
 * Usa lo que trae three: `Stats` (cuadros por segundo; tócalo para ver ms por cuadro y memoria) y
 * `lil-gui` (los controles), como en sus ejemplos. Nada de esto sale en la app normal.
 *
 * En reposo el mapa no dibuja (0 cuadros, a propósito). El contador principal («MAPA») cuenta los
 * cuadros DEL MAPA de cada segundo y por eso marca 0 quieto; tócalo para ver FPS, ms y memoria.
 */
import Stats from 'three/addons/libs/stats.module.js'
import GUI from 'three/addons/libs/lil-gui.module.min.js'
import { ajustesVivos, TOPE_ARBOLES } from './viejo/utils/arbolesDatos'
import { alRestablecerRendimiento, enMovimiento, gobierno, restablecerRendimiento } from './gobernador'
import { colorDe } from './motor'

export function montarPanelRendimiento(map) {
  const caja = map.getContainer()
  const gui = new GUI({ container: caja, title: 'Rendimiento (beta)' })
  vestir(gui.domElement)
  // Se recuerda si quedó minimizado (antes se volvía a abrir cada vez que aparecía el mapa).
  const CLAVE_ABIERTO = 'simdes:panel-rendimiento-abierto'
  try { if (localStorage.getItem(CLAVE_ABIERTO) === '0') gui.close() } catch { /* sin almacenamiento */ }
  gui.$title.addEventListener('click', () => { setTimeout(() => { try { localStorage.setItem(CLAVE_ABIERTO, gui._closed ? '0' : '1') } catch { /* sin almacenamiento */ } }, 0) })
  // Sin tapar los botones del mapa (columna derecha) ni la barra de abajo del teléfono: en escritorio
  // arriba a la derecha; en teléfono a la izquierda, bajo el botón del panel. Lo que no quepa, con scroll.
  // Se decide de nuevo al cambiar el tamaño (antes solo al montar: al angostar la ventana se quedaba
  // en su lugar de escritorio, encima de la columna de botones; reportado).
  const TELEFONO = { left: '12px', right: '', top: '72px', width: 'min(245px, calc(100% - 96px))', maxHeight: 'calc(100% - 190px)' }
  // Escritorio: arriba a la derecha (ahí lo quiere el usuario), y su alto termina ANTES de la columna
  // de botones (~330 px de abajo): en ventanas bajas o con F12 abierto se encimaba con ella.
  const ESCRITORIO = { left: '', right: '12px', top: '12px', width: '18rem', maxHeight: 'max(120px, calc(100% - 350px))' }
  Object.assign(gui.domElement.style, { position: 'absolute', overflowY: 'auto', zIndex: 5 })
  let telefono = null
  const acomodar = () => {
    const t = caja.clientWidth < 640
    if (t !== telefono) { telefono = t; Object.assign(gui.domElement.style, t ? TELEFONO : ESCRITORIO) }
  }
  acomodar()
  const alCambiarTamano = new ResizeObserver(acomodar)
  alCambiarTamano.observe(caja)
  // Sin `minHeight`: minimizado queda solo su barra de título (con 120 px quedaba una caja vacía).
  // El contador va DENTRO del panel (suelto, la barra de abajo del teléfono lo tapaba).
  const stats = new Stats()
  Object.assign(stats.dom.style, { position: 'relative', top: 'auto', left: 'auto', margin: '6px 8px', cursor: 'pointer' })
  gui.$children.prepend(stats.dom)
  // Cuadros del mapa en el último segundo, medidos cada medio segundo: quieto marca 0 (el de FPS solo
  // se actualiza cuando hay cuadro, y en reposo se quedaba congelado en el último valor).
  const panelMapa = stats.addPanel(new Stats.Panel('MAPA', colorDe('var(--primary)'), colorDe('color-mix(in srgb, var(--foreground) 6%, var(--popover))')))
  stats.showPanel(stats.dom.children.length - 1)
  const cuadros = []
  // Las lecturas se refrescan desde ESTE reloj (cada medio segundo). Antes iban con `.listen()` de
  // lil-gui, que corre un requestAnimationFrame PROPIO por controlador y para siempre: ~600 llamadas
  // por segundo con el mapa quieto (medido en el Brave del usuario), lo que calentaba el teléfono.
  const refrescar = () => gui.controllersRecursive().forEach((c) => { if (c.object === lee) c.updateDisplay() })
  const reloj = setInterval(() => {
    refrescar()
    const ahora = performance.now()
    while (cuadros.length && ahora - cuadros[0] > 1000) cuadros.shift()
    panelMapa.update(cuadros.length, 130)
    lee.estado = cuadros.length ? 'Moviéndose' : 'Quieto (no dibuja)'
    // Lo que decidió el gobernador (gobernador.js), sin pedir cuadros: se lee cada medio segundo.
    if (dice.textContent !== gobierno.decision) dice.textContent = gobierno.decision
    lee.cuadro = gobierno.cuadroMs ? `${gobierno.cuadroMs} ms (debe ${Math.round(1000 / gobierno.metaFps)})` : 'sin medir'
    lee.cpu = gobierno.cuadroMs ? `${gobierno.cpuMs} ms` : 'sin medir'
    lee.gpu = gobierno.gpuMs == null ? 'no se puede medir' : `${gobierno.gpuMs} ms`
    if (ctl.nitidez !== enMovimiento.escala) { ctl.nitidez = enMovimiento.escala; cNitidez.updateDisplay() }
    if (ctl.resolucion !== map.getPixelRatio()) { ctl.resolucion = map.getPixelRatio(); cResolucion.updateDisplay() }
    if (ctl.auto !== gobierno.automatico) { ctl.auto = gobierno.automatico; cAuto.updateDisplay() }
  }, 500)

  const arboles = () => map.getLayer('arboles-3d')?.implementation
  const renderer = () => arboles()?.renderer // uno solo para todas las capas 3D (rendererCompartido.js)
  const remuestrear = () => map.fire('moveend')

  const lee = { estado: '', cuadro: '', cpu: '', gpu: '', llamadas: 0, triangulos: 0, geometrias: 0, texturas: 0, arboles: 0, tocados: 0 }
  const ctl = {
    tope: map.__fpsTope ?? 0,
    resolucion: map.getPixelRatio(),
    arbolesEnVista: ajustesVivos.topeArboles ?? Math.min(TOPE_ARBOLES, arboles()?._ultimosPuntos?.length || 6000),
    automatico: ajustesVivos.topeArboles == null,
    animar: !arboles()?.sinAnimacion,
  }
  gui.add(ctl, 'tope', { 'Como en Preferencias': 0, '30': 30, '60': 60, '120': 120, 'Sin tope': Infinity }).name('Tope de cuadros')
    .onChange((v) => { map.__fpsTope = v || undefined; map.triggerRepaint() })
  // Calidad al moverse: el gobernador decide solo; mover una perilla lo pasa a «a mano».
  const fCalidad = gui.addFolder('Calidad al moverse')
  ctl.auto = gobierno.automatico
  ctl.nitidez = enMovimiento.escala
  ctl.suavizado = enMovimiento.suavizado
  const cAuto = fCalidad.add(ctl, 'auto').name('Automático').onChange((v) => (v ? map.__gobierno?.automatico() : map.__gobierno?.aMano()))
  // Qué está haciendo el automático y por qué, en una frase a todo lo ancho (antes «Sobra; sube en 1»).
  const dice = Object.assign(document.createElement('p'), { textContent: gobierno.decision })
  Object.assign(dice.style, { margin: '0', padding: '4px var(--padding) 6px', fontSize: '0.75rem', lineHeight: '1.35', color: 'var(--muted-foreground)', whiteSpace: 'normal' })
  fCalidad.$children.prepend(dice)
  fCalidad.add(lee, 'cuadro').name('Cada cuadro tarda').disable()
  fCalidad.add(lee, 'cpu').name('En el procesador').disable()
  fCalidad.add(lee, 'gpu').name('En la gráfica').disable()
  // Árboles, tuberías y cultivos se dibujan más chicos al mover la cámara (mapa/dibujoABaja.js): 1 = nítidos.
  const cNitidez = fCalidad.add(ctl, 'nitidez', 0.2, 1, 0.05).name('Nitidez al moverse')
    .onChange((v) => { map.__gobierno?.aMano(); enMovimiento.escala = v })
  const cResolucion = fCalidad.add(ctl, 'resolucion', 0.5, Math.max(2, window.devicePixelRatio), 0.25).name('Resolución del mapa')
    .onFinishChange((v) => { map.__gobierno?.aMano(); map.setPixelRatio(v) })
  fCalidad.add(ctl, 'suavizado').name('Suavizar al moverse').onChange((v) => { enMovimiento.suavizado = v })

  const fArboles = gui.addFolder('Árboles')
  // Moverlo a mano apaga «Automático» (antes quedaba deshabilitado y no se veía cómo bajarlo).
  let auto = null
  fArboles.add(ctl, 'arbolesEnVista', 500, TOPE_ARBOLES, 250).name('Cuántos en vista')
    .onFinishChange((v) => { ctl.automatico = false; auto?.updateDisplay(); ajustesVivos.topeArboles = v; remuestrear() })
  auto = fArboles.add(ctl, 'automatico').name('Como en Preferencias').onChange((v) => {
    ajustesVivos.topeArboles = v ? null : ctl.arbolesEnVista
    remuestrear()
  })
  fArboles.add(ctl, 'animar').name('Animar al nacer y morir').onChange((v) => { const c = arboles(); if (c) c.sinAnimacion = !v })

  // Capas 3D y edificios: encender y apagar para ver cuánto cuesta cada una.
  // Las 3D se agregan tarde (al cargar sus módulos): la lista se completa cada vez que se abre.
  const fCapas = gui.addFolder('Capas')
  const vis = {}, apagadas = new Set() // las que apagó el panel (Restablecer solo enciende esas)
  const listarCapas = () => {
    // getLayersOrder y no getStyle(): las capas `custom` no se serializan y getStyle() las omite.
    for (const id of map.getLayersOrder()) {
      const l = map.getLayer(id)
      if ((l?.type !== 'custom' && l?.type !== 'fill-extrusion') || id in vis) continue
      vis[l.id] = map.getLayoutProperty(l.id, 'visibility') !== 'none'
      fCapas.add(vis, l.id).onChange((v) => { v ? apagadas.delete(l.id) : apagadas.add(l.id); if (map.getLayer(l.id)) map.setLayoutProperty(l.id, 'visibility', v ? 'visible' : 'none') })
    }
  }
  fCapas.close()
  fCapas.$title.addEventListener('click', listarCapas)

  // Restablecer (también desde Preferencias): lo de gobernador.js más lo que solo vive en este panel.
  const quitarRestablecer = alRestablecerRendimiento(() => {
    delete map.__fpsTope
    ajustesVivos.topeArboles = null
    const c = arboles(); if (c) c.sinAnimacion = false
    for (const id of apagadas) { vis[id] = true; if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'visible') }
    apagadas.clear()
    Object.assign(ctl, { tope: 0, automatico: true, animar: true, auto: gobierno.automatico, nitidez: enMovimiento.escala, suavizado: enMovimiento.suavizado, resolucion: map.getPixelRatio(),
      arbolesEnVista: Math.min(TOPE_ARBOLES, c?._ultimosPuntos?.length || 6000) })
    gui.controllersRecursive().forEach((k) => k.updateDisplay())
    remuestrear()
  })
  // «Restablecer todo» ARRIBA, junto al contador (al final del panel no se veía: reportado).
  const botonRestablecer = gui.add({ restablecer: restablecerRendimiento }, 'restablecer').name('↺ Restablecer todo')
  botonRestablecer.domElement.classList.add('gui-restablecer')
  stats.dom.after(botonRestablecer.domElement)

  // Lectura de cada cuadro (las capas de three; MapLibre no expone las suyas).
  const fLee = gui.addFolder('Lectura (three.js)')
  stats.dom.after(gui.add(lee, 'estado').name('Mapa').disable().domElement) // bajo el contador
  fLee.add(lee, 'llamadas').name('Llamadas a la GPU').disable()
  fLee.add(lee, 'triangulos').name('Triángulos').disable()
  fLee.add(lee, 'geometrias').name('Geometrías').disable()
  fLee.add(lee, 'texturas').name('Texturas').disable()
  fLee.add(lee, 'arboles').name('Árboles dibujados').disable()
  fLee.add(lee, 'tocados').name('Árboles reescritos (último)').disable()
  if (telefono) fLee.close()

  let r = null
  const alDibujar = () => {
    cuadros.push(performance.now())
    stats.update()
    const actual = renderer()
    if (actual !== r) { if (r) r.info.autoReset = true; r = actual; if (r) r.info.autoReset = false }
    if (r) {
      lee.llamadas = r.info.render.calls; lee.triangulos = r.info.render.triangles
      lee.geometrias = r.info.memory.geometries; lee.texturas = r.info.memory.textures
      r.info.reset() // suma de todas las capas en ESTE cuadro
    }
    const c = arboles()
    lee.arboles = c?._lugares?.porClave.size ?? 0
    lee.tocados = c?.__conteo?.tocados ?? 0
  }
  map.on('render', alDibujar)

  return () => {
    alCambiarTamano.disconnect()
    quitarRestablecer()
    map.off('render', alDibujar)
    clearInterval(reloj)
    if (r) r.info.autoReset = true
    delete map.__fpsTope
    ajustesVivos.topeArboles = null
    map.__gobierno?.automatico() // lo fijado a mano no sobrevive al panel
    gui.destroy()
    stats.dom.remove()
  }
}

/** lil-gui con los colores del tema (claro y oscuro siguen solos: son variables). lil-gui declara sus
 *  variables en CADA `.lil-gui` (también en las carpetas): por eso va una hoja con más peso, no estilo en línea. */
const TEMA = `.lil-gui.gui-tema, .lil-gui.gui-tema .lil-gui {
  --background-color: var(--popover); --text-color: var(--foreground);
  --title-background-color: color-mix(in srgb, var(--foreground) 6%, var(--popover)); --title-text-color: var(--foreground);
  --widget-color: color-mix(in srgb, var(--foreground) 9%, var(--popover)); --hover-color: color-mix(in srgb, var(--foreground) 14%, var(--popover));
  --focus-color: var(--ring); --number-color: var(--foreground); --string-color: var(--muted-foreground);
  --font-family: var(--font-sans); --font-size: 0.75rem; --input-font-size: 0.75rem;
  --widget-height: 1.6rem; --title-height: 1.9rem; --padding: 0.4rem; --spacing: 0.3rem;
  --widget-border-radius: 0.5rem; --name-width: 44%; --slider-knob-width: 3px; --checkbox-size: 1.1rem;
}
.lil-gui.gui-tema.root { scrollbar-gutter: stable; scrollbar-width: thin; border-radius: 1rem; border: 1px solid var(--border); overflow-x: hidden;
  box-shadow: 0 8px 24px -12px color-mix(in srgb, var(--foreground) 30%, transparent); }
.lil-gui.gui-tema .title { font-weight: 500; }
.lil-gui.gui-tema .gui-restablecer button { background: color-mix(in srgb, var(--primary) 14%, var(--popover)); color: var(--primary); font-weight: 500; }
.lil-gui.gui-tema input:disabled { opacity: 1; color: var(--muted-foreground); }
.lil-gui.gui-tema .controller.disabled { opacity: 1; }
.lil-gui.gui-tema .controller.disabled .name { color: var(--muted-foreground); }`
function vestir(el) {
  if (!document.getElementById('gui-tema')) document.head.append(Object.assign(document.createElement('style'), { id: 'gui-tema', textContent: TEMA }))
  el.classList.add('gui-tema')
}
