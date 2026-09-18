import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import ListaVacia from '../components/ListaVacia';
import { avisoOk, avisoError } from '../utils/avisos';
import { preguntarPorElPar, fraseDeResultado } from '../utils/confirmarBorradoPar';
import { limiteProyectos } from '../utils/dimensionamiento';
import {
    IonGrid, IonRow, IonCol, IonFab, IonFabButton, IonIcon, IonCheckbox,
    IonList, IonListHeader, IonLabel, IonItem, IonNote, IonButton, IonButtons,
    useIonAlert, useIonViewWillEnter,} from '@ionic/react';
import {
    addOutline, checkmarkDoneOutline, closeOutline, eyeOffOutline, eyeOutline,
    refreshOutline, trashOutline,
} from 'ionicons/icons';
import { useIonRouter } from '@ionic/react';
import AppLayout from '../components/AppLayout';
import BarraSeleccionMasiva from '../components/BarraSeleccionMasiva';
import FabricaMiniaturas from '../components/FabricaMiniaturas';
import {
    ESTADO, consultarPermiso, ubicacionActual,
} from '../utils/permisoUbicacion';
import Mecates from '../components/Mecates';
import Paginador from '../components/Paginador';
import { usePaginaLocal } from '../utils/paginarLocal';
import { usePantallaVisible } from '../utils/cargaPerezosa';
import useSeleccionMasiva from '../hooks/useSeleccionMasiva';
import { avisarResultadoMasivo } from '../utils/accionMasiva';
import { consumirAbrirDetalle, pedirSenalarProyecto, pedirAbrirProyectos } from '../utils/parcelasGuardadas';
import { MAX_PROYECTOS_POR_USUARIO } from '../data/limites';
import AvisoLimiteParcelas from '../components/AvisoLimiteParcelas';
import '../components/Mecates.css';
import { SkeletonCard, SkeletonList } from '../components/LoadingSkeletons';
import RequiereCuenta from '../components/ui/RequiereCuenta';
import { useAuth } from '../context/AuthContext';
import {
    obtenerParcelasTrazadas, parcelasTrazadasCargando, onCambioParcelasTrazadas,
    recargarParcelasTrazadas, pedirModoDibujo, borrarParcelasTrazadas,
    obtenerParcelasEliminadas, restaurarParcelaTrazada, eliminarParcelaTrazadaPermanente,
    eliminarParcelasTrazadasPermanente, restaurarParcelasTrazadas, listarParcelasPaginado,
} from '../utils/parcelasGuardadas';

// Cuánto esperar tras la última tecla antes de pedirle al servidor la
// búsqueda — ni una petición por letra, ni una espera que se sienta lenta.
const DEBOUNCE_BUSQUEDA_MS = 350;

