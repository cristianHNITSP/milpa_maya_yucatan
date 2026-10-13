// La columna de controles del mapa NUNCA se sale de su sitio: lo que no cabe
// se recoge en un botón «más» (tres rayas) arriba de la columna, y al tocarlo
// se abre a su lado un panel con esos mismos controles.
//
// Con la letra grande (140 %), el teléfono tumbado o la barra del navegador
// abajo, la columna subía bajo «Marcar» y la bombilla quedaba escondida; con
// dos columnas, la segunda la tapaba la leyenda (reportado con capturas:
// "básicamente súper roto"). El usuario prefirió agrupar a esconder a medias:
// "no tengo problema si quitas elementos o los reúnes con tres rayas".
//
//   · Se MIDE el sitio real (el tope de la columna contra el borde de arriba
//     del mapa más `--hub-reserva-arriba`), no se calcula: cambia con la
//     letra, el giro y la barra del navegador.
//   · Se van primero los que menos se usan mientras se mira el mapa
//     (`CANDIDATOS`, en orden); el zoom y «mi ubicación» solo como último
//     recurso. La bombilla de consejos no se va nunca.
//   · Son los MISMOS controles, movidos al panel: siguen funcionando igual
//     (MapLibre y React no dependen de dónde esté su caja).
//   · Vuelven a la columna en cuanto cabe el último que se fue (con un
//     margen, para que no titubeen en el límite).
import { animacionesActivas } from './movimiento';
import { abrirTarjetaHud } from './tarjetasHud';

// En el orden en que se van al panel (el primero, el primero en irse).
const CANDIDATOS = [
    'base-layer-ctrl', // foto / mapa / gráficas: tres botones de alto
    'tutorial-ctrl',
    'banderas-ctrl',
    'filtro-capas-ctrl',
    'buscador-ctrl',
    'parcelas-ctrl',
    'raster-ctrl',
    'dosel-ctrl',
];
// Si ni así cabe (teléfono tumbado con las barras del navegador: ~285 px de
// alto; o la tarjeta de consejos abierta encima), se recogen también «mi
// ubicación» y el zoom, los ÚLTIMOS y solo mientras haga falta: con el dedo,
// acercar con dos dedos sigue a mano. Lo que no se recogía quedaba cortado
// bajo «Marcar», el botón de tres rayas incluido (reportado con captura).
const ULTIMO_RECURSO = [
    'maplibregl-ctrl:has(> .maplibregl-ctrl-geolocate)',
    'maplibregl-ctrl:has(> .maplibregl-ctrl-zoom-in)',
];
// Para no titubear en el límite: vuelve solo si sobra esto además de su alto.
const HOLGURA = 6;

const TRES_RAYAS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';

// El margen que MapLibre pone a cada control de esta esquina (abajo).
const MARGEN = 10;
// Lo que ocupa en la columna: su alto NATURAL y su margen. No su caja de
// ahora: un control que acaba de aparecer crece con su animación
// (utils/hubAnimado.js) y medido a medias "cabía"; se veía un instante y
// luego saltaba al panel (medido).
const altoFuera = (el) => Math.max(el.scrollHeight, el.offsetHeight) + MARGEN;
const enColumna = (el) => !el.classList.contains('hub-fantasma') && getComputedStyle(el).display !== 'none';

// ── Que se VEA a dónde va cada control (pedido: "todo debe tener animación")
const VUELO_MS = 300;
const HUECO_MS = 260;
const SUAVE = 'cubic-bezier(0.22, 0.61, 0.36, 1)';
const REBOTE = 'cubic-bezier(0.34, 1.3, 0.64, 1)';
const centro = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

// El hueco que deja en la columna se CIERRA suave (un relleno con su alto que
// encoge), en vez de que los de abajo salten. `hub-fantasma`: ni hubAnimado
// ni el cálculo de sitio lo cuentan.
function cerrarHueco(esquina, el) {
    const relleno = document.createElement('div');
    relleno.className = 'maplibregl-ctrl hub-fantasma';
    relleno.setAttribute('aria-hidden', 'true');
    relleno.style.order = getComputedStyle(el).order;
    relleno.style.height = `${el.offsetHeight}px`;
    relleno.style.pointerEvents = 'none';
    esquina.append(relleno);
    const a = relleno.animate([{ height: `${el.offsetHeight}px` }, { height: '0px', marginBottom: '0px' }],
        { duration: HUECO_MS, easing: SUAVE, fill: 'forwards' });
    a.onfinish = () => relleno.remove();
    a.oncancel = () => relleno.remove();
}

