import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { createGesture } from '@ionic/react';
import { useAccessibility } from '../context/AccessibilityContext';
import './TabPill.css';

/**
 * Pastilla deslizante con físicas para la barra de pestañas.
 *
 * Puerto del motor de RSBOApp (`DynamicTabs.vue`): mismo muelle por rAF, mismo
 * squash & stretch, mismo arrastre con rubber-band en los extremos y misma
 * degradación en "efectos reducidos". Adaptado a los tokens y a la barra de
 * esta app.
 *
 * ── Por qué es una capa hermana y no un hijo de IonTabBar ────────────────────
 * `IonTabBar` de @ionic/react filtra sus hijos: `renderTabButton` devuelve
 * `null` para todo lo que no sea un `IonTabButton`, así que una pastilla puesta
 * dentro simplemente desaparece. Por eso esto se monta al lado y se coloca
 * ENCIMA de la barra midiendo su caja (`position: fixed` sobre el rect real).
 * Eso además la hace funcionar igual con la barra flotante de iOS (que está
 * absolutamente posicionada) y con la de Material (que va en flujo).
 *
 * ── Qué NO se portó ──────────────────────────────────────────────────────────
 * El auto-scroll de bordes del original: aquella barra es scrollable y esta
 * tiene 5 pestañas fijas, así que no hay nada que desplazar. Y la transición
 * de paneles, que aquí la hace el router de Ionic.
 *
 * ── Contrato de movimiento (§1.4) ────────────────────────────────────────────
 * `transform: translate*` está PROHIBIDO en toda la app. Se respeta igual que
 * en el original: la POSICIÓN va en `left`/`width` y el rebote va en ESCALA.
 *
 * @param {number} activeIndex  índice de la pestaña activa
 * @param {(i: number, direccion: 'forward'|'back') => void} onSelect
 *        se llama al soltar sobre otra pestaña. `direccion` dice hacia qué lado
 *        se movió la pastilla, para que la transición de página acompañe el
 *        gesto en vez de entrar siempre por el mismo lado.
 */
// Cada cuánto se comprueba que la barra no se haya movido. NO es la
// frecuencia de la animación —esa la lleva el muelle a 60 fps—, solo la de
// reenganchar la capa si la página se reacomodó (teclado, rotación).
// Medirlo en cada frame forzaba un recálculo de layout 60 veces por
// segundo de forma permanente, que es lo que hacía sentir la pastilla
// pesada en iOS.
const CHEQUEO_BARRA_MS = 200;

// Paso de la simulación: 1/60 s. NO es "la animación va a 60 fps" — es el
// tamaño del salto de física. El bucle da los pasos que hagan falta según
// el tiempo real transcurrido, así que en una pantalla de 120 Hz se pinta
// más fino y en una que pierde frames se pierde suavidad, pero la
// animación siempre tarda lo mismo en asentar.
const PASO_MS = 1000 / 60;

