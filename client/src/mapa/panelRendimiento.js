/**
 * Panel de rendimiento del mapa (BETA): Preferencias → Mapa, o `?rendimiento` en la dirección.
 * Usa lo que trae three: `Stats` (cuadros por segundo; tócalo para ver ms por cuadro y memoria) y
 * `lil-gui` (los controles), como en sus ejemplos. Nada de esto sale en la app normal.
 *
 * En reposo el mapa no dibuja (0 cuadros, a propósito). El contador principal («MAPA») cuenta los
 * cuadros DEL MAPA de cada segundo y por eso marca 0 quieto; tócalo para ver FPS, ms y memoria.
 *
 * También sirve al mapa BÁSICO (Leaflet, sin WebGL: MapaBasico.jsx), que pasa su mapa de Leaflet: ahí
 * solo van la pastilla, el contador (los cuadros que Leaflet mueve al arrastrar o hacer zoom) y la RAM;
 * lo de MapLibre y three (calidad, árboles, capas, lectura de la GPU) no existe y no se monta.
 */
import Stats from 'three/addons/libs/stats.module.js'
import GUI from 'three/addons/libs/lil-gui.module.min.js'
import { ajustesVivos, TOPE_ARBOLES } from './viejo/utils/arbolesDatos'
import { alRestablecerRendimiento, enMovimiento, gobierno, restablecerRendimiento } from './gobernador'
import { colorDe } from './motor'
import { filasEquipo } from '@/lib/equipo'
import { ARBOLES_DENSIDAD, obtenerPreferencias } from '@/lib/preferencias'
import { PARTIDA, holgura } from './recursos'
import { lectura3d } from './lectura3d'

/** Cuánta RAM usa la página, en llano. Solo Chromium (Chrome, Android, Brave, Edge) la da, y solo la de
 *  JavaScript: lo de la tarjeta gráfica (teselas, árboles) no lo expone ningún navegador. Safari, nada. */
function memoria() {
  const m = performance.memory
  const aparato = navigator.deviceMemory ? `; el aparato tiene ~${navigator.deviceMemory} GB` : ''
  if (!m?.usedJSHeapSize) return `No disponible en este navegador${aparato}`
  const mb = (b) => Math.round(b / 1048576)
  return `${mb(m.usedJSHeapSize)} MB en uso de ${mb(m.jsHeapSizeLimit)} MB${aparato}`
}