const MiParcelaPage = () => {
    const { esInvitado, invitadoPuedeDimensionar } = useAuth();
    const router = useIonRouter();

    // Para subir el scroll al tope al cambiar de página (ver
    // `irAPaginaParcelas` más abajo): quedarse a media pantalla en la página
    // 2 con la 1 fuera de vista no dice qué cambió ni deja ver el paginador,
    // que es justo el control que se acaba de tocar.
    const contentRef = useRef(null);

    // ── Abrir cuando la lista ESTÉ, no antes ───────────────────────────────
    //
    // Al llegar desde otra pantalla, aquí todavía no hay parcelas: se están
    // pidiendo. Abrir el detalle en ese momento es abrirlo sobre una lista
    // vacía —el modal aparece, la lista llega, todo se repinta— y eso es el
    // parpadeo que se veía al pulsar "Ver el dimensionamiento".
    //
    // Se espera a que la carga termine y solo entonces se deja pasar. Si al
    // terminar esa parcela no está —se borró, o está en otra página de la
    // lista— la petición se descarta en vez de quedarse esperando para
    // siempre.
    const [listoParaAbrir, setListoParaAbrir] = useState(false);
    // ── Qué parcela hay que abrir al llegar ────────────────────────────────
    //
    // La petición la deja Mi Resumen (`pedirAbrirDetalle`) antes de navegar.
    // Vive AQUÍ y no en cada tarjeta, y no es un detalle de dónde ponerlo:
    // la lista se recarga nada más montar la pantalla, así que las tarjetas
    // se vuelven a crear y cualquier estado suyo se pierde. Con la petición
    // dentro de la tarjeta el detalle se abría y se cerraba solo un instante
    // después — reportado tal cual.
    //
    // Se lee al ENTRAR a la pantalla, no al montarla. La diferencia es todo:
    // Ionic mantiene montadas las páginas de las otras pestañas, así que
    // esta se monta UNA VEZ por sesión de la aplicación. Leyendo la petición
    // en el inicializador de `useState`, la primera visita funcionaba y
    // todas las siguientes no: el botón "Calcular" del aviso de "parcela
    // guardada" dejaba su petición, navegaba, y aquí no la leía nadie porque
    // el componente ya estaba montado de antes. Reportado tal cual: "lo
    // presioné y no redirigió, tuve que ir yo manualmente".
    //
    // `useIonViewWillEnter` es el que corre en CADA entrada a la pestaña. Se
    // conserva además la lectura al montar para la primerísima visita, donde
    // el ciclo de vista puede llegar después del primer pintado; la petición
    // se gasta al leerla, así que la segunda lectura devuelve null y no
    // vuelve a abrir nada.
    const [idAAbrir, setIdAAbrir] = useState(consumirAbrirDetalle);
    useIonViewWillEnter(() => {
        const pedido = consumirAbrirDetalle();
        if (!pedido) return;
        setIdAAbrir(pedido);
        // La puerta de "espera a que la lista esté" se vuelve a cerrar: si
        // quedó abierta de una visita anterior, el detalle se abriría sobre
        // la lista vieja antes de que llegue la nueva.
        setListoParaAbrir(false);
    });

    // Adónde ir cuando algo no se puede borrar porque otra cosa lo retiene.
    // El backend manda la ruta junto con el bloqueo (`bloqueado_por`): es
    // quien sabe qué registro estorba, así que es quien dice dónde se ve.
    //
    // Y se deja PEDIDO que lo señale antes de navegar, no después. Llegar a
    // una pantalla con veinte renglones y que uno sea el que buscas no ayuda
    // si no se sabe cuál, y el proyecto puede caer en cualquier página de una
    // lista paginada. La petición se deja primero porque la pantalla de
    // destino la consume al montarse: dejarla después de `push` sería
    // dejarla tarde.
    const irABloqueo = (bloqueo) => {
        if (!bloqueo?.ruta) return;
        if (bloqueo.tipo === 'proyecto') {
            if (bloqueo.id != null) {
                pedirSenalarProyecto(bloqueo.id);
            } else {
                // El caso de varios bloqueos distintos (accionMasiva.js):
                // no hay UNO al que señalar, pero sí hay que abrir la
                // pestaña de Proyectos y no quedarse en la de arranque
                // ("Resumen"), que es justo lo que pasaba sin esto.
                pedirAbrirProyectos();
            }
        }
        router.push(bloqueo.ruta, 'forward');
    };
    const [presentAlert] = useIonAlert();
    const visible = usePantallaVisible();

    // Vista "Parcelas eliminadas" — aparte de la lista principal (nunca
    // mezclada con nada de Auditoría, que ni existe para un usuario final).
    const [verEliminadas, setVerEliminadas] = useState(false);
    const [eliminadas, setEliminadas] = useState([]);
    const [cargandoEliminadas, setCargandoEliminadas] = useState(false);

    const cargarEliminadas = () =>
        Promise.resolve().then(() => setCargandoEliminadas(true))
            .then(() => obtenerParcelasEliminadas())
            .then(setEliminadas)
            .catch(() => setEliminadas([]))
            .finally(() => setCargandoEliminadas(false));

    useEffect(() => {
        if (verEliminadas && visible) cargarEliminadas();
    }, [verEliminadas, visible]);

    // Recuperar: se pregunta por el par igual que al borrar. Sin esto,
    // recuperar una parcela la devolvía SIN su cálculo y había que ir a
    // Proyectos a rescatarlo aparte — el mismo salto entre menús, en
    // sentido contrario. Se ofrece siempre en la papelera: desde aquí no
    // se sabe si su cálculo también está caído (la lista de eliminadas no
    // trae `propuesta`), y pedirlo de más es inocuo — el servidor solo
    // levanta los que de verdad estén en la papelera.
    const restaurar = async (p) => {
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: '¿Recuperar esta parcela?',
            message: `«${p.nombre}» vuelve a tus parcelas.`,
            nota: 'Si su cálculo también está en la papelera, puede volver con ella.',
            hayPar: true,
            solo: 'Solo la parcela',
            conPar: 'La parcela y su cálculo',
            destructivo: false,
        });
        if (!ok) return;
        try {
            const r = await restaurarParcelaTrazada(p.id.split('-')[1], { conProyecto: conPar });
            setEliminadas((prev) => prev.filter((x) => x.id !== p.id));
            avisoOk(fraseDeResultado({
                verbo: 'recuperada', verboPar: 'recuperados', cuantas: 1,
                singular: `«${p.nombre}»`, plural: 'parcelas',
                pares: r?.proyectos ?? 0,
                parSingular: 'su cálculo', parPlural: 'sus cálculos',
            }));
        } catch (err) {
            avisoError(err, 'No se pudo restaurar.');
        }
    };

    // ── Purgar: aquí estaba el recorrido de cuatro pasos ────────────────
    //
    // El servidor contesta 409 mientras exista el proyecto de la parcela
    // (clave ajena `ON DELETE NO ACTION`), así que borrar el par del todo
    // era: papelera → ir a Proyectos → purgar el proyecto → volver →
    // purgar la parcela. Con "y su cálculo" es un paso, y el 409 ya no
    // aparece. El botón de "solo la parcela" se queda: purgar un cálculo
    // sin querer no puede ser el camino por omisión, y el aviso de
    // bloqueo con su botón "Ver el proyecto" sigue sirviendo a quien lo
    // elija.
    const eliminarPermanente = async (p) => {
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: 'Eliminar permanentemente',
            message: `Esto borra «${p.nombre}» para siempre. No se puede deshacer.`,
            nota: 'Su cálculo guardado, si lo tiene, bloquea el borrado a menos '
                + 'que se vaya con ella.',
            hayPar: true,
            solo: 'Solo la parcela',
            conPar: 'La parcela y su cálculo',
        });
        if (!ok) return;
        try {
            const r = await eliminarParcelaTrazadaPermanente(
                p.id.split('-')[1], { conProyecto: conPar });
            setEliminadas((prev) => prev.filter((x) => x.id !== p.id));
            avisoOk(fraseDeResultado({
                verbo: 'borrada del todo', verboPar: 'borrados del todo', cuantas: 1,
                singular: `«${p.nombre}»`, plural: 'parcelas',
                pares: r?.proyectos ?? 0,
                parSingular: 'su cálculo', parPlural: 'sus cálculos',
            }));
        } catch (err) {
            // Si lo que estorba es otro registro, el aviso lleva hasta él.
            // El backend dice cuál y dónde (`bloqueado_por`), así que aquí
            // no hay que adivinar ninguna ruta.
            const bloqueo = err?.data?.bloqueado_por;
            avisoError(err, 'No se pudo eliminar.', bloqueo?.ruta ? {
                texto: 'Ver el proyecto',
                onClick: () => irABloqueo(bloqueo),
            } : null);
        }
    };

    // Las parcelas del usuario, de verdad — ya no hay lista de ejemplo con
    // la que mezclarlas (pages/data/mecates.data.js quedó solo para los
    // colores de estadoProyecto que sigue leyendo MecateCard.jsx).
    const [todas, setTodas] = useState(obtenerParcelasTrazadas);

    // ── El buscador de escritorio, filtrando DE VERDAD (en el servidor) ──
    //
    // Por NOMBRE, MUNICIPIO y CULTIVO, que son las tres formas en que alguien
    // se refiere a una parcela suya: "la de Progreso", "la del frijol", "la
    // Chingatumadesas". Buscar solo por nombre obligaría a recordar cómo se
    // llamó cada una.
    //
    // Antes filtraba en el navegador sobre `todas` (la descarga completa que
    // ya hace falta igual para las miniaturas y el relleno de cupo de abajo)
    // — funcionaba, pero era buscar sin tocar el backend, que es justo lo
    // que se reportó: "no solicita backend, solo filtra a nivel frontend".
    // Ahora `?q=` lo resuelve `listar_parcelas` (app/gis/routes.py) contra
    // la base, sin acentos (`translate()`, sin extensión que instalar) —
    // mismo criterio que ya tenía `normalizarBusqueda` aquí.
    //
    // `filtro` es lo que se ve en la caja, al toque; `busqueda` es lo que de
    // verdad se manda, con un respiro (`DEBOUNCE_BUSQUEDA_MS`) para no
    // disparar una petición por cada tecla.
    const [filtro, setFiltro] = useState('');
    const [busqueda, setBusqueda] = useState('');
    useEffect(() => {
        const t = setTimeout(() => setBusqueda(filtro.trim()), DEBOUNCE_BUSQUEDA_MS);
        return () => clearTimeout(t);
    }, [filtro]);

    const enBusqueda = Boolean(busqueda);
    const [paginaBusqueda, setPaginaBusqueda] = useState(1);
    // Nueva búsqueda = empezar de la página 1: quedarse en la 2 de la
    // búsqueda anterior no tiene ningún sentido para la nueva. Diferido un
    // microtask: encender/apagar estado dentro del cuerpo del efecto
    // encadena un render extra (react-hooks/set-state-in-effect). Mismo
    // recurso que ya usan las demás pantallas.
    useEffect(() => { Promise.resolve().then(() => setPaginaBusqueda(1)); }, [busqueda]);

    const [resultadoBusqueda, setResultadoBusqueda] = useState(null); // { parcelas, meta } | null
    const [buscando, setBuscando] = useState(false);
    useEffect(() => {
        if (!enBusqueda) {
            Promise.resolve().then(() => setResultadoBusqueda(null));
            return undefined;
        }
        let vivo = true;
        Promise.resolve().then(() => { if (vivo) setBuscando(true); });
        listarParcelasPaginado({ pagina: paginaBusqueda, porPagina: 3, q: busqueda })
            .then((r) => { if (vivo) setResultadoBusqueda(r); })
            .catch(() => {
                if (!vivo) return;
                setResultadoBusqueda({
                    parcelas: [], meta: { total: 0, pagina: 1, por_pagina: 3, paginas: 1, paginado: true },
                });
            })
            .finally(() => { if (vivo) setBuscando(false); });
        return () => { vivo = false; };
    }, [enBusqueda, busqueda, paginaBusqueda]);

    // Rellena con huecos (`null`) hasta el límite del piloto — pero solo sin
    // buscador puesto: mezclar resultados de una búsqueda con "espacio
    // libre" no significa nada, ahí solo interesa lo que de verdad coincide.
    // Con el relleno, el paginador (abajo) enseña SIEMPRE la capacidad
    // completa — de 3 en 3 — aunque todavía no exista ni una parcela.
    // El cupo REAL del piloto, del servidor. Se vuelve a pedir cuando
    // cambia la lista de parcelas (borrar, restaurar o calcular lo mueve) y
    // al entrar a la pantalla: es un número chico y la alternativa era
    // calcularlo aquí mal.
    const [cupo, setCupo] = useState(null);
    const refrescarCupo = useCallback(() => {
        limiteProyectos().then(setCupo).catch(() => setCupo(null));
    }, []);

    // ── Los huecos son del TOPE DE CÁLCULOS, no del de parcelas ─────────
    //
    // Se calculaban con `MAX - todas.length`, o sea contando PARCELAS. Y el
    // tope del piloto es de dimensionamientos: el servidor cuenta proyectos
    // vivos cuya parcela sigue viva (`_tope_de_proyectos` y
    // `/proyectos/limite`, backend/app/calculos/routes.py). Las dos cuentas
    // discrepan en el caso normal:
    //
    //   · 6 parcelas trazadas y 2 calculadas → aquí 0 huecos, el servidor
    //     deja calcular 4 más;
    //   · una parcela en la papelera con su cálculo → el servidor libera el
    //     sitio (es lo pedido: "las que están en papelera no cuentan como
    //     límite") y aquí se seguía restando por la parcela.
    //
    // Ahora manda el número del servidor, que es el que se aplica de verdad
    // al intentar dimensionar. Mientras no ha llegado (`cupo` null) se cae
    // a la cuenta de antes: enseñar la capacidad completa de golpe haría
    // parpadear la lista en cada entrada.
    const parcelasConEspacio = useMemo(() => {
        const libres = cupo?.restantes ?? Math.max(0, MAX_PROYECTOS_POR_USUARIO - todas.length);
        // Nunca menos filas que parcelas hay: con 6 calculadas, `restantes`
        // es 0 y las 6 tarjetas siguen ahí — los huecos se SUMAN a lo que
        // existe, no lo sustituyen.
        return [...todas, ...Array(Math.max(0, libres)).fill(null)];
    }, [todas, cupo]);

    const paginaLocal = usePaginaLocal(parcelasConEspacio, 3);
    // Mientras se busca, la vista es la del servidor (`resultadoBusqueda`);
    // si no, la de siempre (lista completa + huecos, paginada en el
    // navegador). Una sola forma de mirar "la página actual" para el resto
    // del render, sin que `Mecates`/`Paginador` tengan que saber cuál es.
    // ── Con el buscador puesto, el dato FRESCO ──────────────────────────
    //
    // `resultadoBusqueda` es una foto del servidor del momento en que se
    // buscó, y su efecto solo se repite al cambiar el texto o la página —
    // NO cuando el almacén avisa de un cambio. Así que guardar o calcular
    // con el buscador puesto no refrescaba nada: la tarjeta seguía
    // enseñando la propuesta vieja hasta borrar la búsqueda.
    //
    // Se respeta el conjunto y el orden que devolvió la búsqueda (eso es lo
    // que el servidor decidió) y se cambia solo el CONTENIDO de cada
    // parcela por el de la lista viva cuando está. Sin pedir nada de nuevo:
    // el refresco de la lista completa ya ocurrió.
    const vivasPorId = useMemo(
        () => new Map(todas.map((x) => [x.id, x])), [todas],
    );
    const paginaParcelas = enBusqueda
        ? {
            items: (resultadoBusqueda?.parcelas ?? [])
                .map((x) => vivasPorId.get(x.id) ?? x),
            meta: resultadoBusqueda?.meta
                ?? { total: 0, pagina: paginaBusqueda, por_pagina: 3, paginas: 1, paginado: true },
        }
        : paginaLocal;
    // Envuelve `irAPagina` solo para subir el scroll: `contentRef` puede no
    // estar listo (medido) todavía en el primer render, de ahí el `?.`.
    const irAPaginaParcelas = (n) => {
        if (enBusqueda) setPaginaBusqueda(n);
        else paginaLocal.irAPagina(n);
        contentRef.current?.scrollToTop(300);
    };
    // La lista de "Eliminadas" pasa de diez en diez igual que la normal:
    // es la misma lista con el filtro invertido.
    const paginaEliminadas = usePaginaLocal(eliminadas);
    const [cargando, setCargando] = useState(parcelasTrazadasCargando);


    // ── Selección masiva de la papelera ─────────────────────────────────────
    // Marcar varias y borrarlas de una vez, en vez de una por una. Se vacía
    // sola al cambiar de página de la papelera (ver useSeleccionMasiva).
    const selElim = useSeleccionMasiva(paginaEliminadas.meta.pagina);

    // La MISMA pregunta que al recuperar una sola: uno y varios tienen que
    // comportarse igual. Reportado: "tanto si selecciono uno como si
    // selecciono varios".
    const restaurarMasivo = async () => {
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: `Recuperar ${selElim.cantidad} parcela${selElim.cantidad === 1 ? '' : 's'}`,
            message: 'Vuelven a tus parcelas.',
            nota: 'Sus cálculos, si también están en la papelera, pueden volver con ellas.',
            hayPar: true,
            solo: 'Solo las parcelas',
            conPar: 'Las parcelas y sus cálculos',
            destructivo: false,
        });
        if (!ok) return;
        // El id de la tarjeta es "parcela-123"; el backend trabaja con el
        // numérico de la fila.
        const idsPorNumerico = new Map(
            [...selElim.seleccion].map((id) => [Number(id.split('-')[1]), id]),
        );
        const resultado = await restaurarParcelasTrazadas(
            [...idsPorNumerico.keys()], { conProyecto: conPar });
        const idsOk = new Set(resultado.ok.map((n) => idsPorNumerico.get(n)));
        setEliminadas((prev) => prev.filter((x) => !idsOk.has(x.id)));
        selElim.limpiar();
        avisarResultadoMasivo(
            resultado,
            // El conteo EXACTO del servidor, como los otros masivos: decía
            // "restauradas con su cálculo" en singular aunque volvieran
            // cinco, y decía "con su cálculo" incluso cuando ninguna lo
            // tenía (pedir el par no garantiza que hubiera par).
            resultado?.proyectos
                ? `restauradas, con ${resultado.proyectos} cálculo${resultado.proyectos === 1 ? '' : 's'}`
                : 'restauradas',
        );
    };

    const eliminarPermanenteMasivo = async () => {
        const n = selElim.cantidad;
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: `Eliminar ${n} parcela${n === 1 ? '' : 's'} permanentemente`,
            message: 'Esto las borra para siempre. No se puede deshacer.',
            nota: 'Las que tengan cálculo guardado no se pueden borrar sin él.',
            hayPar: true,
            solo: 'Solo las parcelas',
            conPar: 'Las parcelas y sus cálculos',
        });
        if (!ok) return;
        // El id de la tarjeta es "parcela-123"; el backend trabaja con el
        // numérico de la fila.
        const idsPorNumerico = new Map(
            [...selElim.seleccion].map((id) => [Number(id.split('-')[1]), id]),
        );
        const resultado = await eliminarParcelasTrazadasPermanente(
            [...idsPorNumerico.keys()], { conProyecto: conPar });
        const idsOk = new Set(resultado.ok.map((x) => idsPorNumerico.get(x)));
        setEliminadas((prev) => prev.filter((x) => !idsOk.has(x.id)));
        selElim.limpiar();
        // Con el botón que lleva a lo que bloquea: purgar una parcela con
        // proyecto guardado falla si NO se pidió llevárselo, y el backend
        // dice cuál es (ver common/masivo.py::ErrorFila).
        avisarResultadoMasivo(
            resultado,
            resultado?.proyectos
                ? `borradas del todo, con ${resultado.proyectos} cálculo${resultado.proyectos === 1 ? '' : 's'}`
                : 'eliminadas permanentemente',
            irABloqueo,
        );
    };

    useEffect(() => onCambioParcelasTrazadas((lista, cargandoLista) => {
        setTodas(lista);
        setCargando(cargandoLista);
        // El cupo se mueve con la lista: borrar, restaurar o calcular
        // cambia cuántos sitios quedan. Se pide aquí y no en un efecto de
        // montaje para que los huecos de la lista no mientan tras un
        // borrado — que es justo lo que el usuario mira para saber si le
        // queda espacio.
        if (!cargandoLista) refrescarCupo();
    }), [refrescarCupo]);

    // Ver `listoParaAbrir`: en cuanto la lista deja de cargar, se abre.
    //
    // El `setState` va tras comprobar el estado real de la carga, no en
    // cascada: solo cambia cuando `cargando` pasa de cierto a falso, que
    // ocurre una vez por visita.
    useEffect(() => {
        if (!idAAbrir || cargando) return;
        const existe = todas.some(
            (p) => String(p.id).split('-').pop() === String(idAAbrir),
        );
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (existe) setListoParaAbrir(true);
        // Y si no está —se borró, o quedó fuera de la página— se descarta en
        // vez de esperar para siempre.
        else setIdAAbrir(null);
    }, [idAAbrir, cargando, todas]);

    // Solo cuando esta pestaña está a la vista. Ionic mantiene montadas las
    // páginas de las otras pestañas, así que sin esto la lista se pedía
    // estando en el mapa (ver utils/cargaPerezosa.js).
    useEffect(() => {
        // El invitado CON sesión también pide su lista: tiene una parcela y
        // esta es la pantalla donde vive. Sin esto la pantalla se abría pero
        // salía vacía, que se lee igual de mal que el muro que acaba de
        // quitarse. El invitado sin sesión (el servicio no estaba) no pide
        // nada: no tiene de dónde.
        if ((!esInvitado || invitadoPuedeDimensionar) && visible) {
            recargarParcelasTrazadas();
        }
    }, [esInvitado, invitadoPuedeDimensionar, visible]);

    // Lleva al mapa YA en modo trazado. La bandera se deja antes de navegar
    // porque MapPage la consume en su estado inicial (ver MapPage.jsx).
    const nuevaParcela = async () => {
        // Si la ubicación está concedida, se arranca ahí. No se PIDE aquí:
        // el permiso se pide en su tarjeta, con su explicación; robarle el
        // diálogo a un botón de "Nueva parcela" es justo lo que hace que la
        // gente diga que no. Sin permiso, se sigue igual que siempre.
        let centro = null;
        if (await consultarPermiso() === ESTADO.CONCEDIDO) {
            // Con TOPE. `getCurrentPosition` puede tardar sus buenos segundos
            // con el GPS frío o bajo techo, y esto está en el camino de un
            // botón: quedarse esperando convierte "Nueva parcela" en un botón
            // que no responde. La ubicación es una comodidad —centra el mapa—,
            // no un requisito: si no llega a tiempo, se sigue sin ella.
            centro = await Promise.race([
                ubicacionActual(),
                new Promise((r) => setTimeout(() => r(null), 2500)),
            ]);
        }
        pedirModoDibujo(centro);
        // 'forward', no 'root'/'replace': con esa tripleta el StackManager
        // de Ionic no intercambia la página visible del outlet (aunque la
        // pestaña sí se enciende aparte) y `useIonViewWillEnter` de MapPage
        // nunca dispara — ver el comentario grande en
        // MecateCard.jsx::irAEditar, mismo bug, mismo arreglo.
        router.push('/map', 'forward');
    };

    const handleRefresh = async (event) => {
        await recargarParcelasTrazadas();
        event?.detail?.complete?.();
    };

    // ── Selección masiva de la lista activa (soft delete) ───────────────────
    // "Seleccionar" muestra una casilla en cada tarjeta (ver MecateCard.jsx);
    // marcar una o más ofrece la barra de abajo. Borrar aquí es la baja
    // REVERSIBLE — las parcelas pasan a "Eliminadas", igual que borrar una
    // sola desde su propia tarjeta.
    const [modoSeleccion, setModoSeleccion] = useState(false);
    const selActivas = useSeleccionMasiva(paginaParcelas.meta.pagina);
    const salirDeSeleccion = () => { setModoSeleccion(false); selActivas.limpiar(); };

    const eliminarActivasMasivo = async () => {
        const n = selActivas.cantidad;
        // ¿Alguna de las marcadas tiene cálculo? Si ninguna, no hay par
        // que ofrecer y el diálogo se queda con un solo botón.
        const marcadas = todas.filter((p) => selActivas.seleccion.has(p.id));
        const conCalculo = marcadas.filter((p) => p.propuesta?.proyectoId).length;
        const { ok, conPar } = await preguntarPorElPar(presentAlert, {
            header: `Eliminar ${n} parcela${n === 1 ? '' : 's'}`,
            message: 'Pasarán a «Parcelas eliminadas». Se pueden restaurar después.',
            nota: `${conCalculo} tiene${conCalculo === 1 ? '' : 'n'} cálculo guardado.`,
            hayPar: conCalculo > 0,
            solo: conCalculo > 0 ? 'Solo las parcelas' : 'Eliminar',
            conPar: 'Las parcelas y sus cálculos',
        });
        if (!ok) return;
        const idsNumericos = [...selActivas.seleccion].map((id) => Number(id.split('-')[1]));
        const resultado = await borrarParcelasTrazadas(idsNumericos, { conProyecto: conPar });
        salirDeSeleccion();
        avisarResultadoMasivo(
            resultado,
            resultado?.proyectos
                ? `eliminadas, con ${resultado.proyectos} cálculo${resultado.proyectos === 1 ? '' : 's'}`
                : 'eliminadas',
            irABloqueo,
        );
    };

    // El invitado ve la pantalla con el bloqueo dentro, no una redirección: así
    // entiende qué hay aquí y por qué le conviene una cuenta. Sin pull-to-
    // refresh ni barra de carga — no hay nada que recargar.
    // El muro es solo para el invitado que NO puede dimensionar (el servicio
    // de sesión sin cuenta no estaba disponible, ver `entrarComoInvitado`).
    //
    // Quien sí entró con sesión de invitado ve esta pantalla como cualquiera:
    // puede trazar UNA parcela y calcularla, y aquí es donde vive. Bloquearla
    // era contradecirse — se le ofrece dimensionar en la pantalla de acceso y
    // luego se le esconde el sitio donde queda lo que dimensionó. Reportado:
    // "me sigue pidiendo cuenta para dimensionar cuando entré como
    // invitado". Lo que sí sigue pidiendo cuenta es GUARDAR el proyecto, y
    // eso lo dice el backend cuando toca (409 con `necesita_cuenta`).
    if (esInvitado && !invitadoPuedeDimensionar) {
        return (
            <AppLayout title="Mis Parcelas">
                <RequiereCuenta
                    titulo="Necesitas una cuenta"
                    mensaje="Aquí verás tus parcelas y el sistema de riego que le toca a cada una. Entra con tu cuenta para registrarlas."
                />
            </AppLayout>
        );
    }

    return (
        <AppLayout
            title="Mis Parcelas"
            contentRef={contentRef}
            onRefresh={handleRefresh}
            loading={cargando || buscando}
            busqueda={{
                valor: filtro,
                onCambio: setFiltro,
                placeholder: 'Buscar por nombre, municipio o cultivo',
                resultados: enBusqueda ? paginaParcelas.meta.total : todas.length,
            }}
            // Las herramientas son las de ESTA pantalla, y las que ya existían
            // sueltas por encima de la lista: se juntan con el buscador, que
            // es donde se busca y se filtra.
            // Sin herramientas para el invitado: con UNA parcela no hay nada
            // que buscar, ni varias que seleccionar, ni papelera que mirar.
            // No es un muro, es que esas acciones no aplican todavía.
            herramientas={esInvitado ? [] : [
                {
                    texto: verEliminadas ? 'Ver activas' : 'Eliminadas',
                    icono: verEliminadas ? eyeOutline : eyeOffOutline,
                    activo: verEliminadas,
                    ayuda: 'Parcelas que diste de baja',
                    onClick: () => setVerEliminadas((v) => !v),
                },
                {
                    texto: 'Seleccionar',
                    icono: checkmarkDoneOutline,
                    activo: modoSeleccion,
                    ayuda: 'Elegir varias parcelas para actuar sobre todas',
                    // `salirDeSeleccion` y no solo apagar la bandera: al salir
                    // hay que soltar además lo que estuviera marcado, o al
                    // volver a entrar aparecen casillas ya puestas de la vez
                    // anterior.
                    onClick: () => (modoSeleccion ? salirDeSeleccion() : setModoSeleccion(true)),
                },
            ]}
            /* Trazar una parcela nueva. Lleva al Mapa, que es donde ocurre; el
               botón vive aquí porque es aquí donde se echa en falta una parcela
               que no se tiene. Va por prop y no dentro de `children` porque
               `slot="fixed"` solo funciona en hijos directos de ion-content —
               dentro del div de columnas quedaba pegado a la primera tarjeta. */
            fab={(
                <>
                    {!verEliminadas && !modoSeleccion && (
                        <IonFab vertical="bottom" horizontal="end" slot="fixed">
                            <IonFabButton onClick={nuevaParcela} aria-label="Marcar una parcela nueva en el mapa">
                                <IonIcon icon={addOutline} />
                            </IonFabButton>
                        </IonFab>
                    )}
                    {/* Aparte del de "+": explica el límite de parcelas del
                        piloto y por qué el paginador enseña espacios sin
                        tarjeta. Siempre disponible, no solo cuando la lista
                        está vacía — el paginador con huecos se ve en
                        cualquier momento, no solo al principio. */}
                    <AvisoLimiteParcelas />
                </>
            )}
        >
            {/* El ÚNICO mapa de esta pantalla: dibuja las vistas previas de
                todas las tarjetas, una tras otra, fuera de pantalla. Antes
                cada tarjeta montaba el suyo — un contexto WebGL por tarjeta,
                y el navegador solo aguanta unos pocos. Ver la cabecera de
                utils/miniaturasParcela.js. */}
            <FabricaMiniaturas />

            {/* El permiso de ubicación se pide AQUÍ y no al arrancar la app.
                Un diálogo del sistema nada más abrir, sin contexto de para
                qué, es la forma más rápida de que alguien pulse "No
                permitir" — y ese no es caro: en Android e iOS el segundo
                rechazo equivale a "no volver a preguntar". Esta es la
                pantalla desde la que se va a marcar una parcela, así que
                aquí la pregunta tiene un porqué a la vista. Se calla sola
                cuando el permiso ya está dado. */}

            {/* Botón "Eliminadas": misma idea que AdminResumenPage.jsx — vista
                propia, aparte de la lista principal. "Seleccionar" entra en el
                modo de casillas de la lista activa para borrar varias a la
                vez — no aplica dentro de la papelera, que ya lleva su propia
                casilla por fila. */}
            {/* En ESCRITORIO estos dos viven en el panel del buscador, junto
                al campo: es donde se busca y se filtra, y tenerlos aquí
                además los duplicaba. En el teléfono no hay panel —el
                buscador se abre desde la barra de navegación— así que aquí
                siguen siendo la única forma de llegar a ellos. */}
            <IonList inset className="solo-estrecho">
                <IonItem lines="none">
                    <IonButtons slot="end" style={{ marginLeft: 'auto' }}>
                        {!verEliminadas && todas.length > 0 && (
                            <IonButton onClick={() => (modoSeleccion ? salirDeSeleccion() : setModoSeleccion(true))}>
                                <IonIcon slot="start" icon={modoSeleccion ? closeOutline : checkmarkDoneOutline} />
                                {modoSeleccion ? 'Cancelar' : 'Seleccionar'}
                            </IonButton>
                        )}
                        <IonButton onClick={() => setVerEliminadas((v) => !v)}>
                            <IonIcon slot="start" icon={verEliminadas ? eyeOutline : eyeOffOutline} />
                            {verEliminadas ? 'Ver mis parcelas' : 'Parcelas eliminadas'}
                        </IonButton>
                    </IonButtons>
                </IonItem>
            </IonList>

            {verEliminadas ? (
                cargandoEliminadas ? (
                    <SkeletonList title="Parcelas eliminadas" rows={2} />
                ) : (
                    <>
                    <IonList inset>
                        <IonListHeader>
                            <IonLabel>Parcelas eliminadas</IonLabel>
                            {paginaEliminadas.items.length > 0 && (
                                <IonButton onClick={() => selElim.alternarTodos(paginaEliminadas.items.map((p) => p.id))}>
                                    <IonIcon slot="start" icon={checkmarkDoneOutline} />
                                    {selElim.cantidad === paginaEliminadas.items.length ? 'Ninguna' : 'Todas'}
                                </IonButton>
                            )}
                        </IonListHeader>
                        {eliminadas.length === 0 && (
                            <ListaVacia>No hay parcelas eliminadas.</ListaVacia>
                        )}
                        {paginaEliminadas.items.map((p, i) => (
                            <IonItem key={p.id} className="lq-enter" lines={i === paginaEliminadas.items.length - 1 ? 'none' : 'full'}>
                                <IonCheckbox
                                    slot="start"
                                    checked={selElim.estaMarcado(p.id)}
                                    onIonChange={() => selElim.alternar(p.id)}
                                    aria-label={`Seleccionar ${p.nombre}`}
                                />
                                <IonLabel>
                                    <h3 style={{ fontWeight: 600 }}>{p.nombre}</h3>
                                    <IonNote>{p.cultivo}</IonNote>
                                </IonLabel>
                                <IonButtons slot="end">
                                    <IonButton onClick={() => restaurar(p)}>
                                        <IonIcon slot="start" icon={refreshOutline} />
                                        Restaurar
                                    </IonButton>
                                    <IonButton color="danger" onClick={() => eliminarPermanente(p)}>
                                        <IonIcon slot="start" icon={trashOutline} />
                                        Eliminar
                                    </IonButton>
                                </IonButtons>
                            </IonItem>
                        ))}
                        <Paginador
                            meta={paginaEliminadas.meta}
                            onPagina={paginaEliminadas.irAPagina}
                            etiqueta="parcelas eliminadas"
                        />
                    </IonList>
                    {/* FUERA del IonList: `ion-list[inset]` trae `overflow:
                        hidden` (y `contain: content` incluso sin `inset`) de
                        fábrica en el CSS de Ionic — eso vuelve a ese IonList
                        el contenedor de scroll más cercano para cualquier
                        `position: sticky` de dentro, y como el propio IonList
                        no es lo que hace scroll (es ion-content quien
                        scrollea), la barra se quedaba clavada en su sitio
                        sin flotar y, más grave, dejaba de reservar hueco
                        visible según el resto del layout. Reportado tal
                        cual: "sale para seleccionarlos pero no el botón para
                        eliminarlos arriba, como cantidad". Mismo problema, y
                        misma solución, en las otras tres pantallas con
                        selección masiva (ver el comentario largo en
                        AvisoUbicacion.css sobre `sticky` necesitando estar
                        DENTRO del contenedor real que scrollea). */}
                    <BarraSeleccionMasiva
                        cantidad={selElim.cantidad}
                        onCancelar={selElim.limpiar}
                        acciones={[{
                            clave: 'restaurar',
                            etiqueta: `Restaurar (${selElim.cantidad})`,
                            icono: refreshOutline,
                            color: 'primary',
                            fill: 'outline',
                            onClick: restaurarMasivo,
                        }, {
                            clave: 'permanente',
                            etiqueta: `Eliminar para siempre (${selElim.cantidad})`,
                            icono: trashOutline,
                            color: 'danger',
                            onClick: eliminarPermanenteMasivo,
                        }]}
                    />
                    </>
                )
            ) : (
                <>
                    {/* ── Esqueletos SOLO en la primera carga ──────────
                        `cargando` se pone en cierto también al REFRESCAR,
                        y con la lista ya en pantalla eso desmontaba todo
                        este subárbol —tarjetas incluidas— para volver a
                        montarlo un instante después.

                        El efecto se veía así: entrar a una parcela desde
                        otra pantalla abría su detalle, el modal se cerraba
                        solo y se volvía a abrir. Reportado tal cual. No era
                        el modal: era que su tarjeta desaparecía debajo.

                        Con datos ya en pantalla, un refresco no debe tirar
                        lo que se está mirando. La señal de que algo se está
                        cargando la da la barra de progreso de AppLayout
                        (`loading={cargando || buscando}`, arriba) — en
                        móvil pegada a la barra de navegación, en escritorio
                        al borde del encabezado de página (antes esta
                        segunda no existía: reportado como "solo se
                        actualiza el botón mismo... no sé si se está
                        actualizando algo o no", ver AppLayout.jsx).

                        `buscando` se conserva tal cual: ahí los resultados
                        SÍ se sustituyen, y dejar los viejos mientras llega
                        la respuesta ya se reportó como confuso. */}
                    {((cargando && !paginaParcelas.items.length) || buscando) ? (
                        // Misma grilla que Mecates.jsx (1/2/3 columnas): si el
                        // skeleton fuera de una sola columna, al terminar de cargar
                        // el contenido real saltaría de golpe a varias columnas.
                        //
                        // Y la MISMA clase `mecates-grid`, que es la que anula los
                        // paddings de ion-grid/ion-col. Sin ella el skeleton nacía 10px
                        // más adentro que el título "Mis Parcelas" y que las cards
                        // reales, así que al terminar de cargar todo daba un salto
                        // lateral. Ver components/Mecates.css.
                        //
                        // También durante `buscando` (no solo `cargando`): antes,
                        // buscar dejaba la lista vieja en pantalla hasta que
                        // llegaba la respuesta, sin ninguna señal de que algo
                        // estaba pasando — reportado tal cual: "no hay loading ni
                        // skeleton mientras busca". Cuántas tarjetas mostrar
                        // mientras se busca: las de la página actual si ya hay
                        // alguna (se ve como "se están actualizando"), si no, el
                        // tamaño de página fijo (3).
                        <IonGrid className="mecates-grid">
                            <IonRow>
                                {(buscando && !cargando
                                    ? Array(paginaParcelas.items.length || 3).fill(null)
                                    : todas
                                ).map((p, i) => (
                                    <IonCol key={p?.id ?? i} size="12" sizeMd="6" sizeLg="4">
                                        <SkeletonCard />
                                    </IonCol>
                                ))}
                            </IonRow>
                        </IonGrid>
                    ) : (
                        <>
                            {/* Ver el porqué largo junto a `.lista-parcelas`
                                en Mecates.css: `cargando` sigue en cierto
                                durante un refresco con datos ya en pantalla
                                (a propósito, para no desmontar tarjetas con
                                un detalle abierto dentro). El esqueleto de
                                arriba (primera carga) SÍ puede sustituir el
                                contenido porque ahí no hay nada montado
                                todavía que perder — aquí sí lo hay, así que
                                en vez de eso se pinta un esqueleto IGUAL
                                encima, tapando `<Mecates>` sin desmontarlo:
                                se ve exactamente como "está cargando" y la
                                tarjeta/modal de debajo sigue viva. Pedido
                                tal cual: "yo skeletons no spinner". */}
                            <div className={`lista-parcelas${cargando ? ' lista-parcelas--refrescando' : ''}`}>
                                {cargando && (
                                    <div className="lista-parcelas__esqueleto" aria-hidden="true">
                                        <IonGrid className="mecates-grid">
                                            <IonRow>
                                                {Array(paginaParcelas.items.length || 3).fill(null).map((_, i) => (
                                                    <IonCol key={i} size="12" sizeMd="6" sizeLg="4">
                                                        <SkeletonCard />
                                                    </IonCol>
                                                ))}
                                            </IonRow>
                                        </IonGrid>
                                    </div>
                                )}
                                {/* De diez en diez, como el resto de la app. La
                                    DESCARGA sigue trayendo todas: el mapa las
                                    necesita enteras para dibujarlas y los
                                    indicadores se calculan sobre el total. Lo
                                    que se trocea es la vista. */}
                                <Mecates
                                    parcelas={paginaParcelas.items}
                                    idAAbrir={listoParaAbrir ? idAAbrir : null}
                                    onDetalleCerrado={() => {
                                        setIdAAbrir(null);
                                        setListoParaAbrir(false);
                                    }}
                                    seleccionActiva={modoSeleccion}
                                    estaSeleccionada={selActivas.estaMarcado}
                                    onAlternarSeleccion={selActivas.alternar}
                                />
                            </div>
                            {/* Centrado (ver Paginador.css): abajo se metía
                                justo bajo los FAB flotantes ("+" y "?"),
                                pegado al borde — reportado con captura. */}
                            <Paginador
                                meta={paginaParcelas.meta}
                                onPagina={irAPaginaParcelas}
                                etiqueta="parcelas"
                                // Sin buscar, la lista lleva también los
                                // huecos del cupo: se cuentan aparte.
                                conteo={enBusqueda ? null : (() => {
                                    const n = todas.length;
                                    const libres = parcelasConEspacio.length - n;
                                    return `${n} ${n === 1 ? 'parcela' : 'parcelas'}`
                                        + (libres > 0 ? ` · ${libres} ${libres === 1 ? 'espacio libre' : 'espacios libres'}` : '');
                                })()}
                                className="paginador--centrado"
                            />
                            <BarraSeleccionMasiva
                                cantidad={selActivas.cantidad}
                                onCancelar={salirDeSeleccion}
                                acciones={[{
                                    clave: 'eliminar',
                                    etiqueta: `Eliminar (${selActivas.cantidad})`,
                                    icono: trashOutline,
                                    color: 'danger',
                                    onClick: eliminarActivasMasivo,
                                }]}
                            />
                        </>
                    )}

                </>
            )}
        </AppLayout>
    );
};

export default MiParcelaPage;