// Una copia del control vuela desde donde estaba hasta el botón y se encoge en
// él (el control de verdad ya está en el panel, escondido).
function volarHacia(cont, el, desde, hasta) {
    const c = cont.getBoundingClientRect();
    const copia = el.cloneNode(true);
    copia.removeAttribute('id');
    copia.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    copia.classList.add('hub-viajero');
    copia.setAttribute('aria-hidden', 'true');
    Object.assign(copia.style, {
        position: 'absolute', left: `${desde.left - c.left}px`, top: `${desde.top - c.top}px`,
        width: `${desde.width}px`, height: `${desde.height}px`, margin: '0', zIndex: '3', pointerEvents: 'none',
    });
    cont.append(copia);
    const a = centro(desde);
    const b = centro(hasta);
    const v = copia.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) scale(0.35)`, opacity: 0 },
    ], { duration: VUELO_MS, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' });
    v.onfinish = () => copia.remove();
    v.oncancel = () => copia.remove();
}

// De vuelta: sale del botón creciendo hasta su sitio, y su hueco se abre.
function volarDesde(el, desde) {
    const r = el.getBoundingClientRect();
    const a = centro(desde);
    const b = centro(r);
    el.animate([{ height: '0px', marginBottom: '0px' }, { height: `${el.offsetHeight}px` }],
        { duration: HUECO_MS, easing: SUAVE });
    el.animate([
        { transform: `translate(${a.x - b.x}px, ${a.y - b.y}px) scale(0.35)`, opacity: 0 },
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
    ], { duration: VUELO_MS + 60, easing: REBOTE });
}


/** Vigila la columna de abajo a la derecha del mapa. Devuelve con qué parar. */
export function vigilarDesborde(map) {
    const cont = map.getContainer();
    const esquina = cont.querySelector('.maplibregl-ctrl-bottom-right');
    if (!esquina) return () => {};

    // El botón «más» y su panel. El botón va en su propio grupo: el panel no
    // puede vivir dentro de un `.maplibregl-ctrl-group`, que recorta.
    const mas = document.createElement('div');
    mas.className = 'maplibregl-ctrl hub-mas';
    mas.style.display = 'none';
    const grupo = document.createElement('div');
    grupo.className = 'maplibregl-ctrl-group';
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'hub-mas__boton';
    boton.title = 'Más controles';
    boton.setAttribute('aria-label', 'Más controles');
    boton.setAttribute('aria-expanded', 'false');
    boton.innerHTML = TRES_RAYAS;
    const panel = document.createElement('div');
    panel.className = 'hub-mas__panel';
    panel.id = `hub-mas-${Math.random().toString(36).slice(2, 8)}`;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', 'Más controles');
    panel.hidden = true;
    // Es una tarjeta más del mapa: si pisa a otra (leyenda, la del punto,
    // consejos), la más antigua cede; y si la pisa otra más reciente, se
    // cierra (utils/tarjetasHud.js).
    panel.setAttribute('data-tarjeta-hud', '');
    boton.setAttribute('aria-controls', panel.id);
    grupo.append(boton);
    mas.append(grupo, panel);
    esquina.append(mas);

    // Cuánto deja libre arriba la franja del mapa (`--hub-reserva-arriba`,
    // MapView.css): una sonda invisible con ese alto lo convierte a px.
    const sonda = document.createElement('div');
    sonda.setAttribute('aria-hidden', 'true');
    sonda.style.cssText = 'position:absolute;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:var(--hub-reserva-arriba, 0px);';
    // Y lo que ocupa un control (su celda y el margen de MapLibre).
    const sondaCtrl = document.createElement('div');
    sondaCtrl.setAttribute('aria-hidden', 'true');
    sondaCtrl.style.cssText = 'position:absolute;top:0;left:0;width:0;visibility:hidden;pointer-events:none;height:calc(var(--map-ctrl-size, 36px) + 10px);';
    cont.append(sonda, sondaCtrl);

    let abierto = false;
    let cierre = null;
    const abrir = (si) => {
        abierto = si;
        cierre?.cancel();
        cierre = null;
        // Se cierra con su animación y LUEGO se esconde.
        if (!si && !panel.hidden && animacionesActivas()) {
            cierre = panel.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.92' }],
                { duration: 160, easing: 'ease-in' });
            cierre.onfinish = () => { if (!abierto) panel.hidden = true; cierre = null; };
        } else panel.hidden = !si;
        boton.setAttribute('aria-expanded', String(si));
        mas.classList.toggle('hub-mas--abierto', si);
        // Hacia donde hay sitio: en la mitad de abajo del mapa (con la tarjeta
        // de consejos abierta el botón queda abajo) se abre hacia ARRIBA.
        if (si) {
            const c = cont.getBoundingClientRect();
            mas.classList.toggle('hub-mas--sube', mas.getBoundingClientRect().top > c.top + c.height / 2);
            abrirTarjetaHud(panel);
        }
        if (si && animacionesActivas()) {
            panel.animate([{ opacity: 0, scale: '0.92' }, { opacity: 1, scale: '1' }],
                { duration: 200, easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)' });
        }
    };
    boton.addEventListener('click', () => abrir(!abierto));
    panel.addEventListener('ceder', () => abrir(false));
    const alTocarFuera = (e) => { if (abierto && !mas.contains(e.target)) abrir(false); };
    const alTeclear = (e) => { if (abierto && e.key === 'Escape') { abrir(false); boton.focus(); } };
    document.addEventListener('pointerdown', alTocarFuera, true);
    document.addEventListener('keydown', alTeclear);

    // Los que están en el panel. Su alto se recuerda de cuando estaban en la
    // columna (en el panel, escondido, mide 0).
    const altos = new WeakMap();
    const enPanel = () => [...panel.children];
    const mostrarMas = () => {
        const alguno = enPanel().some((el) => el.style.display !== 'none');
        mas.style.display = alguno ? '' : 'none';
        if (!alguno && abierto) abrir(false);
    };
    const PRIORIDAD = [...CANDIDATOS, ...ULTIMO_RECURSO]; // el primero, el primero en irse
    const buscar = (clase) => esquina.querySelector(`:scope > .${clase}`) || panel.querySelector(`:scope > .${clase}`);

    let moviendo = false;
    // Tras un cambio de tamaño de la ventana (girar, barras del navegador) un
    // rato sin animar: la columna también cambia de tamaño y su observador
    // reacomodaba con vuelos sin que el usuario hiciera nada (reportado).
    // Y al nacer y al VOLVER a verse (cambiar de pestaña del Dock y regresar:
    // oculta, la página mide 0 y la columna no se reparte; al volver se
    // reparte de golpe). La entrada la anima la página; un segundo
    // reacomodo animado se veía como "si no tuvieran espacio" (reportado).
    let quietoDesde = performance.now() + 1500;
    const alVentana = () => { quietoDesde = performance.now() + 900; };
    window.addEventListener('resize', alVentana);
    window.addEventListener('orientationchange', alVentana);
    // La decisión viene de un cambio de tamaño de la VENTANA (ver abajo).
    let porVentana = false;
    const ajustar = () => {
        if (moviendo || !esquina.isConnected) return;
        moviendo = true;
        try {
            // Los que se reparten (de menos a más importante), si existen y
            // MapView no los tiene ocultos.
            // Sin decidir nada hasta que el mapa y sus controles tengan tamaño
            // REAL: recién creado el mapa la esquina está en 0 y cada control
            // mide solo su margen; con esas medidas "no cabía nada", todo se
            // iba al panel y un segundo después volvía (medido; reportado:
            // "todo sale minimizado y de la nada se acomoda").
            const celda = sondaCtrl.offsetHeight;
            if (!cont.clientHeight || !celda || !esquina.getBoundingClientRect().bottom) return;
            const todos = PRIORIDAD.map(buscar).filter((el) => el && el.style.display !== 'none');
            // Solo se recuerda un alto de verdad (un control a medio montar
            // mide 0 más su margen).
            for (const el of todos) if (el.parentNode === esquina && enColumna(el) && el.offsetHeight > 0) altos.set(el, altoFuera(el));
            const repartibles = todos.filter((el) => altos.has(el));
            // Lo que ocupa lo demás de la columna (la bombilla con su celda
            // SIEMPRE: con su tarjeta abierta se cierra y vuelve; sin contarla
            // así, los controles entraban y salían a cada consejo, medido).
            // Con la tarjeta de consejos abierta, la bombilla está DENTRO de
            // la tarjeta: su celda no se reserva (restaba un hueco que no
            // existe y, a 140 %, mandaba controles al ≡ habiendo sitio;
            // reportado).
            const conTarjeta = esquina.hasAttribute('data-gota-hasta');
            const fijos = [...esquina.children]
                .filter((el) => el !== mas && !repartibles.includes(el) && enColumna(el))
                .reduce((t, el) => t + (el.classList.contains('gota-ayuda__ranura') && !conTarjeta ? Math.max(celda, altoFuera(el)) : altoFuera(el)), 0);
            // Con la tarjeta de consejos abierta encima, su fondo es el techo
            // (GotaAyuda.jsx, `data-gota-hasta`).
            const tope = Math.max(cont.getBoundingClientRect().top + sonda.offsetHeight,
                Number(esquina.getAttribute('data-gota-hasta')) || 0);
            const disponible = esquina.getBoundingClientRect().bottom - tope - fijos;
            // Cuántos de los MÁS importantes caben (el «más» ocupa su celda si
            // algo se queda fuera). Para volver a meter uno, que sobre HOLGURA:
            // así no titubean en el límite.
            const masImportantes = [...repartibles].reverse();
            const ahora = repartibles.filter((el) => el.parentNode === esquina).length;
            let k = masImportantes.length;
            for (; k > 0; k--) {
                const alto = masImportantes.slice(0, k).reduce((t, el) => t + altos.get(el), 0)
                    + (k < masImportantes.length ? celda : 0);
                if (alto + (k > ahora ? HOLGURA : 0) <= disponible) break;
            }
            const quedan = new Set(masImportantes.slice(0, k));
            const salen = repartibles.filter((el) => !quedan.has(el) && el.parentNode === esquina);
            const entran = repartibles.filter((el) => quedan.has(el) && el.parentNode === panel);
            if (salen.length) mas.style.display = '';
            // Se anima lo que cambia mientras se usa el mapa (un control que
            // aparece, la tarjeta de consejos). Al cargar y cuando cambia el
            // tamaño de la VENTANA (girar, las barras del navegador) se coloca
            // directo en su sitio final: animar desde medidas de paso se veía
            // como todo apachurrado que luego se acomoda (reportado).
            const anim = animacionesActivas() && !porVentana && performance.now() > quietoDesde;
            // Mientras no se anima, hubAnimado tampoco (el ≡ que aparece o se
            // va en un reacomodo así se coloca directo).
            esquina.toggleAttribute('data-hub-quieto', !anim);
            // Los que vuelven salen del botón (medido ANTES de que se vaya, si
            // ya no queda nadie en el panel).
            const desdeBoton = boton.getBoundingClientRect();
            for (const el of entran) {
                esquina.append(el);
                if (anim && desdeBoton.width) volarDesde(el, desdeBoton);
            }
            const haciaBoton = salen.length ? boton.getBoundingClientRect() : null;
            for (const el of salen) {
                if (anim && el.offsetHeight) {
                    const desde = el.getBoundingClientRect();
                    cerrarHueco(esquina, el);
                    panel.append(el);
                    volarHacia(cont, el, desde, haciaBoton);
                } else panel.append(el);
            }
            mostrarMas();
        } finally {
            moviendo = false;
        }
    };

    let cuadro = 0;
    let espera = 0;
    const pedir = () => { cancelAnimationFrame(cuadro); cuadro = requestAnimationFrame(ajustar); };
    // La VENTANA cambia (giro, barras del navegador, letra): se espera a que
    // el tamaño se asiente y se decide UNA vez, sin animar.
    const pedirAsentado = () => {
        clearTimeout(espera);
        espera = setTimeout(() => { porVentana = true; try { ajustar(); } finally { porVentana = false; } }, 180);
    };
    let altoAntes = cont.clientHeight;
    const roVentana = new ResizeObserver(() => {
        const alto = cont.clientHeight;
        if (!altoAntes && alto) quietoDesde = performance.now() + 1200;
        altoAntes = alto;
        pedirAsentado();
    });
    roVentana.observe(cont);
    // La columna cambia (aparece o se oculta un control): enseguida.
    const ro = new ResizeObserver(pedir);
    ro.observe(esquina);
    // Los del panel que se ocultan o aparecen (p. ej. al trazar).
    const mo = new MutationObserver(() => { mostrarMas(); pedir(); });
    mo.observe(panel, { subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden'], childList: true });
    // La tarjeta de consejos se abre o se cierra (cambia el techo): los
    // controles van DIRECTO a su sitio, sin vuelos. Al girar se reabre sola y
    // se veía al ≡ y a los consejos "reacomodarse" sin que el usuario hiciera
    // nada (reportado).
    new MutationObserver(() => { porVentana = true; try { ajustar(); } finally { porVentana = false; } })
        .observe(esquina, { attributes: true, attributeFilter: ['data-gota-hasta'] });
    // Un control nuevo en la columna: se decide YA, antes de pintarlo (si no
    // cabe, aparece directo en el panel).
    const moNuevos = new MutationObserver(ajustar);
    moNuevos.observe(esquina, { childList: true });
    pedir();

    return () => {
        cancelAnimationFrame(cuadro);
        clearTimeout(espera);
        window.removeEventListener('resize', alVentana);
        window.removeEventListener('orientationchange', alVentana);
        esquina.removeAttribute('data-hub-quieto');
        roVentana.disconnect();
        ro.disconnect();
        mo.disconnect();
        moNuevos.disconnect();
        document.removeEventListener('pointerdown', alTocarFuera, true);
        document.removeEventListener('keydown', alTeclear);
        for (const el of enPanel()) esquina.append(el);
        mas.remove();
        sonda.remove();
        sondaCtrl.remove();
    };
}