export function montarPanelRendimiento(map) {
  const basico = typeof map.getLayer !== 'function' // Leaflet (mapa básico) y no MapLibre
  // En el básico, fuera del contenedor de Leaflet: dentro quedaba bajo sus capas (z 200 a 1000).
  const caja = basico ? map.getContainer().parentElement : map.getContainer()
  const gui = new GUI({ container: caja, title: 'Rendimiento (beta)' })
  vestir(gui.domElement)
  // Minimizado es una PASTILLA (ícono y cuadros por segundo del mapa), no una barra de 18rem: el
  // título lleva las dos cosas y el CSS de abajo esconde el nombre cuando está cerrado.
  const cps = Object.assign(document.createElement('span'), { className: 'gui-cps', textContent: '0' })
  // Y la RAM en uso (pedido: «que la pastillita diga FPS y uso de RAM»). Solo Chromium la da; sin ella no sale.
  const ramPastilla = Object.assign(document.createElement('span'), { className: 'gui-ram', hidden: !performance.memory?.usedJSHeapSize })
  // La carga del equipo (Compute Pressure API: Chrome, Edge y Brave de escritorio y Android; no iOS).
  // Los navegadores NO dan la temperatura: esto es lo más cercano, y sin la API no se muestra nada.
  const punto = Object.assign(document.createElement('span'), { className: 'gui-carga-punto', hidden: true })
  gui.$title.replaceChildren(ICONO.content.cloneNode(true), Object.assign(document.createElement('span'), { className: 'gui-nombre', textContent: 'Rendimiento (beta)' }), cps, ramPastilla, punto)
  const carga = Object.assign(document.createElement('p'), { className: 'gui-carga', hidden: true })
  const rotular = () => gui.$title.setAttribute('aria-label', `Rendimiento del mapa: ${cps.textContent} cuadros por segundo${ramPastilla.hidden ? '' : `, ${ramPastilla.textContent} de memoria`}${carga.hidden ? '' : `. ${carga.textContent}`}. ${gui._closed ? 'Abrir' : 'Minimizar'}`)
  let presion = null
  if (typeof window.PressureObserver === 'function') {
    try {
      presion = new window.PressureObserver((registros) => {
        const estado = registros.at(-1)?.state
        if (!NIVEL_CARGA[estado]) return
        carga.textContent = `Carga del equipo: ${NIVEL_CARGA[estado]}`
        carga.dataset.estado = punto.dataset.estado = estado
        carga.hidden = punto.hidden = false
        punto.title = carga.textContent
        rotular()
      })
      presion.observe('cpu', { sampleInterval: 2000 }).catch(() => { presion = null }) // sin permiso (iframe) o sin sensor
    } catch { presion = null }
  }
  rotular()
  // Se recuerda si quedó minimizado (antes se volvía a abrir cada vez que aparecía el mapa).
  const CLAVE_ABIERTO = 'simdes:panel-rendimiento-abierto'
  try { if (localStorage.getItem(CLAVE_ABIERTO) === '0') gui.close() } catch { /* sin almacenamiento */ }
  // En el teléfono, abierto es una hoja ACOTADA (con scroll) y se cierra tocando fuera: este fondo
  // transparente atrapa ese toque (si no, el toque también marcaba una esquina en el asistente).
  const fondo = Object.assign(document.createElement('div'), { className: 'gui-fondo', hidden: true })
  fondo.addEventListener('click', () => alternar(false))
  caja.append(fondo)
  // Abrir y plegar es LÍQUIDO desde la pastilla: el menú nace del sitio y del tamaño de la pastilla
  // (un recorte que crece, con el resorte de la app) y al plegarse vuelve a ella. Se toma el clic
  // antes que lil-gui (captura) para que su despliegue seco no compita.
  // Asistente en el teléfono: la hoja del paso (z 20, en la misma capa transformada que el mapa) tapaba
  // el menú abierto. Abierto sube a la raíz del asistente (encima de la hoja); minimizado vuelve al mapa.
  // Las coordenadas no cambian: en el teléfono el mapa del asistente ocupa toda la pantalla.
  const dialogo = caja.closest('[role="dialog"][aria-label="Nueva parcela"]')
  // Minimizado, en el mapa grande, la pastilla vive en el HUD líquido de su vista (vistas/Mapa.jsx deja
  // el hueco `data-hueco-rendimiento`): así se funde con el botón del panel y con el consejo de Hojita
  // en vez de quedar debajo de ellos (reportado: el consejo se le encimaba). Abierto vuelve al mapa.
  // En el asistente de la computadora también: su hueco va junto a la leyenda (si no, caía encima de ella).
  const hueco = () => (dialogo && telefono ? null : caja.closest('[data-vista-mapa]')?.querySelector('[data-hueco-rendimiento]') ?? null)
  const abiertoEn = () => (telefono && dialogo ? dialogo : caja)
  const subir = () => { const a = abiertoEn(); if (gui.domElement.parentElement !== a) a.append(gui.domElement) }
  const bajar = () => { const a = hueco() ?? caja; if (gui.domElement.parentElement !== a) a.append(gui.domElement) }
  let anim = null, quiere = !gui._closed // a dónde va (abierto o no), aunque la animación siga en curso
  const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('sin-movimiento')
  const alternar = (abrir = !quiere) => {
    if (abrir === quiere) return
    quiere = abrir
    anim?.cancel(); anim = null
    const el = gui.domElement
    const antes = el.getBoundingClientRect()
    if (abrir) subir()
    gui.open(abrir)
    fondo.hidden = !(abrir && telefono)
    rotular()
    try { localStorage.setItem(CLAVE_ABIERTO, abrir ? '1' : '0') } catch { /* sin almacenamiento */ }
    // Las piezas del mapa que se encimen con el menu ceden (el consejo de Hojita se guarda): lo nuevo gana.
    if (abrir) caja.dispatchEvent(new CustomEvent('simdes:pieza-abre', { bubbles: true, detail: el.getBoundingClientRect() }))
    if (quieto()) { if (!abrir) bajar(); return }
    // Al plegarse, la pastilla se mide YA en su hueco (donde va a quedar); se recoge en el mapa.
    const enHueco = !abrir && hueco()
    if (enHueco) bajar()
    const despues = el.getBoundingClientRect()
    const pastilla = abrir ? antes : despues, menu = abrir ? despues : antes
    if (enHueco) subir()
    if (!abrir) gui.open(true) // se queda abierto mientras se recoge
    const L = Math.min(Math.max(pastilla.left - menu.left, 0), Math.max(0, menu.width - pastilla.width))
    const enPastilla = { transform: `translate(${pastilla.left - menu.left - L}px, ${pastilla.top - menu.top}px)`, clipPath: `inset(0px ${Math.max(0, menu.width - pastilla.width - L)}px ${Math.max(0, menu.height - pastilla.height)}px ${L}px round ${pastilla.height / 2}px)` }
    const entero = { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 16px)' }
    anim = el.animate(abrir ? [enPastilla, entero] : [entero, enPastilla], abrir
      ? { duration: 560, easing: getComputedStyle(document.documentElement).getPropertyValue('--resorte').trim() || 'ease-out' }
      : { duration: 260, easing: 'cubic-bezier(0.5, 0, 0.75, 0)' })
    anim.onfinish = () => { anim = null; if (!abrir) { gui.close(); bajar(); rotular() } }
    // Solo el CONTENEDOR crece (como gota, desde la pastilla); lo de adentro no se escala: aparece con
    // un fundido corto cuando el contenedor ya casi llegó, y al plegarse se va primero.
    gui.$children.animate(abrir ? [{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: 0.45 }, { opacity: 0 }], { duration: abrir ? 560 : 260, easing: 'ease-out' })
  }
  gui.domElement.addEventListener('click', (e) => { if (gui.$title.contains(e.target)) { e.stopPropagation(); alternar() } }, true)
  // Tocar FUERA lo cierra en el teléfono, también sobre lo que no es el mapa (la hoja del asistente).
  const tocarFuera = (e) => { if (telefono && quiere && !gui.domElement.contains(e.target)) alternar(false) }
  document.addEventListener('pointerdown', tocarFuera, true)
  // Sin tapar los botones del mapa (columna derecha) ni la barra de abajo del teléfono: en escritorio
  // arriba a la derecha; en teléfono a la izquierda, bajo el botón del panel. Lo que no quepa, con scroll.
  // Se decide de nuevo al cambiar el tamaño (antes solo al montar: al angostar la ventana se quedaba
  // en su lugar de escritorio, encima de la columna de botones; reportado).
  const TELEFONO = { left: '12px', right: '', top: '72px', bottom: '', width: 'min(280px, calc(100% - 96px))', maxHeight: 'min(55%, calc(100% - 190px))' }
  // Escritorio: ARRIBA a la derecha (donde lo quiere el usuario) salvo que ahí viva una Hojita (el asistente:
  // marcar mecates, trazar); entonces ABAJO a la izquierda, sobre «Créditos» y «Cada cuadro». Lo decide solo
  // (`esquinaLibre`), mirando a Hojita y no a su consejo: Hojita no se mueve, su consejo sí, y seguirlo lo
  // hacía saltar a cada rato (reportado).
  const ESCRITORIO = { left: '', right: '12px', top: '12px', bottom: '', width: '18rem', maxHeight: 'max(120px, calc(100% - 350px))' }
  // Angosto con su hueco a la DERECHA (el mapa de la computadora en una ventana chica): abre bajo la
  // pastilla, a la derecha; a la izquierda quedaba debajo del panel del mapa.
  const TELEFONO_DERECHA = { ...TELEFONO, left: '', right: '12px' }
  const huecoADerecha = () => { const h = hueco()?.getBoundingClientRect(), c = caja.getBoundingClientRect(); return Boolean(h) && h.left > c.left + c.width / 2 }
  const ESCRITORIO_ABAJO = { left: '12px', right: '', top: '', bottom: '56px', width: '18rem', maxHeight: 'min(60%, calc(100% - 140px))' }
  // ¿Hay una Hojita en la esquina de arriba a la derecha de este mapa? (su figura, no su tarjeta)
  const hojitaArribaDerecha = () => {
    const c = caja.getBoundingClientRect()
    return [...document.querySelectorAll('[data-hojita-consejo] [data-gota], [data-hojita-consejo] > :first-child')].some((h) => {
      const r = h.getBoundingClientRect()
      return r.width > 0 && r.left > c.left + c.width / 2 && r.top < c.top + 160 && r.bottom > c.top && r.right <= c.right + 4
    })
  }
  Object.assign(gui.domElement.style, { position: 'absolute', overflowY: 'auto', zIndex: 'var(--z-panel)' })
  let telefono = null, lugar = null, pendiente = null
  const acomodar = () => {
    const t = caja.clientWidth < 640
    const quiere = t ? (huecoADerecha() ? 'telefono-derecha' : 'telefono') : hojitaArribaDerecha() ? 'abajo' : 'arriba'
    // Dos lecturas iguales seguidas antes de moverse (mientras entra la Hojita no hay un vaivén).
    if (quiere !== lugar && lugar != null && quiere !== pendiente) { pendiente = quiere; return }
    pendiente = null
    if (quiere === lugar) return
    lugar = quiere
    Object.assign(gui.domElement.style, { telefono: TELEFONO, 'telefono-derecha': TELEFONO_DERECHA, abajo: ESCRITORIO_ABAJO, arriba: ESCRITORIO }[quiere])
    if (t !== telefono) { telefono = t; gui.domElement.classList.toggle('gui-telefono', t); fondo.hidden = !(t && !gui._closed) }
  }
  acomodar()
  if (gui._closed) bajar(); else subir()
  const alCambiarTamano = new ResizeObserver(acomodar)
  alCambiarTamano.observe(caja)
  // Sin `minHeight`: minimizado queda solo su barra de título (con 120 px quedaba una caja vacía).
  // El contador va DENTRO del panel (suelto, la barra de abajo del teléfono lo tapaba).
  const stats = new Stats()
  Object.assign(stats.dom.style, { position: 'relative', top: 'auto', left: 'auto', margin: '6px 8px', cursor: 'pointer' })
  gui.$children.prepend(stats.dom)
  stats.dom.after(carga)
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
    acomodar() // la esquina, viva: si aparece o se va una Hojita en la de arriba a la derecha
    // Su hueco puede cambiar (el mapa pasa de teléfono a computadora y React rehace el HUD con la
    // pastilla dentro): vuelve a su casa.
    if (!anim) { if (quiere) subir(); else bajar() }
    refrescar()
    const ahora = performance.now()
    while (cuadros.length && ahora - cuadros[0] > 1000) cuadros.shift()
    panelMapa.update(cuadros.length, 130)
    if (cps.textContent !== String(cuadros.length)) { cps.textContent = cuadros.length; rotular() }
    lee.estado = cuadros.length ? 'Moviéndose' : 'Quieto (no dibuja)'
    lee.ram = memoria()
    if (!ramPastilla.hidden) { const mb = `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB`; if (ramPastilla.textContent !== mb) { ramPastilla.textContent = mb; rotular() } }
    if (basico) return
    // «X de Y»: lo dibujado y el TECHO del preset (o el cupo a mano); la carga baja desde ese techo.
    const techo = ajustesVivos.topeArboles ?? ARBOLES_DENSIDAD[obtenerPreferencias().mapaArboles] ?? ARBOLES_DENSIDAD.normal
    lee.arbolesCpu = `${(arboles()?._lugares?.porClave.size ?? 0).toLocaleString('es-MX')} de ${techo.toLocaleString('es-MX')}${gobierno.arboles < 1 && ajustesVivos.topeArboles == null ? `, al ${Math.round(gobierno.arboles * 100)} % por la carga` : ''}`
    // Lo que decidió el gobernador (gobernador.js), sin pedir cuadros: se lee cada medio segundo.
    if (dice.textContent !== gobierno.decision) dice.textContent = gobierno.decision
    const h = holgura()
    lee.holgura = `${Math.round(h * 100)} % (partió de ${Math.round(PARTIDA * 100)} %)${h < 0.5 ? ': va justo, el agua y el viento duermen quietos' : ''}`
    lee.detalle = gobierno.detalle < 1 ? `${Math.round(gobierno.detalle * 100)} % (los modelos simples llegan antes)` : 'Completo'
    lee.ritmo = gobierno.ritmo < 1 ? `${Math.round(gobierno.ritmo * 100)} % (nubes, lluvia, agua y viento más despacio)` : 'Normal'
    lee.cuadro = gobierno.cuadroMs ? `${gobierno.cuadroMs} ms (debe ${Math.round(1000 / gobierno.metaFps)})` : 'sin medir'
    lee.cpu = gobierno.cuadroMs ? `${gobierno.cpuMs} ms` : 'sin medir'
    lee.gpu = gobierno.gpuMs == null ? 'no se puede medir' : `${gobierno.gpuMs} ms`
    if (ctl.nitidez !== enMovimiento.escala) { ctl.nitidez = enMovimiento.escala; cNitidez.updateDisplay() }
    if (ctl.resolucion !== map.getPixelRatio()) { ctl.resolucion = map.getPixelRatio(); cResolucion.updateDisplay() }
    if (ctl.auto !== gobierno.automatico) { ctl.auto = gobierno.automatico; cAuto.updateDisplay() }
  }, 500)

  const arboles = () => map.getLayer?.('arboles-3d')?.implementation
  const lee = { estado: '', ram: '', holgura: '', detalle: '', ritmo: '', arbolesCpu: '', cuadro: '', cpu: '', gpu: '', llamadas: 0, triangulos: 0, geometrias: 0, texturas: 0, arboles: 0, tocados: 0 }
  // Lo de MapLibre y three (en el básico no hay): controles de calidad, árboles, capas y lectura de la GPU.
  const { ctl, dice, cNitidez, cResolucion, cAuto, quitarRestablecer } = basico ? {} : controlesMapLibre()
  function controlesMapLibre() {
    const remuestrear = () => map.fire('moveend')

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
    // Holgura del equipo (recursos.js): de dónde partió (lo informado) y la de ahora (la mediana de lo medido).
    fCalidad.add(lee, 'holgura').name('Holgura del equipo').disable()
    fCalidad.add(lee, 'detalle').name('Detalle de los modelos').disable()
    fCalidad.add(lee, 'ritmo').name('Ritmo de las animaciones').disable()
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
    // Qué sabe la app de ESTE equipo (lib/equipo.js): lo que el navegador no da sale como «no se sabe» (y se
    // trata como el peor caso). Plegado: es para consultar, no para mirar todo el tiempo.
    const fEquipo = gui.addFolder('Este equipo')
    const equipo = Object.fromEntries(filasEquipo())
    for (const k of Object.keys(equipo)) fEquipo.add(equipo, k).name(k).disable()
    fEquipo.close()

    const fLee = gui.addFolder('Lectura (three.js)')
    fLee.add(lee, 'llamadas').name('Llamadas a la GPU').disable()
    fLee.add(lee, 'triangulos').name('Triángulos').disable()
    fLee.add(lee, 'geometrias').name('Geometrías').disable()
    fLee.add(lee, 'texturas').name('Texturas').disable()
    fLee.add(lee, 'arboles').name('Árboles dibujados').disable()
    fLee.add(lee, 'tocados').name('Árboles reescritos (último)').disable()
    if (telefono) fLee.close()
    return { ctl, dice, cNitidez, cResolucion, cAuto, quitarRestablecer }
  }
  // Mapa y RAM en claro (pedido), bajo el contador; en los dos mapas.
  const cEstado = gui.add(lee, 'estado').name('Mapa').disable()
  stats.dom.after(cEstado.domElement)
  const cRam = gui.add(lee, 'ram').name('Memoria (RAM)').disable()
  cEstado.domElement.after(cRam.domElement)
  if (!basico) cRam.domElement.after(gui.add(lee, 'arbolesCpu').name('Árboles en vista').disable().domElement)

  // Lo de three lo lee lectura3d.js (un solo oyente por mapa, compartido con la telemetría); aquí solo se copia.
  const tres = basico ? null : lectura3d(map)
  const alDibujar = () => {
    cuadros.push(performance.now())
    stats.update()
    if (tres) { lee.llamadas = tres.llamadas; lee.triangulos = tres.triangulos; lee.geometrias = tres.geometrias; lee.texturas = tres.texturas }
    const c = arboles()
    lee.arboles = c?._lugares?.porClave.size ?? 0
    lee.tocados = c?.__conteo?.tocados ?? 0
  }
  // Leaflet no tiene «render»: cuenta cada paso que mueve el mapa (arrastrar, inercia, volar).
  const EVENTO = basico ? 'move zoom' : 'render'
  map.on(EVENTO, alDibujar)

  return () => {
    alCambiarTamano.disconnect()
    presion?.disconnect()
    document.removeEventListener('pointerdown', tocarFuera, true)
    anim?.cancel()
    fondo.remove()
    quitarRestablecer?.()
    map.off(EVENTO, alDibujar)
    clearInterval(reloj)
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
.lil-gui.gui-tema.root { scrollbar-gutter: stable; border-radius: 1rem; border: 1px solid var(--border); overflow-x: hidden;
  box-shadow: 0 8px 24px -12px color-mix(in srgb, var(--foreground) 30%, transparent); }
.lil-gui.gui-tema .title { font-weight: 500; }
.lil-gui.gui-tema .gui-restablecer button { background: color-mix(in srgb, var(--primary) 14%, var(--popover)); color: var(--primary); font-weight: 500; }
.lil-gui.gui-tema input:disabled { opacity: 1; color: var(--muted-foreground); }
.lil-gui.gui-tema .controller.disabled { opacity: 1; }
.lil-gui.gui-tema .controller.disabled .name { color: var(--muted-foreground); }
/* Minimizado: una pastilla con el ícono y los cuadros por segundo; el nombre y la flecha, solo abierto.
   De la familia de los botones redondos de al lado: 40 px de alto, su fondo, filo y sombra. */
.lil-gui.gui-tema.root > .title { display: flex; align-items: center; gap: 0.375rem; }
.lil-gui.gui-tema.root > .title::before { display: none; }
.lil-gui.gui-tema .gui-icono { width: 0.875rem; height: 0.875rem; flex-shrink: 0; color: var(--primary); }
.lil-gui.gui-tema .gui-nombre { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lil-gui.gui-tema .gui-cps { font-variant-numeric: tabular-nums; font-weight: 600; display: inline-block; min-width: 3ch; text-align: end; }
.lil-gui.gui-tema .gui-cps::after { content: ' FPS'; font-weight: 400; color: var(--muted-foreground); }
.lil-gui.gui-tema .gui-ram { font-variant-numeric: tabular-nums; font-weight: 600; margin-inline-start: 0.5em; display: inline-block; min-width: 7ch; text-align: end; }
.lil-gui.gui-tema .gui-ram::after { content: ' RAM'; font-weight: 400; color: var(--muted-foreground); }
/* scrollbar-gutter: la raíz abierta reserva el hueco de la barra; cerrada no desplaza y dejaba el resaltado del título 12 px corto a la derecha. */
.lil-gui.gui-tema.root.closed { width: auto !important; max-height: none !important; overflow: hidden !important; scrollbar-gutter: auto; border-radius: 999px;
  background: var(--card); border-color: var(--border); box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1); }
.lil-gui.gui-tema.root.closed > .title { --title-height: calc(2.5rem - 2px); line-height: var(--title-height); padding: 0 0.875rem 0 0.75rem; background: transparent; font-size: 0.8125rem; border-radius: inherit; transition: background-color 0.12s, opacity 0.12s; }
.lil-gui.gui-tema.root.closed > .title:hover { background: var(--accent); opacity: 1; }
.lil-gui.gui-tema.root.closed .gui-nombre { display: none; }
/* En el asistente los botones son de vidrio (np-vidrio, index.css): la pastilla también. */
/* Mapa grande en el teléfono: minimizada va EN la fila de arriba, junto al botón del panel lateral
   (20 + 44 + 8 px), con su misma altura (44). El asistente la pone en su propia fila (index.css). */
.lil-gui.gui-tema.root.closed.gui-telefono { left: 72px !important; top: 12px !important; }
.lil-gui.gui-tema.root.closed.gui-telefono > .title { --title-height: calc(2.75rem - 2px); }
[aria-label='Nueva parcela'] .lil-gui.gui-tema.root.closed > .title { --title-height: calc(2.5rem - 2px); }
[aria-label='Nueva parcela'] .lil-gui.gui-tema.root.closed { background: var(--np-vidrio); border-color: var(--np-vidrio-filo);
  box-shadow: inset 0 1px 0 var(--np-vidrio-luz), 0 8px 20px -10px rgb(0 0 0 / 0.45); }
[aria-label='Nueva parcela'] .lil-gui.gui-tema.root.closed > .title:hover { background: var(--np-vidrio-hover); }
/* La carga del equipo: un punto de color en la pastilla y una línea en el menú. */
.lil-gui.gui-tema .gui-carga-punto { width: 0.5rem; height: 0.5rem; border-radius: 999px; flex-shrink: 0; background: var(--carga); }
.lil-gui.gui-tema .gui-carga { display: flex; align-items: center; gap: 0.375rem; margin: 0 var(--padding) 4px; padding: 0.25rem 0.5rem; border-radius: 0.5rem; font-size: 0.75rem;
  background: color-mix(in srgb, var(--carga) 14%, transparent); color: var(--foreground); }
.lil-gui.gui-tema .gui-carga::before { content: ''; width: 0.5rem; height: 0.5rem; border-radius: 999px; background: var(--carga); }
.lil-gui.gui-tema .gui-carga[hidden], .lil-gui.gui-tema .gui-carga-punto[hidden] { display: none; }
.lil-gui.gui-tema [data-estado='nominal'] { --carga: var(--success); }
.lil-gui.gui-tema [data-estado='fair'] { --carga: color-mix(in srgb, var(--success) 50%, var(--warning)); }
.lil-gui.gui-tema [data-estado='serious'] { --carga: var(--warning); }
.lil-gui.gui-tema [data-estado='critical'] { --carga: var(--destructive); }
/* En el hueco del HUD del mapa (vistas/Mapa.jsx) va en su fila, no en una esquina del mapa. */
[data-hueco-rendimiento] > .lil-gui.gui-tema.root.closed { position: relative !important; inset: auto !important; width: fit-content !important; max-width: 100%; }
/* Sin sitio (teléfono con la letra grande): se van las ETIQUETAS («FPS», « RAM») y el ícono, nunca los números.
   Antes se escondía la RAM entera bajo 13rem: el hueco cambia de ancho con Hojita, el botón del panel y la letra,
   y la RAM salía y se iba sola entre el mapa y el asistente (reportado). */
@container (max-width: 13rem) { [data-hueco-rendimiento] .lil-gui.gui-tema :is(.gui-cps, .gui-ram)::after { content: ''; }
  [data-hueco-rendimiento] .lil-gui.gui-tema .gui-ram { min-width: 0; }
  [data-hueco-rendimiento] .lil-gui.gui-tema .gui-cps::after { content: ' fps'; } }
@container (max-width: 9rem) { [data-hueco-rendimiento] .lil-gui.gui-tema .gui-icono { display: none; } }
.gui-fondo { position: absolute; inset: 0; z-index: 4; }
.gui-fondo[hidden] { display: none; }`
// Los estados de la Compute Pressure API, como los lee la persona.
const NIVEL_CARGA = { nominal: 'normal', fair: 'media', serious: 'alta', critical: 'crítica' }
// El ícono de «velocímetro» (lucide gauge), en el color primario.
const ICONO = Object.assign(document.createElement('template'), { innerHTML: '<svg class="gui-icono" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/></svg>' })
function vestir(el) {
  if (!document.getElementById('gui-tema')) document.head.append(Object.assign(document.createElement('style'), { id: 'gui-tema', textContent: TEMA }))
  el.classList.add('gui-tema')
}
