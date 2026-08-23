import { useMemo, useRef, useEffect, useState, useCallback } from 'react';
import maplibregl from 'maplibre-gl';
import { IonLabel, IonIcon, IonChip, IonSpinner } from '@ionic/react';
import {
    closeCircleOutline, closeOutline, informationCircleOutline, cubeOutline, imageOutline, gridOutline,
} from 'ionicons/icons';
import MapView from './MapView';
import { BASE_LAYERS } from './mapBaseLayers';
import {
    celdasMecate, claveDeCelda, segmentosRejilla, microceldasBorde, hojasVisibles, subdividirCelda,
} from '../utils/rejillaMecates';
import { CULTIVOS, SIN_USAR, colorDeCultivo, contarSinUsar, gruposDeCultivo } from '../utils/cultivos';
import { areaPoligonoM2, MECATE_M2, MECATE_LADO_M } from '../utils/mecates';
import { pointInRing } from '../utils/geo';
import './PintorMecates.css';

// Profundidad máxima de clave hasta la que "Expandir" sigue ofreciéndose a
// mano — el mismo límite ("fractal, pero hasta un límite") que usa el
// relleno automático del borde (PROFUNDIDAD_MAX_BORDE en rejillaMecates.js),
// aquí contado en ":" de la clave: "12,7" = 0, "12,7:2" = 1, "12,7:2:0" = 2
// (tope, ya no se ofrece expandir de nuevo).
const PROFUNDIDAD_MAX_EXPANDIR = 2;

// La paleta ahora es SOLO cultivos + "sin usar" — "Mover" ya no vive aquí ni
// en ningún otro lado: dejó de ser un chip Y dejó de ser un botón (ver el
// gesto de presión sostenida más abajo). Antes competía en la misma fila que
// los colores de cultivo y se perdía entre ellos, sin ninguna razón visual
// para distinguirlo como una ACCIÓN de modo y no una opción de pintado más
// (reportado con captura: "el chip de mover... se pierden mucho, el mover
// creo que sacarlo de ahí").
const OPCIONES = [
    ...CULTIVOS.map((c) => ({ valor: c.nombre, etiqueta: c.nombre, color: c.color })),
    { valor: SIN_USAR, etiqueta: 'Sin usar', icono: closeCircleOutline },
];

/**
 * Reparto de cultivos mecate a mecate, pintando sobre el mapa.
 *
 * ── Con relieve y vegetación, igual que el mapa principal ──────────────────
 *
 * Va con `terrain` y `mostrarDosel` encendidos (antes iba con `terrain={false}`
 * a propósito, para ver "la foto y no el modelado del suelo" — pero eso dejó
 * este mini-mapa desactualizado frente al mapa principal, que sí muestra
 * relieve 3D y vegetación: reportado explícitamente, "en el recuadro al
 * momento de dimensionar no muestra ese 3D vectorial con relieve y
 * vegetación"). Mismo criterio en los dos: ver dónde sembrar es más fácil
 * con el terreno real a la vista, no menos.
 */
