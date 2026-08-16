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
            // La capa de agarre NO se mueve con la física: la coloca
            // `colocarAgarre()` sobre la celda activa. Ver ahí el porqué.
            if (g && est.pdown) {
                // Durante el gesto sí acompaña, para que el cursor 'grabbing' y
                // el área capturada sigan al dedo.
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
        const colocarAgarre = () => {
            const g = agarreRef.current;
            const b = est.botones[est.idxActivo];
            if (!g || !b) return;
            g.style.left = `${b.left}px`;
            g.style.width = `${b.width}px`;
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

        const destinoDesdeGesto = () => {
            let rawX = est.anclaX + est.deltaX;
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

        const bucle = () => {
            const STIFF = 0.20;
            const DAMP = 0.74;

            if (est.pdown) destinoDesdeGesto();

            const prevX = est.pos;
            const prevW = est.posW;
            est.vel = (est.vel + (est.destinoX - est.pos) * STIFF) * DAMP;
            est.pos += est.vel;
            est.velW = (est.velW + (est.destinoW - est.posW) * STIFF) * DAMP;
            est.posW += est.velW;
            est.tironV = (est.tironV + (est.destinoTiron - est.tiron) * STIFF) * DAMP;
            est.tiron += est.tironV;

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
                est.pos = est.destinoX; est.posW = est.destinoW;
                est.escalaX = 1; est.escalaY = 1; est.origen = '50%';
                pintar();
                est.raf = null;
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

        const alEmpezar = () => {
            if (!medir()) return;
            est.pdown = true;
            est.minLeft = est.botones[0].left;
            est.maxLeft = est.botones[est.botones.length - 1].left;
            // Ancla del gesto = la CELDA ACTIVA, que es exactamente donde está
            // la zona de agarre (ver colocarAgarre) y por tanto donde el dedo
            // acaba de tocar. Los tres tienen que coincidir o el arrastre nace
            // corrido:
            //
            //   · zona de agarre → celda activa (blanco quieto)
            //   · ancla del gesto → celda activa  ← esto faltaba
            //   · pastilla        → salta a la celda activa, bajo el dedo
            //
            // Usar `est.pos` como ancla, que es la posición FÍSICA, fallaba
            // cuando la pastilla aún venía en vuelo: el dedo tocaba la celda
            // pero el arrastre se medía desde otro punto.
            const actual = est.botones[est.idxActivo] ?? est.botones[0];
            est.anclaX = actual.left;
            est.pos = actual.left;
            est.posW = actual.width;
            est.destinoX = actual.left;
            est.destinoW = actual.width;
            est.vel = 0; est.velW = 0;
            est.tiron = 0; est.destinoTiron = 0; est.tironV = 0; est.sobreX = 0;
            est.origen = '50%';
            est.idxDestino = est.idxActivo;
            pastillaRef.current?.classList.add('is-dragging');
            if (!sinMovimiento()) arrancarBucle();
        };

        const alMover = (det) => {
            if (!est.pdown) return;
            est.deltaX = det.deltaX;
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

            // La pastilla vuelve a la pestaña que HOY está activa, no a la que
            // se pidió. `est.idxActivo` NO se toca aquí a propósito: si se
            // adelantara, y la navegación no llegara a ocurrir (página pesada
            // cargando, ruta bloqueada por permisos), la pastilla se quedaría
            // señalando una pestaña que no es la que se ve — el bug de "la
            // píldora está en Parcelas y la pantalla sigue en Mapa".
            //
            // Quien mueve la pastilla es SIEMPRE el efecto de `activeIndex`, o
            // sea la ruta real. Aquí solo se PIDE el cambio. Si la navegación
            // ocurre, ese efecto corrige el destino en el mismo commit de React
            // y no se ve ningún rebote.
            const actual = est.botones[est.idxActivo];
            if (actual) { est.destinoX = actual.left; est.destinoW = actual.width; }
            colocarAgarre();

            if (idx !== est.idxActivo) {
                onSelectRef.current?.(idx, idx > est.idxActivo ? 'forward' : 'back');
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
        const vigilar = () => {
            rafSync = requestAnimationFrame(vigilar);
            // Con overlay abierto la capa está oculta por CSS: no hay nada que
            // medir y forzar layout sería trabajo tirado.
            if (document.body.classList.contains('backdrop-no-scroll')) return;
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
        if (est.medir()) est.colocar(activeIndex, true);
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