const TabPill = ({ activeIndex, onSelect }) => {
    const { reducirMovimiento } = useAccessibility();

    // `onSelect` en un ref porque el bucle y los manejadores viven dentro de un
    // efecto de montaje `[]`: si se llamara a la prop directamente, se quedaría
    // capturada la del PRIMER render para siempre. Eso ya mordió una vez — la
    // dirección de la transición se calculaba contra un índice congelado.
    const onSelectRef = useRef(onSelect);
    // En un efecto, no en render: escribir un ref durante el render está
    // prohibido por react-hooks/refs (y con StrictMode puede correr dos veces).
    useEffect(() => { onSelectRef.current = onSelect; }, [onSelect]);

    const capaRef = useRef(null);
    const pastillaRef = useRef(null);
    const agarreRef = useRef(null);

    // Todo el estado de la simulación vive en un ref, no en useState: el bucle
    // corre a 60 fps y un setState por frame provocaría 60 renders por segundo.
    // La pastilla se escribe directamente en el DOM (es el equivalente React de
    // los refs reactivos de Vue, que allí no re-renderizan el árbol).
    const s = useRef({
        botones: [],       // [{ left, width }] relativos a la barra
        idxActivo: 0,
        pdown: false,
        idxDestino: -1,
        minLeft: 0, maxLeft: 0,
        anclaX: 0, deltaX: 0, deltaY: 0,
        barraRect: null,
        pos: 0, vel: 0, destinoX: 0,
        posW: 0, velW: 0, destinoW: 0,
        tiron: 0, tironV: 0, destinoTiron: 0,
        sobreX: 0,
        escalaX: 1, escalaY: 1, origen: '50%',
        raf: null,
        // Reloj del muelle: `tsPrev` es el timestamp del frame anterior y
        // `acumulado` el tiempo pendiente de simular. Con ellos la física va
        // por TIEMPO y no por frames — ver el bucle.
        tsPrev: 0,
        acumulado: 0,
        montado: false,
        // `plano` se lee desde el bucle, así que se refleja aquí para no tener
        // que recrear el bucle cuando el usuario cambia la preferencia.
        plano: false,
    });

    // El bucle de físicas lee `plano` cada frame, así que se refleja en el ref
    // en vez de cerrarse sobre el valor: cambiar la preferencia surte efecto en
    // el siguiente frame sin recrear el bucle. En un efecto, no en render.
    useEffect(() => { s.current.plano = reducirMovimiento; }, [reducirMovimiento]);

    useEffect(() => {
        const est = s.current;
        const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

        const sinMovimiento = () =>
            window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

        const barra = () => document.querySelector('ion-tab-bar.mobile-tab-bar');

        /** Mide la barra y sus botones, y coloca la capa encima de ella. */
        const medir = () => {
            const bar = barra();
            const capa = capaRef.current;
            if (!bar || !capa) return false;

            const rect = bar.getBoundingClientRect();
            // Se guarda para convertir coordenadas de puntero (que son de
            // ventana) a coordenadas de la barra, que es en las que vive la
            // pastilla. Ver `destinoDesdeGesto`.
            est.barraX = rect.left;
            // En escritorio la barra está oculta por CSS (desktop-nav.css): sin
            // caja no hay nada que medir ni que dibujar.
            if (rect.width === 0 || rect.height === 0) {
                capa.style.display = 'none';
                return false;
            }
            capa.style.display = '';
            capa.style.left = `${rect.left}px`;
            capa.style.top = `${rect.top}px`;
            capa.style.width = `${rect.width}px`;
            capa.style.height = `${rect.height}px`;
            // El recorte de la capa (overflow:hidden en el CSS) tiene que seguir
            // la forma REAL de la barra: cápsula en iOS, otra cosa en Material.
            // Se copia en vez de duplicar el valor en CSS.
            capa.style.borderRadius = getComputedStyle(bar).borderRadius;
            est.barraRect = rect;

            // Inset horizontal = el mismo que el vertical, para que la pastilla
            // tenga el mismo aire por los cuatro lados. No se repite el número:
            // se lee del `offsetTop` ya renderizado, que es exactamente el
            // `--tabpill-inset` del CSS resuelto a px (y por tanto sigue la
            // escala de texto de Accesibilidad, al estar en rem).
            const inset = pastillaRef.current?.offsetTop ?? 0;

            const botones = [...bar.querySelectorAll('ion-tab-button')].map((b) => {
                const r = b.getBoundingClientRect();
                return { left: r.left - rect.left + inset, width: Math.max(0, r.width - inset * 2) };
            });
            if (botones.length === 0) return false;
            est.botones = botones;
            return true;
        };

        const pintar = () => {
            const p = pastillaRef.current;
            const g = agarreRef.current;
            if (!p) return;
            p.style.left = `${est.pos}px`;
            p.style.width = `${est.posW}px`;
            // Solo escala: §1.4 prohíbe translate en toda la app, y el original
            // ya respeta ese contrato (posición en left/width, rebote en escala).
            p.style.transform = `scale(${est.escalaX}, ${est.escalaY})`;
            p.style.transformOrigin = `${est.origen} center`;
            // La zona de agarre va SIEMPRE donde se ve la pastilla, también
            // mientras vuela. Antes se quedaba clavada en la celda activa, y de
            // ahí venía el fallo gordo: agarrabas donde la VEÍAS y el gesto se
            // medía desde otro punto, así que la pastilla pegaba un salto para
            // ponerse bajo el dedo. Lo que se toca y lo que se ve tienen que ser
            // la misma cosa.
            if (g) {
                g.style.left = `${est.pos}px`;
                g.style.width = `${est.posW}px`;
            }
        };

        /**
         * Coloca la zona de agarre sobre la celda ACTIVA, de golpe y sin física.
         *
         * Esta separación es el arreglo del bug más difícil de esta pantalla:
         * mientras la pastilla asienta (el muelle tarda ~700ms en llegar), su
         * caja se mueve. Si la zona de agarre la seguía, tocar la pastilla
         * durante ese rato caía FUERA del área y el gesto no arrancaba siquiera
         * — "a veces cambia de pestaña y a veces no", según cuánto hubiera
         * asentado. Medido: al agarrar tras 500ms, la pastilla estaba en 215px
         * mientras el área seguía esperando en otra parte.
         *
         * Ahora el área de agarre está SIEMPRE sobre la pestaña activa, que es
         * donde el usuario cree que está la pastilla y donde acabará. Es un
         * blanco quieto.
         */
        // La zona de agarre coincide con la pastilla PINTADA, no con la celda
        // activa: se agarra lo que se ve. Lo llaman los sitios que cambian la
        // pastilla fuera del bucle de dibujado.
        const colocarAgarre = () => {
            const g = agarreRef.current;
            if (!g) return;
            g.style.left = `${est.pos}px`;
            g.style.width = `${est.posW}px`;
        };

        const masCercano = (centroX) => {
            let mejor = est.idxActivo;
            let mejorD = Infinity;
            est.botones.forEach((b, i) => {
                const d = Math.abs(b.left + b.width / 2 - centroX);
                if (d < mejorD) { mejorD = d; mejor = i; }
            });
            return mejor;
        };

        // Coordenada de la BARRA a partir del puntero (que viene en coordenadas
        // de ventana). Equivalente a `contentXFromClient` del original.
        const xEnBarra = (clienteX) => clienteX - est.barraX;

        const destinoDesdeGesto = () => {
            // ── Posición ABSOLUTA del puntero, no delta acumulado ───────────
            //
            // El original (DynamicTabs.vue) calcula
            //     rawX = contentXFromClient(clientX) - grabOffset
            // es decir: recalcula desde la posición REAL del puntero en cada
            // movimiento, guardando en `grabOffset` por qué punto de la
            // pastilla se agarró.
            //
            // Este puerto usaba `ancla + deltaX`, el delta acumulado del gesto
            // de Ionic. No es equivalente en la práctica: el delta arrastra
            // cualquier error o evento perdido, y aquí la zona de agarre SE
            // MUEVE bajo el dedo mientras se arrastra, que es justo cuando se
            // pierden eventos. De ahí la sensación de que "no calcula bien las
            // coordenadas del dedo".
            //
            // Con absolutas no hay nada que acumular: donde esté el puntero,
            // ahí va la pastilla, aunque se haya perdido un evento por medio.
            let rawX = xEnBarra(est.clienteX) - est.agarreOffset;
            est.sobreX = 0;
            // Rubber-band en los extremos: la pastilla se resiste a salir y se
            // "apachurra" contra el borde forzado (origen de escala en ese lado).
            if (rawX < est.minLeft) {
                est.sobreX = est.minLeft - rawX;
                rawX = est.minLeft - Math.min(est.sobreX * 0.22, 22);
                est.origen = '14%';
            } else if (rawX > est.maxLeft) {
                est.sobreX = rawX - est.maxLeft;
                rawX = est.maxLeft + Math.min(est.sobreX * 0.22, 22);
                est.origen = '86%';
            } else {
                est.origen = '50%';
            }
            est.destinoX = rawX;
            est.destinoTiron = clamp(est.deltaY, -70, 70);

            const idx = masCercano(rawX + est.posW / 2);
            est.idxDestino = idx;
            // El ancho MORFA en tiempo real hacia la pestaña de debajo, no da un
            // salto al soltar.
            const w = est.botones[idx]?.width;
            if (w) est.destinoW = w;
        };

        const bucle = (ts = 0) => {
            const STIFF = 0.20;
            const DAMP = 0.74;

            if (est.pdown) destinoDesdeGesto();

            // Cuántos pasos de física tocan en este frame.
            //
            // Antes se daba EXACTAMENTE UNO por frame, dando por hecho 60 fps.
            // Con esa suposición, un dispositivo que pierde frames no ve la
            // animación "entrecortada": la ve EN CÁMARA LENTA — el muelle
            // avanza lo mismo por frame, así que a 30 fps tarda el doble en
            // llegar. Eso es lo que se sentía como "va muy atrasado, tiene
            // mucho delay" en iOS, y ninguna optimización de render lo
            // arreglaba porque el problema no era el pintado sino el reloj.
            //
            // Ahora los pasos se derivan del tiempo transcurrido, así que la
            // animación tarda LO MISMO en asentar vaya el aparato a 120, 60 o
            // 30 fps: al perder frames pierde suavidad, nunca velocidad.
            //
            // El paso sigue siendo de 1/60 s y la matemática del muelle no se
            // toca: a 60 fps sale un paso por frame, o sea el tacto es
            // idéntico al de la referencia (DynamicTabs.vue de RSBOApp).
            const dt = est.tsPrev ? ts - est.tsPrev : PASO_MS;
            est.tsPrev = ts;
            // Tope de 4 pasos: al volver de segundo plano o tras un tirón
            // largo del hilo principal, `dt` puede valer segundos. Sin tope,
            // el bucle intentaría ponerse al día con cientos de pasos en un
            // solo frame y provocaría justo el tirón que se quiere evitar.
            est.acumulado = Math.min(est.acumulado + dt, PASO_MS * 4);

            const prevX = est.pos;
            const prevW = est.posW;

            // El muelle conduce SIEMPRE, también mientras se arrastra. Es lo
            // que hace el original (DynamicTabs.vue de RSBOApp, función
            // `loop()`): no hay rama especial para el arrastre.
            //
            // Se probó aquí engancharla al dedo 1:1 durante el gesto, buscando
            // que se sintiera "más responsiva". Fue un error: ese pequeño
            // retraso elástico ES la sensación del componente, y quitarlo lo
            // dejaba seco. La referencia de tacto es el original, no una idea
            // mía de lo que debería sentirse.
            while (est.acumulado >= PASO_MS) {
                est.acumulado -= PASO_MS;
                est.vel = (est.vel + (est.destinoX - est.pos) * STIFF) * DAMP;
                est.pos += est.vel;
                est.velW = (est.velW + (est.destinoW - est.posW) * STIFF) * DAMP;
                est.posW += est.velW;
                est.tironV = (est.tironV + (est.destinoTiron - est.tiron) * STIFF) * DAMP;
                est.tiron += est.tironV;
            }

            // Modo plano: el muelle CONDUCE igual (misma aceleración, misma
            // sensación), pero no se pasa de largo — en cuanto cruzaría el
            // destino se clava. Así se va el rebote sin volverlo rígido.
            if (est.plano) {
                if ((prevX - est.destinoX) * (est.pos - est.destinoX) < 0) { est.pos = est.destinoX; est.vel = 0; }
                if ((prevW - est.destinoW) * (est.posW - est.destinoW) < 0) { est.posW = est.destinoW; est.velW = 0; }
                est.tiron = 0; est.tironV = 0;
            }

            // Deformación: por velocidad (estira en el sentido del movimiento),
            // por tirón vertical (aplana y ensancha) y por choque contra el
            // límite (apachurra). En plano se anula, el movimiento no.
            const fx = est.plano ? 0 : 1;
            const estiron = clamp(est.vel * 0.011, -0.16, 0.16) * fx;
            const vTiron = clamp(Math.abs(est.tiron) / 60, 0, 0.20) * fx;
            const muro = (est.pdown ? clamp(est.sobreX / 150, 0, 1) * 0.26 : 0) * fx;
            est.escalaX = clamp(1 + estiron + vTiron * 0.5 - muro, 0.70, 1.22);
            est.escalaY = clamp(1 - estiron - vTiron + muro * 0.45, 0.74, 1.12);
            pintar();

            const asentado = !est.pdown
                && Math.abs(est.destinoX - est.pos) < 0.25 && Math.abs(est.vel) < 0.25
                && Math.abs(est.destinoW - est.posW) < 0.5 && Math.abs(est.velW) < 0.5
                && Math.abs(est.tiron) < 0.4 && Math.abs(est.tironV) < 0.4;

            if (asentado) {
                // ── Al PARARSE, se recupera lo que se descartó mientras se
                //    arrastraba ────────────────────────────────────────────
                //
                // El efecto de `activeIndex` se sale por `if (est.pdown)
                // return` si el cambio de ruta llega en pleno gesto, y como
                // solo depende de [activeIndex] no vuelve a correr: ese cambio
                // se perdía. Pasa al encadenar arrastres — sueltas, la
                // navegación arranca (es asíncrona) y vuelves a agarrar antes
                // de que termine.
                //
                // `idxPendiente` sí se escribe SIEMPRE (antes de esa salida),
                // así que es la única fuente fiable de en qué pestaña está la
                // app. Se aplica solo aquí, EN REPOSO y con el dedo fuera:
                // nunca durante el gesto, donde mandaría sobre la intención
                // del usuario.
                if (!est.pdown && est.idxPendiente != null
                    && est.idxPendiente !== est.idxActivo
                    && est.botones[est.idxPendiente]) {
                    est.idxActivo = est.idxPendiente;
                    const b = est.botones[est.idxPendiente];
                    est.destinoX = b.left; est.destinoW = b.width;
                    colocarAgarre();
                    est.raf = requestAnimationFrame(bucle);
                    return;
                }

                est.pos = est.destinoX; est.posW = est.destinoW;
                est.escalaX = 1; est.escalaY = 1; est.origen = '50%';
                pintar();
                est.raf = null;
                // Se olvida el reloj: si no, al volver a arrancar el `dt`
                // sería "todo el tiempo que estuvo quieta" y el muelle
                // pegaría un salto.
                est.tsPrev = 0;
                est.acumulado = 0;
                return;
            }
            est.raf = requestAnimationFrame(bucle);
        };

        const arrancarBucle = () => {
            if (est.raf == null) est.raf = requestAnimationFrame(bucle);
        };

        /** Coloca la pastilla sobre una pestaña. `animado=false` = sin muelle. */
        const colocar = (idx, animado = true) => {
            const b = est.botones[idx];
            if (!b) return;
            est.idxActivo = idx;
            est.destinoX = b.left;
            est.destinoW = b.width;
            // El área de agarre salta YA a la nueva pestaña, sin esperar a que
            // la pastilla llegue: así nunca hay un intervalo en el que tocarla
            // no haga nada.
            colocarAgarre();
            if (!animado || sinMovimiento()) {
                est.pos = b.left; est.posW = b.width;
                est.vel = 0; est.velW = 0;
                est.escalaX = 1; est.escalaY = 1; est.origen = '50%';
                pintar();
                return;
            }
            arrancarBucle();
        };

        // ── Gesto (createGesture de Ionic) ───────────────────────────────────
        // Se usa la utilidad NATIVA de Ionic 8 en vez de escuchar pointer* a
        // mano. No es cosmético: `createGesture` resuelve por sí solo la captura
        // del puntero, el umbral de arranque y —lo importante aquí— la PRIORIDAD
        // frente a los demás gestos de Ionic (scroll del contenido, swipe del
        // menú, la propia barra de pestañas). La versión hecha a mano competía
        // con ellos y por eso el arrastre fallaba de forma intermitente.
        //
        // Además da `deltaX` ya calculado respecto al inicio del gesto, que
        // sustituye a toda la aritmética de `agarreOffset` + `barraRect.left`
        // que era otra fuente de desvíos.
        let gesto = null;

        const alEmpezar = (det) => {
            if (!medir()) return;
            // Coordenada absoluta del puntero (de ventana). Es la entrada del
            // cálculo de posición; ver `destinoDesdeGesto`.
            est.clienteX = det.currentX;
            est.pdown = true;
            est.minLeft = est.botones[0].left;
            est.maxLeft = est.botones[est.botones.length - 1].left;
            // ── Agarrar NO mueve la pastilla ────────────────────────────
            //
            // El ancla es DONDE ESTÁ la pastilla ahora mismo, y ni `pos` ni
            // `posW` se tocan. Así, al bajar el dedo no pasa absolutamente
            // nada visual: a partir de ahí sigue al dedo desde donde estaba.
            //
            // Antes se hacía justo lo contrario —`est.pos = actual.left`—, es
            // decir la pastilla SALTABA a la celda activa en cuanto la
            // agarrabas. Si estaba en otro sitio (todavía en vuelo, o tras
            // cualquier desajuste) el salto se veía como un teletransporte, y
            // con un doble clic se veía dos veces seguidas.
            //
            // Aquello se puso para que agarre, ancla y pastilla coincidieran.
            // El problema real era otro: la zona de agarre se quedaba en la
            // celda activa mientras la pastilla volaba. Ahora el agarre sigue a
            // la pastilla (ver `pintar`), así que coinciden por construcción y
            // no hace falta mover nada.
            const actual = est.botones[est.idxActivo] ?? est.botones[0];
            // Por qué punto de la pastilla se agarró. Es lo que hace que la
            // pastilla no dé un salto para centrarse bajo el dedo: conserva la
            // misma posición relativa durante todo el arrastre.
            est.agarreOffset = xEnBarra(est.clienteX) - est.pos;
            est.destinoX = est.pos;
            est.destinoW = actual ? actual.width : est.posW;
            est.vel = 0; est.velW = 0;
            est.tiron = 0; est.destinoTiron = 0; est.tironV = 0; est.sobreX = 0;
            est.origen = '50%';
            est.idxDestino = est.idxActivo;
            pastillaRef.current?.classList.add('is-dragging');
            if (!sinMovimiento()) arrancarBucle();
        };

        const alMover = (det) => {
            if (!est.pdown) return;
            est.clienteX = det.currentX;
            est.deltaY = det.deltaY;
            destinoDesdeGesto();
            // Sin muelle (reduce-motion del sistema): directa al dedo.
            if (sinMovimiento()) { est.pos = est.destinoX; est.posW = est.destinoW; pintar(); }
        };

        const alSoltar = () => {
            if (!est.pdown) return;
            est.pdown = false;
            pastillaRef.current?.classList.remove('is-dragging');
            est.destinoTiron = 0; est.sobreX = 0;

            // El destino se lee de `destinoX`, que `destinoDesdeGesto()` escribe
            // de forma SÍNCRONA en cada onMove. No se usa `est.pos`: esa la
            // escribe el bucle de rAF y en un gesto rápido puede no haber
            // corrido ni un frame, con lo que el arrastre se perdía entero
            // (medido: 28 fallos de 40).
            const idx = masCercano(est.destinoX + est.destinoW / 2);

            // ── La pastilla se queda DONDE LA SOLTASTE ──────────────────
            //
            // Es lo que hace el original (DynamicTabs.vue, `onPillUp`): el
            // muelle asienta en la celda de destino y la navegación va detrás.
            //
            // Aquí estaba al revés: se devolvía a la celda que YA estaba
            // activa y se esperaba a que la ruta cambiara para moverla otra
            // vez. El resultado era exactamente lo que se reportó — sueltas
            // sobre una pestaña y la pastilla se va para atrás, o se queda en
            // la vieja mientras el contenido ya es el nuevo. Lo escribí así
            // para curarme en salud por si la navegación no llegaba a ocurrir,
            // y ese "por si acaso" costó el comportamiento normal.
            const destino = est.botones[idx];
            if (destino) { est.destinoX = destino.left; est.destinoW = destino.width; }

            const anterior = est.idxActivo;
            // El índice activo se adelanta a la navegación, como en el
            // original: la pastilla manda, la ruta obedece.
            est.idxActivo = idx;

            colocarAgarre();

            if (idx !== anterior) {
                onSelectRef.current?.(idx, idx > anterior ? 'forward' : 'back');
            }

            if (sinMovimiento()) {
                est.pos = est.destinoX; est.posW = est.destinoW;
                est.escalaX = 1; est.escalaY = 1; pintar();
                return;
            }
            arrancarBucle();
        };

        if (agarreRef.current) {
            gesto = createGesture({
                el: agarreRef.current,
                gestureName: 'tabpill',
                // Por encima de los gestos de contenido de Ionic (scroll ~0,
                // menú ~40): agarrar la pastilla nunca debe disparar otro gesto.
                gesturePriority: 100,
                direction: 'x',
                // 0 = el arrastre responde desde el primer píxel. Con el umbral
                // por defecto (10px) un toque corto no movía nada y se perdía.
                threshold: 0,
                disableScroll: true,
                onStart: alEmpezar,
                onMove: alMover,
                onEnd: alSoltar,
            });
            gesto.enable(true);
        }

        // ── Sincronización con el layout ─────────────────────────────────────
        // La barra se MUEVE sin cambiar de tamaño en varios casos: el menú de
        // Preferencias es de tipo `push` y desplaza todo el contenido, y las
        // transiciones de página la trasladan. Un ResizeObserver NO ve eso —
        // solo dispara con cambios de tamaño — y la pastilla se quedaba clavada
        // en la posición vieja, flotando suelta sobre la pantalla.
        //
        // Por eso se vigila el rect completo cada frame. Es un solo
        // getBoundingClientRect por frame sobre un elemento, y solo se escribe
        // en el DOM cuando algo cambió de verdad: en reposo no invalida estilo.
        let rafSync = null;
        let ultimo = '';
        let ultimoChequeo = 0;
        const vigilar = (ts = 0) => {
            rafSync = requestAnimationFrame(vigilar);
            // Con overlay abierto la capa está oculta por CSS: no hay nada que
            // medir y forzar layout sería trabajo tirado.
            if (document.body.classList.contains('backdrop-no-scroll')) return;

            // NO se mide en cada frame. `getBoundingClientRect` obliga al
            // navegador a recalcular layout ahí mismo, y hacerlo 60 veces por
            // segundo PARA SIEMPRE —aunque nada se mueva— era el grueso del
            // tirón que se notaba en iOS: además, cuando el muelle estaba
            // pintando, esta lectura caía justo después de sus escrituras y
            // forzaba un layout síncrono por frame (layout thrashing).
            //
            // Lo que se vigila aquí es que la BARRA no se haya movido, y la
            // barra solo se mueve en un reacomodo de la página (teclado,
            // rotación, cambio de orientación) — no mientras la pastilla
            // viaja. Comprobarlo unas 5 veces por segundo la reengancha sin
            // que se note y deja el hilo principal libre para el muelle.
            if (ts - ultimoChequeo < CHEQUEO_BARRA_MS) return;
            ultimoChequeo = ts;

            const bar = barra();
            if (!bar) return;
            const r = bar.getBoundingClientRect();
            const firma = `${r.left}|${r.top}|${r.width}|${r.height}`;
            if (firma === ultimo) return;
            const cambioTamano = ultimo.split('|').slice(2).join('|') !== `${r.width}|${r.height}`;
            ultimo = firma;
            if (!medir()) return;
            // Si solo se DESPLAZÓ, `medir()` ya recolocó la capa y la pastilla va
            // dentro: no hay que tocar el muelle. Si cambió de TAMAÑO, las celdas
            // son otras y hay que reasentar sobre la pestaña activa.
            if (cambioTamano && !est.pdown) colocar(est.idxActivo, false);
        };

        const resync = () => { if (!est.pdown && medir()) { colocar(est.idxActivo, false); colocarAgarre(); } };
        const ro = new ResizeObserver(resync);
        const bar = barra();
        if (bar) ro.observe(bar);
        window.addEventListener('resize', resync);
        rafSync = requestAnimationFrame(vigilar);

        // Se publican para el efecto de `activeIndex`, que necesita re-medir y
        // relanzar el muelle sin recrear todo este cierre.
        est.medir = medir;
        est.colocar = colocar;
        est.montado = true;

        // Primer posicionado: sin animación (aparecer ya deslizándose desde 0
        // se ve como un glitch de arranque, no como una intención).
        requestAnimationFrame(() => { if (medir()) colocar(est.idxPendiente ?? 0, false); });

        return () => {
            est.montado = false;
            ro.disconnect();
            window.removeEventListener('resize', resync);
            gesto?.destroy();
            if (est.raf != null) cancelAnimationFrame(est.raf);
            est.raf = null;
            if (rafSync != null) cancelAnimationFrame(rafSync);
        };
        // Se monta una sola vez: el bucle y los listeners son imperativos y leen
        // lo que necesitan desde `s.current` y `onSelectRef`, que siempre están
        // al día. (Ya no hace falta silenciar exhaustive-deps: al pasar
        // `onSelect` por ref, este efecto no depende de ninguna prop.)
    }, []);

    // Cambio de pestaña desde fuera (toque en un IonTabButton, botón atrás,
    // enlace directo): la pastilla se desliza hasta allí con el mismo muelle.
    // Durante un arrastre NO se toca: el gesto manda, y ya navegó él mismo.
    useEffect(() => {
        const est = s.current;
        // Si el efecto de montaje aún no corrió, se deja anotado para que el
        // primer posicionado use el índice correcto en vez de saltar del 0.
        est.idxPendiente = activeIndex;
        if (!est.montado || est.pdown) return;

        // ── Se REINTENTA hasta poder medir ──────────────────────────────────
        //
        // `medir()` devuelve false cuando la barra mide 0x0, y eso pasa de
        // verdad: durante la transición de página de Ionic —justo al cambiar de
        // pestaña, que es cuando este efecto corre— la barra puede estar sin
        // caja por un instante.
        //
        // Antes, si la medición caía en ese momento, el efecto se descartaba EN
        // SILENCIO y no volvía a intentarlo: como solo depende de
        // [activeIndex], y ese valor ya no cambia, la pastilla se quedaba
        // clavada en la celda vieja mientras la ruta y el icono activo ya
        // estaban en otra. Intermitente por naturaleza, y peor cuanto más
        // rápido se toca, porque hay más transiciones a medias.
        //
        // Era además la causa de que "desapareciera": con la barra a 0x0,
        // `medir()` le pone display:none a la capa.
        let raf = null;
        const intentar = () => {
            // Si mientras tanto el usuario la agarró, manda el gesto.
            if (est.pdown) { raf = null; return; }
            if (est.medir()) { raf = null; est.colocar(est.idxPendiente, true); return; }
            raf = requestAnimationFrame(intentar);
        };
        intentar();
        return () => { if (raf != null) cancelAnimationFrame(raf); };
    }, [activeIndex]);

    // Portal a <body> a la fuerza, no por gusto: `ion-app` y el
    // `ion-router-outlet` del menú traen `contain: size layout style`, que los
    // convierte en bloque contenedor y ENCIERRA el apilamiento de todo lo que
    // hay dentro. Montada en el árbol normal, la capa se pintaba por debajo de
    // `ion-tabs` por mucho z-index que se le pusiera (verificado en navegador
    // con elementsFromPoint). Colgando de <body> queda fuera de esa caja.
    return createPortal(
        <div className="tabpill-layer" ref={capaRef} aria-hidden="true">
            <span className="tabpill" ref={pastillaRef} />
            <span className="tabpill__grab" ref={agarreRef} />
        </div>,
        document.body,
    );
};

export default TabPill;