const PintorMecates = ({ vertices, celdas, onCambio, expandidas, onCambioExpandidas }) => {
    // Arranca SIN cultivo elegido. Preseleccionar maíz hacía que el primer
    // roce sobre el mapa pintara algo que nadie había pedido, y además quitaba
    // el estado "solo mirar" —que es donde se inspeccionan medidas y se parten
    // mecates— nada más entrar. Que no haya pincel es el estado neutro correcto
    // para empezar; el rótulo de la paleta ya dice qué hacer.
    const [pincel, setPincel] = useState(null);
    // Base del mini-mapa: 'ciudad3d' (edificios reales, vectorial — la que
    // usa el mapa principal ahora) por defecto, con opción de volver al
    // satélite ("legacy") — antes este mapa SIEMPRE renderizaba satélite sin
    // que hubiera forma de cambiarlo, quedando desactualizado frente al
    // resto de la app (reportado: "renderiza un mapa legacy en vez del que
    // ya tenemos"). Solo estas dos, no las tres bases del mapa principal:
    // aquí no hace falta topográfico (curvas de nivel), y exponer las tres
    // sería ruido para una decisión que es "foto real o dibujo esquemático".
    const [baseLayerPintor, setBaseLayerPintor] = useState(BASE_LAYERS.CIUDAD3D);
    // El mapa vive en ESTADO y no en un ref: los efectos de abajo tienen que
    // volver a correr cuando esté listo para engancharle los eventos del
    // pincel. Con un ref, `onReady` lo asignaba pero no re-renderizaba, así
    // que el efecto se había ejecutado ya con `null` y no se registraba nada:
    // el pincel no pintaba (medido).
    const [mapa, setMapa] = useState(null);
    // Última celda que el pincel tocó — el botón "Expandir" (ver más abajo)
    // opera sobre ESTA, no sobre una selección aparte: no hacía falta
    // inventar un gesto nuevo de "seleccionar" cuando pintar ya dice cuál es
    // la celda en la que el usuario está trabajando ahora mismo.
    const [ultimaCelda, setUltimaCelda] = useState(null);
    // Tapa el mapa hasta que las teselas terminan de llegar (ver `alListo`).
    // Con un techo de tiempo: en el mapa PRINCIPAL 'idle' puede tardar mucho
    // o no llegar por los protocolos propios (dosel, relieve híbrido) — aquí
    // no aplica, es satélite plano sin relieve, pero por si acaso una red
    // lenta se queda a medias, mejor destapar tarde que dejarlo tapado para
    // siempre (el mismo error que ya se corrigió en AppHeader.jsx).
    const [cargando, setCargando] = useState(true);
    const contenedorRef = useRef(null);
    // El pincel y el reparto se leen desde los manejadores de puntero, que se
    // registran una sola vez. Con el valor capturado del render se quedarían con
    // el cultivo que estaba elegido al montar.
    //
    // Se asignan en un efecto y no en el cuerpo del render: escribir un ref
    // durante el render rompe las garantías de React (y lo marca el linter).
    // Mismo patrón que TabPill.jsx.
    const pincelRef = useRef(pincel);
    const celdasRef = useRef(celdas);
    const onCambioRef = useRef(onCambio);
    // Mecate FIJADO por un toque: se queda señalado aunque el puntero se vaya.
    // Sin esto, alejar el ratón borraba la selección y con ella el botón
    // "Partir en 4", así que no había forma de llegar a pulsarlo.
    // En ESTADO y no solo en ref: los botones de acción sobre el mecate
    // ("Partir en 4", "Quitar") tienen que aparecer solo cuando hay algo
    // FIJADO por un toque, no al pasar el ratón por encima — con hover
    // aparecían y desaparecían solos mientras movías el puntero, lo que se
    // leía como parpadeo. Un ref no re-renderiza, así que no sirve para eso.
    const [celdaFijada, setCeldaFijada] = useState(null);
    const fijadaRef = useRef(null);
    useEffect(() => { fijadaRef.current = celdaFijada; }, [celdaFijada]);
    // ¿Hay un gesto de puntero en curso? Mientras lo haya, el hover no manda:
    // el puntero está ocupado moviendo o girando el mapa.
    const gestoActivoRef = useRef(false);
    useEffect(() => { pincelRef.current = pincel; }, [pincel]);
    useEffect(() => { celdasRef.current = celdas; }, [celdas]);
    useEffect(() => { onCambioRef.current = onCambio; }, [onCambio]);

    // El ancla de la rejilla es el primer vértice y NO cambia mientras dure el
    // alta: es lo que hace que la clave de cada celda sea siempre el mismo
    // trozo de tierra (ver utils/rejillaMecates.js).
    const origen = vertices[0];

    // ── Mecates completos + micromecates ────────────────────────────────────
    //
    // `celdasMecate` da los mecates de 20×20 de siempre. `microceldasBorde`
    // rellena, encima, los cuadros del borde que esa regla descarta (ver el
    // comentario de cabecera de utils/rejillaMecates.js) con cuadros más
    // chicos — eso es lo que antes quedaba como "área muerta" sin forma de
    // pintarse. `hojasVisibles` aplica, además, las expansiones MANUALES
    // ("Expandir" sobre un mecate ya elegido, más abajo): la celda expandida
    // desaparece de la lista y en su lugar aparecen sus 4 hijos.
    const celdasCompletas = useMemo(() => celdasMecate(vertices, origen), [vertices, origen]);
    const clavesCompletas = useMemo(() => new Set(celdasCompletas.map((c) => c.clave)), [celdasCompletas]);
    const microBorde = useMemo(
        () => microceldasBorde(vertices, origen, clavesCompletas),
        [vertices, origen, clavesCompletas],
    );
    const celdasBase = useMemo(() => [...celdasCompletas, ...microBorde], [celdasCompletas, microBorde]);
    const celdasParcela = useMemo(
        () => hojasVisibles(celdasBase, expandidas ?? new Set()),
        [celdasBase, expandidas],
    );
    const clavesValidas = useMemo(() => new Set(celdasParcela.map((c) => c.clave)), [celdasParcela]);
    const porClave = useMemo(
        () => new Map(celdasParcela.map((c) => [c.clave, c])),
        [celdasParcela],
    );
    // Solo las celdas CHICAS (micromecate de borde, o hijas de una expansión
    // manual — ambas tienen ':' en la clave): la búsqueda por punto-en-
    // polígono del pincel (más abajo) solo tiene que probar contra ESTAS, no
    // contra los 2500 mecates posibles de la parcela entera.
    const candidatosChicos = useMemo(
        () => celdasParcela.filter((c) => c.clave.includes(':')),
        [celdasParcela],
    );
    const candidatosChicosRef = useRef(candidatosChicos);
    useEffect(() => { candidatosChicosRef.current = candidatosChicos; }, [candidatosChicos]);

    const pintadas = useMemo(
        () => Object.entries(celdas)
            .filter(([clave]) => porClave.has(clave))
            .map(([clave, cultivo]) => ({
                clave,
                esquinas: porClave.get(clave).esquinas,
                color: colorDeCultivo(cultivo),
            })),
        [celdas, porClave],
    );

    // Líneas de los mecates. Sin relieve las dibuja MapView como capa plana
    // (con relieve las hace la capa 3D), así que hay que pasárselas.
    // MISMO `origen` que `celdasMecate` de arriba — antes cada una se
    // anclaba distinto (esta al centroide, celdasMecate al primer vértice) y
    // la rejilla blanca dibujada no coincidía con la celda que de verdad se
    // pintaba al tocar (reportado con capturas).
    //
    // `segmentosRejilla` solo traza las líneas de la rejilla de 20×20 — no
    // sabe nada de micromecates ni de expansiones manuales, así que sus
    // cuadros más chicos (los de `candidatosChicos`) no tendrían ni una
    // línea que los delimite. Se añaden sus 4 lados sueltos, uno por celda:
    // son pocas (nunca miles) y una línea repetida entre dos vecinas no se
    // nota — MapView las dibuja todas igual.
    const segmentosMicro = useMemo(() => candidatosChicos.flatMap((c) => (
        c.esquinas.map((v, i) => [v, c.esquinas[(i + 1) % c.esquinas.length]])
    )), [candidatosChicos]);
    const rejilla = useMemo(() => {
        const base = segmentosRejilla(vertices, origen);
        // `segmentosRejilla` solo conoce la rejilla de 20×20: barre múltiplos
        // del lado del mecate. Un cuadro PARTIDO no está en esa rejilla, así
        // que sus divisiones no se dibujaban — se partía en cuatro y en
        // pantalla no cambiaba nada (reportado: "partí en cuatro y no salen
        // las marcas de que quedó partido").
        //
        // Se añaden los lados de cada celda partida (las que llevan ':' en la
        // clave, ver rejillaMecates.js). Se pintan aunque no tengan cultivo:
        // la división es geometría de la parcela, no un dato del reparto.
        // DOS fuentes para los cuadros partidos, a propósito:
        //
        //   · `segmentosMicro` sale de `candidatosChicos` — los micromecates
        //     que la propia rejilla genera en el borde.
        //   · `partidos` sale de `celdasParcela`, que es la lista autoritativa
        //     de hojas pintables e incluye las que el usuario partió a mano
        //     con "Partir en 4".
        //
        // No siempre coinciden, y faltando una se quedaban divisiones sin
        // dibujar: se partía un mecate y en pantalla no cambiaba nada
        // (reportado). Una línea repetida entre las dos listas no se nota
        // —MapView las dibuja todas igual—, así que unirlas es más seguro que
        // apostar por cuál cubre cada caso.
        const partidos = celdasParcela
            .filter((c) => c.clave.includes(':'))
            .flatMap((c) => c.esquinas.map((punto, i) => [punto, c.esquinas[(i + 1) % c.esquinas.length]]));
        return [...base, ...segmentosMicro, ...partidos];
    }, [vertices, origen, celdasParcela, segmentosMicro]);

    const grupos = useMemo(() => gruposDeCultivo(celdas), [celdas]);
    const sinUsar = contarSinUsar(celdas);
    const sinAsignar = celdasParcela.length - Object.keys(celdas).length;

    // Desmarca TODAS las celdas de un cultivo (o de "Sin usar") de un solo
    // toque, en vez de tener que volver al mapa y borrarlas una a una —
    // pedido explícito: "un 'Ya repartido' si lo presiono debería tener una
    // tachita, si lo presiono debería desmarcar sus selecciones". Vuelven a
    // quedar SIN ASIGNAR (no en "Sin usar"): tocar el chip es "deshacer esto",
    // no "decidir que aquí no se siembra".
    const borrarGrupo = (valor) => {
        const resto = Object.fromEntries(
            Object.entries(celdas).filter(([, v]) => v !== valor),
        );
        onCambio(resto);
    };

    // ── Expandir un mecate en 4 micromecates ────────────────────────────────
    //
    // No hay un gesto aparte de "seleccionar": la última celda que el pincel
    // tocó (ultimaCelda, ver el efecto de pintado) ES la celda sobre la que
    // opera este botón — pintar YA dice en cuál está trabajando el usuario,
    // no hacía falta inventar otra interacción sobre el mapa.
    //
    // El cultivo que ya tuviera el mecate se HEREDA a los 4 hijos ("conservar
    // lo ya pintado como fondo"): si no se hace esto, expandir un mecate ya
    // sembrado lo dejaría con sus 4 pedazos en blanco de golpe, un retroceso
    // visible del reparto que el usuario ya había hecho.
    const profundidadDeClave = (clave) => clave.split(':').length - 1;
    // Solo con un mecate FIJADO (tocado), no con el simple hover: al pasar el
    // ratón, el botón aparecía y desaparecía cuadro a cuadro y era imposible
    // llegar a pulsarlo sin querer.
    const puedeExpandirse = celdaFijada != null
        && clavesValidas.has(celdaFijada)
        && profundidadDeClave(celdaFijada) < PROFUNDIDAD_MAX_EXPANDIR;

    // ── Medidas del mecate señalado ─────────────────────────────────────────
    //
    // Solo con el pincel SOLTADO: ahí tocar no pinta, así que un toque puede
    // significar "dime qué es esto". Con un cultivo armado, cada toque es una
    // pincelada y una ficha saliendo sería ruido encima de lo que estás
    // haciendo.
    //
    // El lado sale de la PROFUNDIDAD de la clave, no de medir el polígono: cada
    // nivel de expansión parte el mecate en cuatro, así que el lado se divide
    // entre dos por nivel. Es exacto y no depende de la proyección.
    const medidasSenaladas = (() => {
        if (pincel !== null || ultimaCelda == null || !porClave.has(ultimaCelda)) return null;
        const lado = MECATE_LADO_M / Math.pow(2, profundidadDeClave(ultimaCelda));
        const redondo = (v) => (Number.isInteger(v) ? v : v.toFixed(1));
        return {
            lado: redondo(lado),
            area: redondo(lado * lado),
            entero: profundidadDeClave(ultimaCelda) === 0,
        };
    })();

    // Dónde cae en pantalla el mecate señalado. Es lo que permite que la ficha
    // de medidas flote SOBRE él —como el indicador de "objeto interactivo" de
    // un juego— en vez de vivir pegada abajo, donde no se sabe a qué cuadro se
    // refiere.
    //
    // Se recalcula al mover el mapa: si no, la ficha se quedaría clavada
    // mientras el terreno se desplaza debajo y señalaría al cuadro equivocado.
    const fichaRef = useRef(null);
    useEffect(() => {
        const ficha = fichaRef.current;
        if (!mapa || !ficha || ultimaCelda == null || !porClave.has(ultimaCelda)) return;
        const celda = porClave.get(ultimaCelda);
        // Se escribe DIRECTO al DOM, sin pasar por estado. El evento 'move' del
        // mapa dispara decenas de veces por segundo: con `useState` cada una
        // re-renderizaría el pintor entero —mapa, paleta y recuentos— para
        // mover una ficha dos píxeles.
        const situar = () => {
            const pt = mapa.project(celda.centro);
            const caja = mapa.getCanvas().getBoundingClientRect();

            // Se queda DENTRO del mapa, siempre. Anclada solo por arriba, un
            // mecate cerca del borde superior empujaba la ficha fuera del
            // contenedor y acababa dibujándose sobre la interfaz del modal
            // (reportado con captura: "el mapa está por encima de la UI").
            //
            // Si no cabe encima del cuadro, se pone DEBAJO: sigue señalando el
            // mismo sitio y nunca se escapa.
            const ALTO_FICHA = 34;
            const MARGEN = 8;
            const cabeArriba = pt.y - ALTO_FICHA - MARGEN > 0;

            if (cabeArriba) {
                ficha.style.top = '';
                ficha.style.bottom = `calc(100% - ${pt.y}px + 0.5rem)`;
            } else {
                ficha.style.bottom = '';
                ficha.style.top = `${pt.y + MARGEN * 2}px`;
            }

            // Y en horizontal se recorta al ancho del mapa, para que no se
            // salga por los lados con un mecate pegado al borde.
            const mitad = ficha.offsetWidth / 2 || 70;
            const x = Math.min(Math.max(pt.x, mitad + MARGEN), caja.width - mitad - MARGEN);
            ficha.style.left = `${x}px`;
        };
        situar();
        mapa.on('move', situar);
        return () => mapa.off('move', situar);
    }, [mapa, ultimaCelda, porClave]);

    // Qué celda cae bajo un punto de pantalla. A nivel de componente porque la
    // usan DOS caminos —pintar y el hover de escritorio— y tienen que resolver
    // exactamente igual. Cuando el hover hacía su propia cuenta rápida no
    // encontraba los mecates PARTIDOS (reportado: "no es capaz de detectar las
    // superficies más pequeñas"): la aritmética solo conoce la rejilla de
    // 20×20, y una celda expandida ya no está en ella.
    const celdaEnPunto = useCallback((clienteX, clienteY) => {
        if (!mapa) return null;
        const rect = mapa.getCanvas().getBoundingClientRect();
        const lngLat = mapa.unproject([clienteX - rect.left, clienteY - rect.top]);
        const punto = [lngLat.lng, lngLat.lat];
        const clave = claveDeCelda(punto, origen);
        if (clavesValidas.has(clave)) return clave;
        // Rejilla partida: se busca por punto-en-polígono SOLO entre los
        // micromecates, nunca entre los 2500 posibles — a 60 fps mientras se
        // arrastra esto tiene que seguir siendo barato.
        const chica = candidatosChicosRef.current.find((c) => pointInRing(punto[0], punto[1], c.esquinas));
        return chica ? chica.clave : null;
    }, [mapa, origen, clavesValidas]);

    // ── El cursor dice qué hará el siguiente gesto ──────────────────────────
    //
    // Se quedaba siempre en "agarrar", también dentro de un mecate y con
    // cultivo elegido, así que no distinguía pintar de mover. Las clases y sus
    // cursores viven en el CSS; aquí solo se alternan.
    //
    // Se escriben sobre el LIENZO y no con una prop de React porque ese
    // elemento lo crea MapLibre, no este componente.
    useEffect(() => {
        if (!mapa) return;
        const lienzo = mapa.getCanvas();
        lienzo.classList.toggle('pintor__lienzo--pintando', pincel !== null);
        lienzo.classList.toggle('pintor__lienzo--agarrable', pincel === null);
    }, [mapa, pincel]);

    // ── Hover en escritorio ─────────────────────────────────────────────────
    //
    // Con ratón, pasar por encima ya es una intención: sin esto había que
    // TOCAR para saber qué mecate era, lo que en un ratón se siente como tener
    // que hacer clic para leer una etiqueta. Solo sin pincel armado — con un
    // cultivo elegido el puntero está para pintar, no para inspeccionar.
    //
    // Se registra solo si el aparato tiene puntero fino: en táctil `mousemove`
    // se emula tras el toque y encendería la ficha sin que nadie la pidiera.
    useEffect(() => {
        if (!mapa || pincel !== null) return;
        if (!window.matchMedia('(pointer: fine)').matches) return;

        const lienzo = mapa.getCanvas();
        const alMover = (ev) => {
            // Durante un gesto (arrastrar para mover, girar, inclinar) el hover
            // NO manda: el puntero está ocupado en otra cosa y señalar el
            // mecate que pasa por debajo mientras giras el mapa es ruido puro
            // (reportado: "aunque estoy presionando para mover el ángulo, el
            // mapa detecta el hover").
            if (gestoActivoRef.current) return;
            // Con un mecate FIJADO por un toque, el hover no lo pisa: fijar es
            // una decisión y pasar el ratón por encima no lo es.
            if (fijadaRef.current !== null) return;

            setUltimaCelda(celdaEnPunto(ev.clientX, ev.clientY));
        };
        // Al salir solo se apaga lo SEÑALADO por hover; si hay algo fijado por
        // un toque, se queda.
        const alSalir = () => { if (fijadaRef.current === null) setUltimaCelda(null); };

        lienzo.addEventListener('mousemove', alMover);
        lienzo.addEventListener('mouseleave', alSalir);
        return () => {
            lienzo.removeEventListener('mousemove', alMover);
            lienzo.removeEventListener('mouseleave', alSalir);
        };
    }, [mapa, pincel, celdaEnPunto]);

    const expandirUltimaCelda = () => {
        if (!puedeExpandirse || !onCambioExpandidas) return;
        const celda = porClave.get(celdaFijada);
        if (!celda) return;

        onCambioExpandidas(new Set([...(expandidas ?? []), celdaFijada]));

        const cultivoPadre = celdas[celdaFijada];
        if (cultivoPadre != null) {
            const nuevo = { ...celdas };
            delete nuevo[celdaFijada];
            subdividirCelda(celda).forEach((hijo) => { nuevo[hijo.clave] = cultivoPadre; });
            onCambio(nuevo);
        }
        // El foco pasa al PRIMER HIJO, no se apaga.
        //
        // Ponerlo a null dejaba dos problemas: se perdía la referencia visual
        // justo después de partir —no quedaba nada señalado, aunque acabaras de
        // trabajar ahí— y, peor, `fijadaRef` seguía apuntando a la clave del
        // PADRE, que ya no existe. Como el hover se calla mientras haya algo
        // fijado, dejaba de responder del todo y solo se recuperaba tocando
        // fuera del área (reportado: "si muevo el mouse no funciona el hover,
        // tengo que presionar fuera").
        //
        // Quedándose en un hijo, el foco sigue dentro del mecate que acabas de
        // partir —que es donde estabas trabajando— y la referencia es válida.
        const hijos = subdividirCelda(celda);
        const foco = hijos[0]?.clave ?? null;
        fijadaRef.current = foco;
        setCeldaFijada(foco);
        setUltimaCelda(foco);
    };

    // Franja del borde que ni el mecate completo NI los micromecates llegan a
    // cubrir — antes esto era simplemente "área muerta" sin forma de
    // pintarse (ver microceldasBorde en utils/rejillaMecates.js); ahora ya
    // es la EXCEPCIÓN, no la regla: solo queda un resto donde ni un cuadro de
    // 5 m cabe. Se suma el área REAL de cada celda hoja (no `.length *
    // MECATE_M2`: las hojas ya no son todas del mismo tamaño con los
    // micromecates). Umbral de MECATE_M2/2: por debajo es solo el redondeo
    // normal del recorte, no algo que valga la pena señalarle al usuario.
    const areaTotal = useMemo(() => areaPoligonoM2(vertices), [vertices]);
    const areaCubierta = useMemo(
        () => celdasParcela.reduce((acc, c) => acc + areaPoligonoM2(c.esquinas), 0),
        [celdasParcela],
    );
    const areaSinMecate = Math.max(0, areaTotal - areaCubierta);
    const hayBordeSinUsar = areaSinMecate > MECATE_M2 / 2;

    // ── Pincel y "mantener presionado para mover" ───────────────────────────
    //
    // Antes había un botón "Mover" que había que tocar para alternar entre
    // pintar y desplazar el mapa. Reportado como innecesario: "no es tan
    // necesario presionar un botón para poder mover... la acción de mover va
    // más allá de un simple click... debemos dejar presionado". Un toque o
    // arrastre CORTO pinta (como siempre); mantener el dedo quieto un
    // instante y LUEGO arrastrar mueve la cámara — el mismo gesto que
    // "mantener para arrastrar" de cualquier picker/lista con reordenamiento,
    // sin botón de por medio.
    //
    // El paneo se hace a MANO con `panBy` (no `mapa.dragPan` de MapLibre):
    // dragPan solo sabe reaccionar al pointerdown ORIGINAL, y aquí la
    // decisión de "esto es un paneo" se toma más tarde, a mitad del gesto —
    // encenderlo recién ahí no lo engancha. El gesto de dos dedos (girar/
    // inclinar) SÍ lo maneja MapLibre directo (dragRotate/touchZoomRotate,
    // encendidos siempre en `alListo`): un segundo dedo nunca es ambiguo con
    // pintar, así que no hace falta este mismo truco para eso.
    //
    // En ESCRITORIO, "sostener quieto y luego arrastrar" es MENOS natural
    // que con el dedo: un mouse en la mano tiende a moverse de inmediato al
    // arrastrar, así que rara vez llega a sostenerse los UMBRAL_MS sin
    // moverse (reportado: "no diste buen soporte para computadoras...").
    // Se suma ESPACIO+arrastrar como atajo EXPLÍCITO — la misma convención
    // de "mano" de Figma/Photoshop — que salta directo a "mover" sin esperar
    // el temporizador, sin quitar el gesto de sostener (que sigue sirviendo
    // en trackpad/touch de una laptop).
    const espacioRef = useRef(false);
    useEffect(() => {
        const alBajarTecla = (ev) => { if (ev.code === 'Space') espacioRef.current = true; };
        const alSoltarTecla = (ev) => { if (ev.code === 'Space') espacioRef.current = false; };
        window.addEventListener('keydown', alBajarTecla);
        window.addEventListener('keyup', alSoltarTecla);
        return () => {
            window.removeEventListener('keydown', alBajarTecla);
            window.removeEventListener('keyup', alSoltarTecla);
        };
    }, []);

    useEffect(() => {
        if (!mapa) return;
        const lienzo = mapa.getCanvas();
        // Milisegundos sostenido sin moverse para pasar a "mover", y píxeles
        // de margen antes de decidir que fue un arrastre franco (pintar) y
        // no un temblor del dedo quieto.
        const UMBRAL_MS = 280;
        const UMBRAL_PX = 6;
        let gesto = null; // { modo, pointerId, x0, y0, xUlt, yUlt, temporizador }

        const pintarEn = (ev) => {
            const clave = celdaEnPunto(ev.clientX, ev.clientY);
            if (clave === null) {
                // Toque en tierra sin mecate: suelta lo que hubiera fijado, que
                // es la forma natural de "quitar la selección".
                fijadaRef.current = null;
                setCeldaFijada(null);
                setUltimaCelda(null);
                return;
            }

            setUltimaCelda(clave);
            // Un toque FIJA el mecate: se queda señalado aunque el puntero se
            // vaya. Sin esto, alejar el ratón borraba la selección y con ella
            // el botón "Partir en 4", así que era imposible llegar a pulsarlo.
            //
            // Y tocar el que YA está fijado lo SUELTA: es el mismo gesto de ida
            // y vuelta que los chips de cultivo, y sin él la única forma de
            // deseleccionar era tocar fuera de la parcela, que no es evidente.
            if (fijadaRef.current === clave) {
                fijadaRef.current = null;
                setCeldaFijada(null);
                setUltimaCelda(null);
                return;
            }
            fijadaRef.current = clave;
            setCeldaFijada(clave);

            // SIN PINCEL no se pinta: solo se señala qué mecate hay bajo el
            // dedo (`setUltimaCelda` de arriba, que es lo que alimenta la
            // ficha flotante con sus medidas). Es el estado en el que se puede
            // mirar el reparto sin miedo a estropearlo de un roce.
            if (pincelRef.current === null) return;

            const actual = celdasRef.current;
            if (actual[clave] === pincelRef.current) return; // ya está así: no re-renderizar
            onCambioRef.current({ ...actual, [clave]: pincelRef.current });
        };

        const alBajar = (ev) => {
            if (ev.pointerType === 'mouse' && ev.button !== 0) return; // solo clic principal
            lienzo.setPointerCapture?.(ev.pointerId);
            gesto = { modo: 'indeciso', pointerId: ev.pointerId, x0: ev.clientX, y0: ev.clientY, xUlt: ev.clientX, yUlt: ev.clientY };
            // Desde aquí y hasta soltar, el hover se calla (ver su efecto).
            gestoActivoRef.current = true;

            // ── SIN PINCEL: arrastrar mueve, y punto ────────────────────────
            //
            // El gesto de "sostener quieto y luego arrastrar" existe porque con
            // un cultivo armado el arrastre YA significa pintar, y hacía falta
            // una vía para desplazar sin soltar la herramienta. Sin cultivo
            // elegido esa ambigüedad no existe: no hay nada que pintar, así que
            // arrastrar solo puede querer decir mover.
            //
            // Obligar igualmente a sostener era el problema en escritorio: con
            // trackpad, un arrastre suave nunca llega a los 280 ms quieto, así
            // que el mapa no se movía y había que hacer una pulsación firme
            // —lo que se siente como tener que "clicar fuerte" o dos veces—.
            //
            // La decisión NO se toma aquí sino en el primer movimiento (ver
            // `alMover`): al bajar el puntero todavía no se sabe si esto va a
            // ser un arrastre o un toque limpio, y un toque limpio sin pincel
            // sigue sirviendo para SEÑALAR el mecate y ver sus medidas.
            if (espacioRef.current) {
                // Espacio ya estaba presionado: es "mover" de una, sin
                // esperar el temporizador.
                gesto.modo = 'mover';
                lienzo.classList.add('pintor__lienzo--moviendo');
                return;
            }
            gesto.temporizador = setTimeout(() => {
                if (gesto?.modo === 'indeciso') {
                    gesto.modo = 'mover';
                    lienzo.classList.add('pintor__lienzo--moviendo');
                }
            }, UMBRAL_MS);
        };

        const alMover = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            if (gesto.modo === 'indeciso') {
                const dx = ev.clientX - gesto.x0;
                const dy = ev.clientY - gesto.y0;
                if (Math.hypot(dx, dy) <= UMBRAL_PX) return; // quieto: sigue indeciso
                clearTimeout(gesto.temporizador);

                // Sin pincel, un arrastre solo puede ser MOVER: no hay nada que
                // pintar. Se decide aquí, en el primer movimiento, y no al
                // bajar el puntero, para que un toque limpio siga señalando el
                // mecate (ver `alSubir`).
                if (pincelRef.current === null) {
                    gesto.modo = 'mover';
                    lienzo.classList.add('pintor__lienzo--moviendo');
                    gesto.xUlt = ev.clientX;
                    gesto.yUlt = ev.clientY;
                    return;
                }

                // Con pincel: se movió antes de sostenerse, arrastre franco,
                // es pintar.
                gesto.modo = 'pintar';
                pintarEn(ev);
                return;
            }
            if (gesto.modo === 'pintar') { pintarEn(ev); return; }
            // 'mover': desplaza la cámara por el delta desde el último punto.
            const dx = ev.clientX - gesto.xUlt;
            const dy = ev.clientY - gesto.yUlt;
            gesto.xUlt = ev.clientX;
            gesto.yUlt = ev.clientY;
            mapa.panBy([-dx, -dy], { duration: 0 });
        };

        const alSubir = (ev) => {
            if (!gesto || ev.pointerId !== gesto.pointerId) return;
            clearTimeout(gesto.temporizador);
            // Toque quieto y breve, sin llegar al umbral de "mover": un
            // simple toque también pinta esa celda, como siempre.
            if (gesto.modo === 'indeciso') pintarEn(ev);
            lienzo.classList.remove('pintor__lienzo--moviendo');
            lienzo.releasePointerCapture?.(gesto.pointerId);
            gesto = null;
            gestoActivoRef.current = false;
        };

        lienzo.addEventListener('pointerdown', alBajar);
        lienzo.addEventListener('pointermove', alMover);
        // También en `window`: si el gesto se corta fuera del lienzo (el dedo
        // sale, el navegador cancela el puntero) sin esto se quedaría pintando
        // para siempre. Es el mismo fallo que tuvo la pastilla de pestañas.
        window.addEventListener('pointerup', alSubir, true);
        window.addEventListener('pointercancel', alSubir, true);

        return () => {
            if (gesto) clearTimeout(gesto.temporizador);
            lienzo.removeEventListener('pointerdown', alBajar);
            lienzo.removeEventListener('pointermove', alMover);
            window.removeEventListener('pointerup', alSubir, true);
            window.removeEventListener('pointercancel', alSubir, true);
        };
    }, [mapa, celdaEnPunto]);

    // ── Remedir al cambiar de tamaño ────────────────────────────────────────
    //
    // El mapa se crea mientras el modal todavía está ANIMANDO su entrada, así
    // que mide el contenedor a un tamaño que no es el definitivo: el lienzo
    // quedaba cortado, con una franja en blanco a un lado (reportado con
    // captura). Un ResizeObserver sobre el contenedor lo arregla para todos los
    // casos —apertura del modal, giro del aparato, cambio de ventana— sin tener
    // que acertar el momento exacto.
    useEffect(() => {
        if (!mapa) return;
        const caja = contenedorRef.current;
        if (!caja) return;
        const ro = new ResizeObserver(() => mapa.resize());
        ro.observe(caja);
        // Una pasada de entrada: si el observer llega tarde, el mapa ya nació
        // con la medida mala y nadie la corregiría.
        mapa.resize();
        return () => ro.disconnect();
    }, [mapa]);

    const alListo = (instancia) => {
        setMapa(instancia);
        // Encuadre al polígono con margen: el alta se abre viendo la parcela
        // entera, no el centro del estado.
        const lngs = vertices.map((v) => v[0]);
        const lats = vertices.map((v) => v[1]);
        instancia.fitBounds(
            [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
            { padding: 36, duration: 0, maxZoom: 20 },
        );

        // Rango de zoom DINÁMICO, centrado en el zoom que ESTE encuadre acaba
        // de calcular — no un rango fijo igual para cualquier parcela.
        // Con un rango fijo (14-20) una parcela grande se veía bien, pero
        // una chica (unas decenas de m², como una esquina de milpa) dejaba
        // alejar tanto que se perdía como un punto minúsculo en medio de la
        // selva — reportado con captura ("zoom out exagerado... debe ser
        // dinámico en base a lo seleccionado"). Se lee DESPUÉS de
        // `fitBounds`: con `duration: 0` la cámara ya está en su posición
        // final, sin esperar animación, así que `getZoom()` da el zoom que
        // esta parcela en concreto necesita.
        //
        // El margen hacia AFUERA es más CHICO que hacia adentro (+5) a
        // propósito: alejar demasiado seguía perdiendo la parcela entre las
        // vecinas del pueblo. Se ajustó DOS veces con capturas de
        // referencia (primero -3, después -1.5, las dos seguían dejando
        // alejar de más) hasta -0.75 — acercar de más nunca pierde la
        // parcela de vista, solo la agranda, así que ahí hay más margen sin
        // castigar nada.
        const zoomIdeal = instancia.getZoom();
        instancia.setMinZoom(Math.max(10, zoomIdeal - 0.75));
        instancia.setMaxZoom(Math.min(22, zoomIdeal + 5));

        // `dragPan` de MapLibre se queda APAGADO siempre: el paneo lo hace a
        // mano el efecto de más arriba (`panBy`, tras mantener presionado),
        // porque dragPan solo reacciona al pointerdown original y aquí la
        // decisión de "esto es un paneo" se toma más tarde, a mitad del
        // gesto. `dragRotate`/`touchZoomRotate` SÍ se dejan encendidos: un
        // segundo dedo (girar/inclinar) nunca es ambiguo con pintar, así que
        // no compite con el pincel y no necesita el mismo truco.
        instancia.dragPan.disable();
        instancia.dragRotate.enable();
        instancia.touchZoomRotate.enable();

        // Zoom +/- y compás — antes solo se podía hacer zoom con
        // pellizco/rueda, sin ningún control visible (reportado: "en el mapa
        // anexa poner hacer zoom in zoom out y mover la cámara en el
        // ángulo"). Directo con la instancia de MapLibre, no vía la prop
        // `navControl` de MapView: esa prop trae TAMBIÉN el botón de "Capas
        // de datos" y el buscador, que aquí no pintan nada — solo hace falta
        // este control suelto.
        //
        // `visualizePitch: true`: con `false` el compás SOLO reinicia el
        // ángulo (un clic, vuelve al norte) y no había ninguna otra manera
        // de INCLINAR la cámara en un mapa tan chico como este, donde el
        // gesto de dos dedos es difícil de acertar (reportado: "no puedo
        // mover el ángulo... moverme en los grados necesarios"). Con
        // `true`, el botón del compás se puede ARRASTRAR para inclinar y
        // girar a mano. El arrastre del compás es propio del control (sus
        // propios manejadores sobre el botón) y NO pasa por
        // dragRotate/touchZoomRotate — no compite con el pincel porque el
        // botón vive fuera del lienzo del mapa.
        instancia.addControl(
            new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }),
            'top-right',
        );

        // `once('idle')`: 'load' (lo que ya dispara `onReady`) solo dice que
        // el ESTILO está listo, no que las teselas de la foto ya llegaron —
        // se veía la parcela a medio cargar, con huecos, justo cuando el
        // usuario más necesita ver el terreno completo para repartir bien
        // (reportado: "debe cargarse... de tal forma que sea todo
        // delimitado"). `idle` sí espera a que no quede nada pendiente.
        instancia.once('idle', () => setCargando(false));
        // Techo de 8s (antes 4s): con terreno + dosel + Ciudad 3D encendidos
        // hay bastante más por bajar que la sola foto de antes (DEM, dosel,
        // calles/edificios vectoriales), así que 4s se quedaba corto en una
        // red lenta y destapaba el mapa a medio cargar. Sigue siendo un
        // TECHO, no lo normal: si 'idle' llega antes (caso común), ese es el
        // que manda.
        setTimeout(() => setCargando(false), 8000);
    };

    return (
        <div className="pintor">
            <div className="pintor__mapa" ref={contenedorRef}>
                <MapView
                    center={vertices[0]}
                    zoom={17}
                    // Sin límites fijos aquí: el rango de zoom se calcula en
                    // `alListo`, DESPUÉS de saber a qué zoom cae esta parcela
                    // en concreto (ver el porqué ahí — antes un rango fijo
                    // dejaba alejar demasiado a las parcelas chicas).
                    dibujo={vertices}
                    dibujoCerrado
                    celdasPintadas={pintadas}
                    // Con la vista 3D, los edificios se atenúan: aquí lo que
                    // importa es el reparto pintado sobre el suelo, y un
                    // edificio opaco lo tapaba sin dejar rastro de si ese
                    // mecate estaba pintado.
                    edificiosTenues={baseLayerPintor === BASE_LAYERS.CIUDAD3D}
                    celdaResaltada={ultimaCelda != null && porClave.has(ultimaCelda)
                        ? porClave.get(ultimaCelda).esquinas
                        : null}
                    rejilla={rejilla}
                    baseLayer={baseLayerPintor}
                    // Relieve 3D + vegetación, como el mapa principal (ver el
                    // comentario grande de arriba del componente).
                    terrain
                    mostrarDosel
                    onReady={alListo}
                    style={{ position: 'absolute', inset: 0 }}
                />
                {cargando && (
                    <div className="pintor__cargando" aria-hidden="true">
                        <IonSpinner name="crescent" />
                    </div>
                )}

                {/* Alternar entre la base vectorial (edificios reales, la
                    que usa el mapa principal) y la foto satelital "legacy".
                    Único botón flotante que queda sobre el mapa — "Mover" se
                    quitó (ver el efecto de presión sostenida más arriba). */}
                <button
                    type="button"
                    className="pintor__control"
                    aria-pressed={baseLayerPintor === BASE_LAYERS.SATELITE}
                    aria-label={baseLayerPintor === BASE_LAYERS.CIUDAD3D ? 'Ver foto satelital' : 'Ver edificios 3D'}
                    onClick={() => setBaseLayerPintor((v) => (
                        v === BASE_LAYERS.CIUDAD3D ? BASE_LAYERS.SATELITE : BASE_LAYERS.CIUDAD3D
                    ))}
                >
                    <IonIcon icon={baseLayerPintor === BASE_LAYERS.CIUDAD3D ? imageOutline : cubeOutline} aria-hidden="true" />
                </button>

                {/* Aparece con un mecate SEÑALADO, haya pincel o no: señalar y
                    partir son la misma intención ("quiero trabajar este
                    cuadro") y obligar a elegir antes un cultivo para poder
                    partirlo no venía a cuento.

                    Lleva ETIQUETA, no solo icono. Un glifo suelto no dice
                    "esto parte el mecate en cuatro" por muy buen glifo que
                    sea, y el `title` solo lo ve quien tiene ratón y espera
                    encima. Con la palabra al lado se entiende en el primer
                    vistazo, también en táctil. */}
                {/* Soltar el foco, explícito. Tocar otra vez el mismo mecate
                    también lo suelta, pero eso hay que descubrirlo; y con el
                    dedo, volver a acertar el mismo cuadro para deseleccionarlo
                    es más difícil que darle a un botón. Solo aparece cuando hay
                    algo que soltar. */}
                {/* Los dos botones de abajo se MONTAN SIEMPRE y entran o
                    salen por CSS, en vez de aparecer y desaparecer del árbol.
                    Es lo que permite animar también la SALIDA: lo que React
                    quita del árbol ya no está para animarlo, y se reportó que
                    "Quitar" entraba y salía de golpe, sin liquid glass.

                    `inert` mientras está fuera: no basta con no verse, no debe
                    poder pulsarse ni recibir el foco del tabulador. */}
                <button
                    type="button"
                    className={`pintor__control pintor__control--soltar pintor__control--${celdaFijada != null ? 'dentro' : 'fuera'}`}
                    aria-label="Quitar la selección del mecate"
                    inert={celdaFijada == null ? '' : undefined}
                    onClick={() => { fijadaRef.current = null; setCeldaFijada(null); setUltimaCelda(null); }}
                >
                    <IonIcon icon={closeOutline} aria-hidden="true" />
                    <span className="pintor__control-texto">Quitar</span>
                </button>

                <button
                    type="button"
                    className={`pintor__control pintor__control--expandir pintor__control--${puedeExpandirse ? 'dentro' : 'fuera'}`}
                    aria-label="Partir este mecate en 4 más chicos"
                    inert={puedeExpandirse ? undefined : ''}
                    onClick={expandirUltimaCelda}
                >
                    {/* `gridOutline` (cuadrícula 2×2) y no `expandOutline`
                        (cuatro flechas hacia fuera): aquel es el glifo
                        universal de "pantalla completa" y aquí prometía
                        agrandar algo, que es justo lo contrario de partir
                        en cuatro. La cuadrícula ES el resultado. */}
                    <IonIcon icon={gridOutline} aria-hidden="true" />
                    <span className="pintor__control-texto">Partir en 4</span>
                </button>

                {/* Ficha con las medidas del mecate señalado. Flota abajo sobre
                    el mapa, donde no tapa la zona que se está mirando. */}
                {medidasSenaladas && (
                    <div
                        className="pintor__medidas"
                        role="status"
                        ref={fichaRef}
                    >
                        <strong>{medidasSenaladas.lado} × {medidasSenaladas.lado} m</strong>
                        <span className="pintor__medidas-area">{medidasSenaladas.area} m²</span>
                        {!medidasSenaladas.entero && (
                            <span className="pintor__medidas-nota">parte de un mecate</span>
                        )}
                    </div>
                )}
            </div>

            {/* Explica el resto sin cuadro del borde — ya no es la norma,
                es la EXCEPCIÓN: los micromecates (utils/rejillaMecates.js)
                rellenan casi todo lo que antes quedaba fuera partiendo el
                borde en cuadros de 10 y hasta 5 m. Solo queda un resto donde
                ni eso cabe. Tono NEUTRO, no de advertencia: es comportamiento
                esperado del recorte, no algo que el usuario tenga que
                corregir. */}
            {hayBordeSinUsar && (
                <p className="pintor__nota">
                    El borde de tu trazo deja ~{Math.round(areaSinMecate)} m² que ni un
                    micromecate de 5 m alcanza a cubrir. Esa franja no se pinta ni se
                    sembrará.
                </p>
            )}

            {/* Aviso ARRIBA de la paleta, no debajo del recuento: es lo primero
                que hay que leer antes de tocar los chips — "qué hacer" viene
                antes que "qué elegir" (reportado: la guía se perdía metida
                entre los chips, con poco contraste, un IonNote apagado).
                `IonChip color="warning"` en vez de texto suelto: color e
                icono reales de estado, no un tono gris que hay que leer con
                atención para notar que importa. */}
            {(sinAsignar > 0 || (grupos.length === 0 && sinUsar === 0)) && (
                <IonChip color="warning" className="pintor__aviso">
                    <IonIcon icon={informationCircleOutline} aria-hidden="true" />
                    <IonLabel>
                        {grupos.length === 0 && sinUsar === 0
                            ? 'Elige un cultivo abajo y toca o arrastra sobre los cuadros para pintarlo'
                            : `Faltan ${sinAsignar} mecates por repartir`}
                    </IonLabel>
                </IonChip>
            )}

            {/* Rótulo PERSISTENTE, no solo el aviso de arriba (que desaparece
                en cuanto hay algo pintado): la fila de chips por sí sola no
                deja claro que ES el selector de pincel — se leía como una
                lista de filtros o de información, no como "toca aquí para
                elegir qué pintar" (reportado: "no parece que algo me diga
                mira aquí, presiona para pintar"). */}
            <p className="pintor__etiqueta">Toca un cultivo y pinta sobre el mapa</p>

            {/* Paleta como CHIPS y no como IonSegment.
                El segmento obligaba a scroll horizontal —con ocho opciones no
                caben en el ancho de un teléfono— y encima recortaba la primera,
                que se veía a medias. Los chips fluyen a varias líneas y se
                adaptan solos a cualquier resolución, sin scroll oculto ni
                opciones cortadas. */}
            <div className="pintor__paleta" role="radiogroup" aria-label="Cultivo a repartir">
                {OPCIONES.map((o) => {
                    const activo = pincel === o.valor;
                    // "Sin usar" no es un cultivo — es la ausencia de uno — así
                    // que no se le puede dar una muestra de COLOR como a los
                    // demás sin que se lea como "un cultivo más" (reportado:
                    // "el chip para marcar sin uso... ¿puedes mejorar el cómo
                    // sale?"). Clase aparte (`pintor__pincel--sinusar`) para un
                    // trazo punteado en vez de relleno sólido — el lenguaje
                    // visual habitual de "vacío a propósito", no un color.
                    const esSinUsar = o.valor === SIN_USAR;
                    return (
                        <IonChip
                            key={o.valor}
                            role="radio"
                            aria-checked={activo}
                            className={`pintor__pincel${esSinUsar ? ' pintor__pincel--sinusar' : ''}${activo ? ' pintor__pincel--activo' : ''}`}
                            // Tocar el que YA está elegido lo DESELECCIONA. Sin
                            // esto no había forma de soltar el pincel: siempre
                            // quedaba un cultivo armado y cualquier arrastre
                            // pintaba, aunque solo quisieras mirar el mapa.
                            // Sin pincel, el arrastre mueve el mapa (ver el
                            // efecto de `dragPan` más abajo).
                            onClick={() => {
                                // Elegir cultivo suelta el mecate fijado: el
                                // fijado servía para inspeccionar y partir, y a
                                // partir de aquí el puntero vuelve a pintar.
                                fijadaRef.current = null;
                                setCeldaFijada(null);
                                setPincel(activo ? null : o.valor);
                            }}
                        >
                            {o.icono
                                ? <IonIcon icon={o.icono} aria-hidden="true" />
                                : <span className="pintor__muestra" style={{ background: o.color }} aria-hidden="true" />}
                            <IonLabel>{o.etiqueta}</IonLabel>
                            {/* Equis DENTRO del chip elegido: es lo que dice
                                que se puede soltar. Sin ella, que tocar el
                                activo lo desmarcara era un secreto — no había
                                nada en pantalla que lo insinuara. Solo la
                                lleva el activo, así que la fila en reposo no se
                                llena de aspas. */}
                            {activo && (
                                <IonIcon
                                    className="pintor__pincel-quitar"
                                    icon={closeOutline}
                                    aria-hidden="true"
                                />
                            )}
                        </IonChip>
                    );
                })}
            </div>

            {/* Mismo motivo que el rótulo de la paleta: la fila de chips de
                abajo no decía por sí sola "esto es lo que ya pintaste"
                (reportado: "la parte de abajo no me dice mira estas áreas
                ya has pintado"). Solo aparece si hay algo que mostrar. */}
            {!(grupos.length === 0 && sinUsar === 0) && (
                <p className="pintor__etiqueta">Ya repartido</p>
            )}

            <div className="pintor__cuenta">
                {!(grupos.length === 0 && sinUsar === 0) && (
                    <>
                        {grupos.map((g) => (
                            <IonChip
                                key={g.cultivo}
                                className="pintor__chip"
                                onClick={() => borrarGrupo(g.cultivo)}
                                aria-label={`Quitar ${g.cultivo} de ${g.mecates} mecates`}
                            >
                                <span className="pintor__muestra" style={{ background: colorDeCultivo(g.cultivo) }} aria-hidden="true" />
                                <IonLabel>{g.cultivo} {g.mecates}</IonLabel>
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </IonChip>
                        ))}
                        {sinUsar > 0 && (
                            <IonChip
                                className="pintor__chip"
                                onClick={() => borrarGrupo(SIN_USAR)}
                                aria-label={`Quitar "Sin usar" de ${sinUsar} mecates`}
                            >
                                <span className="pintor__muestra" style={{ background: colorDeCultivo(SIN_USAR) }} aria-hidden="true" />
                                <IonLabel>Sin usar {sinUsar}</IonLabel>
                                <IonIcon icon={closeOutline} aria-hidden="true" />
                            </IonChip>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default PintorMecates;
